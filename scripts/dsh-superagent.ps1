#!/usr/bin/env pwsh
<#
.SYNOPSIS
Manage a local dsh-superagent service on Windows (one DSH profile, default `superagent`).

.DESCRIPTION
The Windows counterpart of `scripts/dsh-superagent`. `status`, `start`, and `restart` exit 0 while the service runs
normally; 1 when it is stopped, duplicated, unreachable, or reporting a runtime error, which `restart` may fix; 2 when it
runs while a component such as a Source reports an error; and 3 when it runs and waits for setup. A restart fixes neither
2 nor 3: they need a person.

Windows has no SIGINT delivery to a detached process, so `stop` ends the process tree directly. A running Executor
Session loses its step; the runtime recovers from that on the next start, exactly as after a host crash.

.EXAMPLE
pwsh -File scripts/dsh-superagent.ps1 start
pwsh -File scripts/dsh-superagent.ps1 status --profile superagent --url http://127.0.0.1:3082
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory, Position = 0)]
  [ValidateSet('start', 'stop', 'restart', 'status')]
  [string]$Action,

  [Alias('profile')]
  [string]$ProfileName = $(if ($env:DSH_SUPERAGENT_PROFILE) { $env:DSH_SUPERAGENT_PROFILE } else { 'superagent' }),

  [string]$Url = $(if ($env:DSH_SUPERAGENT_URL) { $env:DSH_SUPERAGENT_URL } else { 'http://127.0.0.1:3082' }),

  [double]$TimeoutSec = 60,
  [double]$StopTimeoutSec = 300,

  [switch]$RespectStop
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Artifacts = Join-Path $Root '.artifacts'
$KeepLogs = 20
$PartError = 2
$SetupWaits = 3

function Out-Line([string]$Text) { [Console]::Out.WriteLine($Text) }
function Out-Err([string]$Text) { [Console]::Error.WriteLine($Text) }

function Get-ControlDir([string]$Name) {
  $dir = Join-Path $Artifacts "control\profiles\$Name"
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  return $dir
}

function Test-Stopped([string]$Name) {
  return Test-Path (Join-Path (Get-ControlDir $Name) 'manually-stopped')
}

# The service process is either node.exe or, for the Desktop CLI, "DeepSeek Harness.exe" started with
# ELECTRON_RUN_AS_NODE=1; both carry the profile flag on their command line. `--no-open` keeps the GUI out of it.
function Get-DshProcesses([string]$Name) {
  $pattern = '--profile[=\s]+' + [regex]::Escape($Name) + '(?=\s|$)'
  return @(Get-CimInstance Win32_Process -Filter "Name='node.exe' OR Name='dsh.exe' OR Name='DeepSeek Harness.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -match $pattern -and $_.CommandLine -notmatch '\splugin(\s|$)' } |
    ForEach-Object { [int]$_.ProcessId })
}

function Get-State([string]$Base) {
  try {
    $response = Invoke-RestMethod -Uri ($Base.TrimEnd('/') + '/orchestrator/api/state') `
      -Headers @{ 'x-orchestrator-request' = '1' } -TimeoutSec 3
  } catch { return $null }
  # Keys omitted by another version read as empty so the service is not mistaken for unreachable.
  $health = @{}
  $errors = @{}
  foreach ($property in @($response.health).ForEach({ $_.PSObject.Properties })) {
    if (-not $property) { continue }
    $entry = $property.Value
    $state = if ($entry -is [System.Collections.IDictionary]) { $entry['state'] } else { $entry.state }
    $health[$property.Name] = $state
    if ($state -eq 'error') {
      $detail = if ($entry -is [System.Collections.IDictionary]) { $entry['detail'] } else { $entry.detail }
      $errors[$property.Name] = [string]$detail
    }
  }
  return [pscustomobject]@{
    health = $health
    errors = $errors
    setup  = $(if ($response.setup) { $response.setup.problem } else { $null })
    feishu = $(if ($response.setup) { $response.setup.feishuProblem } else { $null })
  }
}

# A runtime still starting (history recovery, for example) does not hold readiness up; paused awaits the operator.
function Test-RuntimeUp($Current) {
  return $Current -and ($Current.health['runtime'] -in @('ready', 'paused'))
}

function Get-Outcome($Pids, $Current) {
  if (@($Pids).Count -ne 1 -or -not (Test-RuntimeUp $Current)) { return 1 }
  if ($Current.setup) { return $SetupWaits }
  # A component's lasting error, unlike a Feishu bot check that failed during setup, requires operator action.
  $failed = @($Current.errors.Keys | Where-Object { $_ -ne 'runtime' })
  return $(if ($failed.Count -gt 0) { $PartError } else { 0 })
}

function Show-Status {
  $pids = @(Get-DshProcesses $ProfileName)
  $current = $(if ($pids.Count -gt 0) { Get-State $Url } else { $null })
  $value = [ordered]@{
    pids            = $pids
    cwd             = $Root
    url             = $Url
    manually_stopped = Test-Stopped $ProfileName
    health          = $(if ($current) { $current.health } else { $null })
    errors          = $(if ($current) { $current.errors } else { $null })
    setup           = $(if ($current) { $current.setup } else { $null })
    feishu          = $(if ($current) { $current.feishu } else { $null })
  }
  Out-Line ($value | ConvertTo-Json -Depth 6)
  return (Get-Outcome $pids $current)
}

function Remove-OldLogs {
  $pattern = '^dsh-superagent-' + [regex]::Escape($ProfileName) + '-\d{8}-\d{6}-\d+\.log$'
  $logs = @(Get-ChildItem $Artifacts -Filter '*.log' -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match $pattern } | Sort-Object LastWriteTime)
  if ($logs.Count -le $KeepLogs) { return }
  $logs | Select-Object -First ($logs.Count - $KeepLogs) | Remove-Item -Force -ErrorAction SilentlyContinue
}

function Stop-Service([bool]$Intentional) {
  $pids = @(Get-DshProcesses $ProfileName)
  if ($pids.Count -gt 1) { throw 'Multiple dsh-superagent processes found; refusing to choose one.' }
  # Write the stop marker before waiting so monitors respect the intentional stop even if termination stalls.
  if ($Intentional) {
    Set-Content -Path (Join-Path (Get-ControlDir $ProfileName) 'manually-stopped') `
      -Value ((Get-Date).ToString('yyyy-MM-ddTHH:mm:sszzz'))
  }
  foreach ($processId in $pids) { Stop-Process -Id $processId -Force -ErrorAction SilentlyContinue }
  $deadline = (Get-Date).AddSeconds($StopTimeoutSec)
  while ((Get-DshProcesses $ProfileName).Count -gt 0) {
    if ((Get-Date) -ge $deadline) { throw 'Stop timed out; no further action was taken. Check status.' }
    Start-Sleep -Milliseconds 500
  }
  Remove-Item (Join-Path (Get-ControlDir $ProfileName) 'service.pid') -ErrorAction SilentlyContinue
  Out-Line $(if ($Intentional) {
    'dsh-superagent stopped. Automatic recovery is paused until start/restart.'
  } else { 'dsh-superagent stopped.' })
}

function Start-Service {
  $pids = @(Get-DshProcesses $ProfileName)
  if ($pids.Count -gt 1) { throw 'Multiple dsh-superagent processes found; refusing to start another.' }
  if ($pids.Count -eq 0) {
    $dsh = Get-Command dsh -ErrorAction SilentlyContinue
    if (-not $dsh) { throw 'dsh must be on PATH.' }
    if (Get-State $Url) { throw 'An existing orchestrator answers at this URL; refusing duplicate startup.' }
    $stamp = (Get-Date).ToString('yyyyMMdd-HHmmss')
    $log = Join-Path $Artifacts "dsh-superagent-$ProfileName-$stamp-$PID.log"
    New-Item -ItemType File -Force -Path $log | Out-Null
    Remove-OldLogs
    # cmd.exe owns the append redirection so the detached child keeps writing to the log after this script exits.
    $startup = New-Object System.Diagnostics.ProcessStartInfo
    $startup.FileName = $env:ComSpec
    $startup.Arguments = "/d /c `"`"$($dsh.Source)`" --profile $ProfileName --no-open >> `"$log`" 2>&1`""
    $startup.WorkingDirectory = $Root
    $startup.UseShellExecute = $false
    $startup.CreateNoWindow = $true
    [System.Diagnostics.Process]::Start($startup) | Out-Null
    Out-Line "Log: $log"
  } else {
    Set-Content -Path (Join-Path (Get-ControlDir $ProfileName) 'service.pid') -Value $pids[0]
    Out-Line "dsh-superagent already running (PID $($pids[0])); no duplicate started."
  }
  Remove-Item (Join-Path (Get-ControlDir $ProfileName) 'manually-stopped') -ErrorAction SilentlyContinue
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  while ((Get-Date) -lt $deadline) {
    $now = Get-DshProcesses $ProfileName
    $current = Get-State $Url
    if ($now.Count -eq 1 -and (Test-RuntimeUp $current)) {
      Set-Content -Path (Join-Path (Get-ControlDir $ProfileName) 'service.pid') -Value $now[0]
      Show-Status | Out-Null
      if ($current.setup) {
        Out-Line ('dsh-superagent is waiting for setup: ' + $current.setup)
        Out-Line 'Open the URL DSH printed in the log, then the dsh-superagent overview.'
      }
      if ($current.feishu) {
        Out-Line ('dsh-superagent runs without Feishu: ' + $current.feishu)
        Out-Line 'Fix it on the Feishu card of the Source settings.'
      }
      foreach ($name in @($current.errors.Keys | Where-Object { $_ -ne 'runtime' })) {
        Out-Line "$name reports an error, which a restart does not fix: $($current.errors[$name])"
      }
      return (Get-Outcome $now $current)
    }
    Start-Sleep -Seconds 1
  }
  Show-Status | Out-Null
  throw 'Startup health check timed out; inspect the log. Any running process was left intact.'
}

function Enter-Control([string]$Name) {
  $path = Join-Path (Get-ControlDir $Name) 'operation.lock'
  try { return [System.IO.File]::Open($path, 'OpenOrCreate', 'ReadWrite', 'None') }
  catch { throw 'Another dsh-superagent control operation is in progress.' }
}

if ($TimeoutSec -le 0 -or $StopTimeoutSec -le 0) { Out-Err '--timeout and --stop-timeout must be positive'; exit 1 }
if ($ProfileName -notmatch '^[A-Za-z0-9_][A-Za-z0-9_.-]*$') { Out-Err '--profile must be a DSH profile name'; exit 1 }
New-Item -ItemType Directory -Force -Path $Artifacts | Out-Null

$lock = $null
$code = 0
try {
  $lock = Enter-Control $ProfileName
  if ($RespectStop -and ($Action -in @('start', 'restart')) -and (Test-Stopped $ProfileName)) {
    Out-Line 'Intentional stop is active; automatic recovery skipped.'
    exit 0
  }
  switch ($Action) {
    'status' { $code = Show-Status }
    'stop' { Stop-Service $true; $code = 0 }
    'restart' { Stop-Service $false; $code = Start-Service }
    'start' { $code = Start-Service }
  }
} catch {
  Out-Err $_.Exception.Message
  $code = 1
} finally {
  if ($lock) { $lock.Dispose() }
}
exit $code
