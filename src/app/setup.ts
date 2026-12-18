/** Probes repository and account CLIs, configures the worker execution environment and command shims, and tracks setup readiness. */
import type { Context } from '@deepseek-ai/cordis'
import { UserError } from '../core/index.ts'
import { SETUP_FIELDS, resolveDeployment, resolveFeishuBot, resolveGitlab, workerProbe, type Deployment, type Machine } from '../deployment.ts'
import { agentVariables, applyEnvironment, readGitlabToken, verifyEnvironment, withoutDirectory, workerBin, writeEnvironment, writeGitlabCredential } from '../infra/environment.ts'
import type { Settings, SettingsBlock } from '../policy.ts'
import { SetupError, type SetupProblem } from '../setup.ts'

export interface SetupHost {
  readonly context: Context
  readonly machine: Machine
  readonly lifetime: AbortSignal
  restart(): void
}

const setupFields = (settings: Settings) =>
  JSON.stringify([
    Object.entries(SETUP_FIELDS).map(([id, keys]) => keys.map(key => settings.sources[id]?.config[key] ?? '')),
    settings.executor.gitlab,
  ])
export const setupChanged = (before: Settings, after: Settings): boolean => setupFields(before) !== setupFields(after)

/**
 * Resolves the target repository, GitHub account, and optional Feishu bot by probing CLIs, then writes and applies the isolated git and shim environment used by worker processes.
 * `Runtime` runs it at startup to gate orchestration readiness, while `Settings` uses it to validate account changes, update blocked command shims, and schedule restarts.
 */
export class Setup {
  private resolved?: Deployment
  problem?: SetupProblem
  feishuProblem?: SetupProblem
  /** PATH with the worker shim directory removed so the host's own CLI calls invoke the real binaries. */
  private readonly path: string
  /** Environment variables pointing agent subprocesses at the isolated git config and command shims. */
  private readonly variables: Record<string, string | undefined>
  private restoreEnvironment?: () => void
  constructor(private readonly host: SetupHost) {
    this.path = withoutDirectory(process.env.PATH ?? '', workerBin(host.machine.stateDir))
    this.variables = agentVariables(host.machine.stateDir)
  }
  /** Host command environment with agent git variables applied and the worker shim directory excluded from PATH. */
  get commandEnvironment(): Record<string, string | undefined> { return { ...this.variables, PATH: this.path } }
  get deployment(): Deployment {
    if (!this.resolved) throw new Error(`dsh-superagent is waiting for setup: ${this.problem?.detail ?? 'setup has not run'}`)
    return this.resolved
  }
  configured(): boolean { return this.resolved !== undefined }
  /** Resolve deployment accounts and apply the worker environment, recording `SetupError` failures in `problem`/`feishuProblem` and rethrowing unexpected errors. */
  async run(settings: Settings): Promise<boolean> {
    try { this.resolved = await this.resolve(settings); return true }
    catch (error) {
      if (!(error instanceof SetupError)) throw error
      this.problem = error.problem
      return false
    }
  }
  /** Trigger a restart to re-run setup, refusing if setup and Feishu are already healthy so running assignments are not interrupted. */
  check(): void {
    if (this.configured() && !this.feishuProblem) throw new UserError('setupComplete')
    this.restart()
  }
  /** Defer the restart to the next macrotask so the current HTTP or tool caller receives its response first. */
  restart(): void { setTimeout(this.host.restart, 0) }
  /** Verify account CLIs for a modified source block before saving, ignoring setup errors belonging to other blocks. */
  async checkAccounts(block: SettingsBlock, settings: Settings): Promise<void> {
    const { machine } = this.host
    const delivery = settings.executor.gitlab
    const check = block === 'source:feishu' ? resolveFeishuBot(machine, settings.sources.feishu?.config, this.probe())
      : block === 'executor' || block === 'source:gitlab'
        ? resolveGitlab(machine, delivery, await readGitlabToken(machine.stateDir))
        : resolveDeployment(machine, settings.sources.github?.config, this.probe())
    await check.catch((error: unknown) => {
      if (!(error instanceof SetupError)) throw error
      // A block ignores setup errors that belong to another account; the Executor block owns the GitLab delivery account.
      const owned = block === 'executor' ? ['gitlab', 'github'].includes(error.place) : error.place === block.slice(7)
      if (!owned) return
      throw error
    })
  }
  /** Whether a delivery token is already stored in the restricted credential file. */
  async gitlabTokenSet(): Promise<boolean> { return (await readGitlabToken(this.host.machine.stateDir)).length > 0 }
  /** Replaces the delivery token in the restricted credential file; a restart rewrites the git credential store with it. */
  async saveGitlabToken(token: string): Promise<void> {
    const host = this.resolved?.gitlab?.host ?? 'gitlab.com'
    await writeGitlabCredential(this.host.machine.stateDir, host, token)
    // The new token only reaches the worker environment and the git credential store after a restart.
    this.restart()
  }
  async blockCommands(blocked: readonly string[]): Promise<void> {
    if (this.resolved) await writeEnvironment(this.resolved, blocked)
  }
  restore(): void { this.restoreEnvironment?.(); this.restoreEnvironment = undefined }
  /** Probes CLIs the way worker shells run them, using `stateDir` as `cwd` since it exists even before the repository clone is valid. */
  private probe() {
    const { context, machine, lifetime } = this.host
    return workerProbe(context.subprocess, machine.stateDir, machine.stateDir, lifetime)
  }
  private async resolve(settings: Settings): Promise<Deployment> {
    const { context, machine, lifetime } = this.host
    const probe = this.probe()
    // The delivery account owns the push credential; a stored GitHub account is only a legacy fallback for
    // installations that have not moved to a GitLab token yet.
    // The delivery account owns the push credential; a stored GitHub account is only a legacy fallback for
    // installations that have not moved to a GitLab token yet.
    const delivery = settings.executor.gitlab
    const token = await readGitlabToken(machine.stateDir)
    const gitlab = token ? await resolveGitlab(machine, delivery, token) : undefined
    const legacyGithub = settings.sources.github?.config as { repository?: string } | undefined
    if (!gitlab && !legacyGithub?.repository) throw new SetupError('gitlabTokenUnset')
    const base = gitlab ? { ...machine, repository: gitlab.repository } : await resolveDeployment(machine, legacyGithub, probe)
    const deployment: Deployment = { ...base, ...(gitlab ? { gitlab } : {}) }
    const feishu = await resolveFeishuBot(machine, settings.sources.feishu?.config, probe).catch((error: unknown) => {
      if (!(error instanceof SetupError)) throw error
      this.feishuProblem = error.problem
      context.logger.warn('dsh-superagent leaves Feishu out: %s', error.message)
      return undefined
    })
    const resolved = { ...deployment, ...(feishu ? { feishu } : {}) }
    const machineProblem = (error: unknown): never => {
      if (error instanceof SetupError) throw error
      throw new SetupError('environmentFailed', { output: error instanceof Error ? error.message : String(error) })
    }
    await writeEnvironment(resolved, settings.executor.blockedCommands, token).catch(machineProblem)
    // The delivery token reaches worker shells only through this variable, read back from the restricted credential file;
    // it never appears in run.env or in a command line.
    if (token) process.env.GITLAB_TOKEN = token
    else delete process.env.GITLAB_TOKEN
    this.restoreEnvironment = applyEnvironment(this.variables, machine.stateDir, this.path)
    await verifyEnvironment(resolved, context.subprocess, lifetime).catch((error: unknown) => {
      this.restore()
      machineProblem(error)
    })
    return resolved
  }
}
