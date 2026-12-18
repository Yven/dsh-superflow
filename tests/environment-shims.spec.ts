import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { credentialHelper, workerBin, writeEnvironment } from '../src/infra/environment.ts'
import { testDeployment } from './fixtures/deployment.ts'

// Structural checks only: they assert the files `writeEnvironment` produces, not that the OS can run them.
// Executing the shims stays on the POSIX job, whose fixtures spawn `sh` and write shebang scripts.
const windows = process.platform === 'win32'
const shim = (name: string): string => windows ? `${name}.cmd` : name
let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'environment-shims-')) })
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

describe('worker shims', () => {
  it('writes an executable shim for each worker command, of the form the platform can run', async () => {
    const cli = join(dir, 'agent tools', 'gh') // a space proves the command is quoted
    mkdirSync(join(dir, 'agent tools'), { recursive: true })
    writeFileSync(cli, '')
    const base = testDeployment()
    await writeEnvironment(testDeployment({ stateDir: dir, github: { ...base.github, cli }, feishu: undefined }), ['personal-gh'])
    const bin = workerBin(dir)
    expect(readdirSync(bin).sort()).toEqual([shim('gh'), shim('lark-cli'), shim('personal-gh')].sort())
    const gh = readFileSync(join(bin, shim('gh')), 'utf8')
    expect(gh).toContain(cli)
    expect(gh).toContain(windows ? 'Written by dsh-superagent' : `exec '${cli}' "$@"`)
    const blocked = readFileSync(join(bin, shim('personal-gh')), 'utf8')
    expect(blocked).toContain('personal-gh is blocked in this installation; use gh, which acts as')
    // Without a bot, lark-cli fails with the setup problem instead of running anything.
    expect(readFileSync(join(bin, shim('lark-cli')), 'utf8')).toContain('no Feishu bot')
  })
  it('recognises its own shims on a second write, including on Windows', async () => {
    // A shim written by another tool, or one the project wrote under an earlier name, is replaced; anything else is refused.
    await writeEnvironment(testDeployment({ stateDir: dir }), [])
    await writeEnvironment(testDeployment({ stateDir: dir }), [])
    expect(readdirSync(workerBin(dir)).sort()).toEqual([shim('gh'), shim('lark-cli')].sort())
  })
})

it('keeps the credential helper naming the deployment CLI', () => {
  expect(credentialHelper('/opt/agent tools/gh')).toBe(`!'/opt/agent tools/gh' auth git-credential`)
})

describe('git host', () => {
  it('moves credentials and URL rewriting to the configured GitLab host', async () => {
    await writeEnvironment(testDeployment({ stateDir: dir }), [])
    expect(readFileSync(join(dir, 'worker-gitconfig'), 'utf8')).toContain('[credential "https://github.com"]')
    const gitlab = { repository: 'rd/gm', host: 'gitlab.example.com', cli: '/opt/glab', login: 'bot', noreply: 'bot@users.noreply.gitlab.example.com' }
    await writeEnvironment(testDeployment({ stateDir: dir, gitlab }), [])
    const config = readFileSync(join(dir, 'worker-gitconfig'), 'utf8')
    expect(config).toContain('[credential "https://gitlab.example.com"]')
    expect(config).toContain("!'/opt/glab' auth git-credential")
    expect(config).toContain('[url "https://gitlab.example.com/"]')
    expect(config).not.toContain('github.com')
    // Shims live in `workerBin`, not in the state directory that holds worker-gitconfig.
    expect(readFileSync(join(workerBin(dir), shim('glab')), 'utf8')).toContain('/opt/glab')
  })
})
