/** Startup dependency checks: the MCP servers, CLIs and Feishu Project configuration the delivery flow needs. */
import { exec } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { FeishuProjectConfigSchema } from '../sources/feishu-project.ts'
import type { Settings } from '../policy.ts'
import { readGitlabToken } from '../infra/environment.ts'

const run = promisify(exec)

export interface PreflightCheck {
  id: string
  label: string
  required: boolean
  ok: boolean
  detail: string
}

/** The profile whose MCP servers and installed bundles the running plugin belongs to. */
function profileDir(): string | undefined {
  if (process.env.DSH_PROFILE_DIR) return process.env.DSH_PROFILE_DIR
  const fallback = join(homedir(), '.dsh', 'profiles', 'desktop')
  return fallback
}

interface McpManagerLike {
  list(): readonly { name: string; status?: unknown }[]
  whenSettled?(signal: AbortSignal): Promise<readonly string[]>
}

export interface PreflightHost {
  sessionQuery?: { observeSession?: unknown }
  mcpManager?: McpManagerLike
}

/** Reads the managed MCP connector fleet (DSH 0.3 replaced the profile's `mcp.json` with these connectors). */
async function mcpNames(manager?: McpManagerLike): Promise<{ names: string[]; error?: string }> {
  if (!manager) return { names: [], error: 'mcpManager 服务不可用' }
  try {
    // Give first-attempt connections a bounded chance to report their names instead of failing preflight spuriously.
    await manager.whenSettled?.(AbortSignal.timeout(5_000))
    return { names: manager.list().map(server => server.name) }
  } catch (error) {
    return { names: [], error: error instanceof Error ? error.message : String(error) }
  }
}

async function cli(name: string): Promise<{ ok: boolean; detail: string }> {
  try {
    const { stdout } = await run(`${name} --version`, { timeout: 10_000, windowsHide: true })
    return { ok: true, detail: stdout.trim().split('\n')[0] ?? name }
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : String(error) }
  }
}

async function superpowers(): Promise<{ ok: boolean; detail: string }> {
  const dir = profileDir()
  if (!dir) return { ok: false, detail: 'DSH_PROFILE_DIR is not set' }
  try {
    const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> }
    const names = ['superpowers-dsh', '@deepseek-ai/dsh-superpowers', 'dsh-superpowers']
    const found = Object.keys(pkg.dependencies ?? {}).find(name => names.includes(name))
    return found ? { ok: true, detail: found } : { ok: false, detail: 'profile does not depend on a superpowers bundle' }
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : String(error) }
  }
}

/** Runs every check in parallel; the caller reports the required failures and leaves the optional ones as advice. */
export async function preflight(settings: Settings, stateDir: string,
  host?: PreflightHost): Promise<PreflightCheck[]> {
  const [mcp, meegle, apifox, powers, token] = await Promise.all([
    mcpNames(host?.mcpManager), cli('meegle'), cli('apifox'), superpowers(), readGitlabToken(stateDir),
  ])
  const requiredMcp = ['FeishuProjectMcp', 'code_review']
  const missingMcp = requiredMcp.filter(name => !mcp.names.includes(name))
  const feishu = settings.sources['feishu-project']
  const feishuOn = !!feishu?.enabled
  let feishuDetail = '未启用飞书项目来源'
  let feishuOk = false
  if (feishu?.enabled) {
    const parsed = FeishuProjectConfigSchema.safeParse(feishu.config)
    if (!parsed.success) feishuDetail = `配置无效：${parsed.error.issues[0]?.message ?? 'unknown'}`
    else if (!parsed.data.spaces.some(space => space.spaceKey)) feishuDetail = '没有空间 key'
    else if (parsed.data.mcpUrl === '') feishuDetail = '未配置 MCP 地址（或环境变量 FEISHU_MCP_URL）'
    else { feishuOk = true; feishuDetail = `${parsed.data.spaces.length} 个空间，成员 ${parsed.data.members}` }
  }
  const delivery = settings.executor.gitlab
  const deliveryOk = Boolean(token)
  const deliveryDetail = deliveryOk
    ? `${delivery.host}；仓库取自工作区 origin`
    : '尚未保存 GitLab token'
  return [
    { id: 'mcp', label: 'MCP 服务', required: feishuOn, ok: !feishuOn || missingMcp.length === 0,
      detail: feishuOn ? mcp.error ?? (missingMcp.length ? `缺少 ${missingMcp.join(', ')}` : `已配置 ${mcp.names.join(', ')}`) : '未启用飞书项目来源，跳过' },
    { id: 'meegle', label: 'meegle CLI', required: feishuOn, ok: !feishuOn || meegle.ok, detail: feishuOn ? meegle.detail : '未启用飞书项目来源，跳过' },
    { id: 'apifox', label: 'apifox CLI', required: feishuOn, ok: !feishuOn || apifox.ok, detail: feishuOn ? apifox.detail : '未启用飞书项目来源，跳过' },
    { id: 'superpowers', label: 'superpowers', required: false, ok: powers.ok, detail: powers.detail },
    // Reading a worker's transcript is how resources answer a read pointer; a host without it must say so here, not fail per read.
    { id: 'host-transcript', label: '宿主 transcript 接口', required: false,
      ok: typeof host?.sessionQuery?.observeSession === 'function',
      detail: typeof host?.sessionQuery?.observeSession === 'function' ? 'sessionQuery.observeSession 可用' : 'sessionQuery.observeSession 不可用，transcript 读取会失败' },
    { id: 'feishu-project', label: '飞书项目配置', required: true, ok: feishuOk, detail: feishuDetail },
    { id: 'delivery', label: '交付仓库', required: true, ok: deliveryOk, detail: deliveryDetail },
  ]
}
