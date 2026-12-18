/**
 * The Feishu Project Source: work items waiting in a configured node become Triggers.
 *
 * The Meego MCP server is an HTTP endpoint, so the poll speaks MCP directly from the host instead of borrowing an agent turn.
 * Each configured space, type and node is queried once per interval; the configured roles are OR'ed and the configured members
 * are matched inside each role field. Re-reading the same work item in the same node and status stores nothing.
 */
import { exec } from 'node:child_process'
import { promisify } from 'node:util'
import type { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import { cell, workItemQuery, workItemTrigger } from './workitem-trigger.ts'
import { sourceContext, type SourceContext } from './host.ts'
import { KV, type TodaySubtask } from '../kv.ts'
import type { FieldSpec, SourceKind } from './kind.ts'
import { mcpClient, type McpCaller } from './mcp.ts'
import { pause } from './poll.ts'

const run = promisify(exec)
/** Characters a query value must not carry: they would break the shell call that resolves a space name. */
const UNSAFE = /[\r\n"]/

const ListSchema = z.string().trim().min(1).refine(value => splitList(value).length > 0, 'A comma-separated list needs one entry')
/** Splits the comma-separated configuration lists the panel edits as text. */
export function splitList(value: string): string[] {
  return value.split(',').map(item => item.trim()).filter(Boolean)
}

const SpaceSchema = z.object({
  /** The space name MQL addresses, such as `研发后台`; the panel asks for it and resolves the key. */
  projectName: z.string().trim().default(''),
  /** The space key the MCP tool expects, such as `develop-php`; filled by `prepare` when left empty. */
  spaceKey: z.string().trim().max(64).default(''),
}).strict()

/** Fields shared by the current configuration and the single-space one it replaces. */
const LegacyShape = z.object({
  spaceKey: z.string().optional(), projectName: z.string().optional(), type: z.string().optional(),
  nodes: z.string().optional(), role: z.string().optional(), member: z.string().optional(),
  mcpUrl: z.string().optional(), mcpToken: z.string().optional(), pollSeconds: z.number().optional(),
}).passthrough()

export const FeishuProjectConfigSchema = z.preprocess((input: unknown) => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input
  const raw = input as Record<string, unknown>
  if (Array.isArray(raw.spaces)) return raw
  const legacy = LegacyShape.safeParse(raw)
  if (!legacy.success) return input
  const old = legacy.data
  return {
    spaces: old.projectName ? [{ projectName: old.projectName, spaceKey: old.spaceKey ?? '' }] : [],
    types: old.type ?? '需求',
    nodes: old.nodes ?? '计划编制,需求评审,开发中',
    roles: old.role ?? '后端',
    members: old.member ?? '',
    mcpUrl: old.mcpUrl ?? '',
    mcpToken: old.mcpToken ?? '',
    pollSeconds: old.pollSeconds ?? 3600,
  }
}, z.object({
  /** Every configured space; one query set per space. An empty list keeps a fresh, not-yet-configured Source valid. */
  spaces: z.array(SpaceSchema).default([]),
  /** Work item types, comma-separated, such as `需求,任务`. */
  types: ListSchema.default('需求'),
  /** Nodes whose work items are worth a ticket, comma-separated. */
  nodes: ListSchema.default('计划编制,需求评审,开发中'),
  /** Roles whose people are matched, comma-separated, such as `开发,后端`. */
  roles: ListSchema.default('后端').refine(value => splitList(value).every(role => !role.includes('`')), 'A role name cannot contain a backtick'),
  /** People matched inside the roles, comma-separated; required before the Source is enabled. */
  members: z.string().trim().default(''),
  /** The MCP endpoint; empty falls back to FEISHU_MCP_URL. */
  mcpUrl: z.string().default(''),
  /** The MCP token; empty falls back to FEISHU_MCP_TOKEN. */
  mcpToken: z.string().default(''),
  pollSeconds: z.number().int().min(300).max(86400).default(3600),
}).strict().superRefine((config, ctx) => {
  // A fresh Source is valid while it stays empty; once a space is added, the rest of the query must be usable.
  if (config.spaces.length === 0) return
  config.spaces.forEach((space, index) => {
    if (!space.projectName) ctx.addIssue({ code: 'custom', path: ['spaces', index, 'projectName'], message: 'A space needs its name' })
  })
  if (splitList(config.members).length === 0) ctx.addIssue({ code: 'custom', path: ['members'], message: 'At least one member is required' })
}))
export type FeishuProjectConfig = z.output<typeof FeishuProjectConfigSchema>

const fields: FieldSpec[] = [
  { key: 'spaces', type: 'rows', label: { zh: '空间', en: 'Spaces' }, hint: {
    zh: '只填空间名称，保存时通过 meegle 自动解析空间 key。', en: 'Enter the space name; saving resolves its key with meegle.' },
    columns: [
      { key: 'projectName', type: 'text', label: { zh: '空间名称', en: 'Space name' } },
    ] },
  { key: 'types', type: 'text', label: { zh: '工作项类型', en: 'Work item types' }, hint: { zh: '逗号分隔，例如 需求,任务。', en: 'Comma separated, such as 需求,任务.' } },
  { key: 'nodes', type: 'text', label: { zh: '接收的节点', en: 'Nodes' }, hint: { zh: '逗号分隔，例如 计划编制,需求评审,开发中。', en: 'Comma separated, such as 计划编制,需求评审,开发中.' } },
  { key: 'roles', type: 'text', label: { zh: '角色', en: 'Roles' }, hint: { zh: '逗号分隔，例如 开发,后端；任一角色包含成员即命中。', en: 'Comma separated, such as 开发,后端; a member in any role matches.' } },
  { key: 'members', type: 'text', label: { zh: '负责人', en: 'Members' }, hint: { zh: '逗号分隔；任一角色字段包含其中一人即命中。', en: 'Comma separated; a role field containing any of them matches.' } },
  { key: 'mcpUrl', label: { zh: 'MCP 地址', en: 'MCP URL' }, type: 'text', advanced: true, hint: { zh: '留空则读 FEISHU_MCP_URL。', en: 'Empty reads FEISHU_MCP_URL.' } },
  { key: 'mcpToken', label: { zh: 'MCP token', en: 'MCP token' }, type: 'text', advanced: true, hint: { zh: '留空则读 FEISHU_MCP_TOKEN。', en: 'Empty reads FEISHU_MCP_TOKEN.' } },
  { key: 'pollSeconds', label: { zh: '轮询间隔（秒）', en: 'Poll interval (seconds)' }, type: 'number', min: 300, max: 86400, advanced: true },
]

/** One row of an MQL page, as the MCP tool returns it. */
interface MqlRow { moql_field_list?: { key?: string; value?: Record<string, unknown> }[] }
interface MqlAnswer { list?: { group_infos?: { count?: number }[] }[]; data?: Record<string, MqlRow[]> }

interface SubTaskRow {
  sub_task_id?: string
  sub_task_name?: string
  is_finished?: boolean
  estimate_start_date?: string
  estimate_end_date?: string
  /** JSON-encoded assignees, each carrying `username` (the user key). */
  owner?: string
}
export interface NodeDetail { list?: { basic?: { name?: string }; sub_tasks?: SubTaskRow[] }[] }

const datePart = (value: string | undefined): string => (value ?? '').slice(0, 10)
/** A subtask's schedule covers today when today lies between its start and end (or equals the only side present). */
function scheduledToday(task: SubTaskRow, today: string): boolean {
  const start = datePart(task.estimate_start_date), end = datePart(task.estimate_end_date)
  if (start && end) return start <= today && today <= end
  return start === today || end === today
}
/** A subtask's own schedule as shown in the overview: both ends, or the single end it has. */
function scheduleText(task: SubTaskRow): string {
  const start = datePart(task.estimate_start_date), end = datePart(task.estimate_end_date)
  return start && end && start !== end ? `${start} ~ ${end}` : start || end
}
/** User keys named by a subtask's JSON-encoded owner list. */
function ownerKeys(task: SubTaskRow): string[] {
  if (!task.owner) return []
  try {
    const parsed: unknown = JSON.parse(task.owner)
    return Array.isArray(parsed) ? parsed.flatMap(entry => {
      const username = (entry as { username?: unknown } | undefined)?.username
      return typeof username === 'string' && username ? [username] : []
    }) : []
  } catch {
    return []
  }
}
/** The user key of the Feishu account this Source polls as. */
export async function currentUserKey(mcp: McpCaller): Promise<string | undefined> {
  try {
    const answer = await mcp.call('search_user_info', { user_keys: ['current_login_user()'] }) as unknown
    // The MCP client parses the tool's text block: the text may itself be a JSON string of users, or an object carrying it as `data`.
    const raw: unknown = typeof answer === 'string' || Array.isArray(answer)
      ? answer : (answer as { data?: unknown } | undefined)?.data
    // The tool text may append a `log_id:` line after the JSON document.
    let list: unknown = raw
    if (typeof raw === 'string') {
      const text = raw.trim()
      const logAt = text.lastIndexOf('log_id:')
      const document = logAt >= 0 ? text.slice(0, logAt).trim() : text
      list = JSON.parse(document)
    }
    const first = Array.isArray(list) ? list[0] as { user_key?: unknown; username?: unknown } | undefined : undefined
    const key = first?.user_key ?? first?.username
    return typeof key === 'string' && key ? key : undefined
  } catch {
    return undefined
  }
}
/** The unfinished subtasks assigned to `ownerKey`, in every node, whose own schedule covers today. */
export function todaySubtasks(detail: NodeDetail | undefined, today: string, ownerKey: string | undefined): { id: string; name: string; schedule: string }[] {
  if (!ownerKey) return []
  const found: { id: string; name: string; schedule: string }[] = []
  const seen = new Set<string>()
  for (const node of detail?.list ?? []) {
    for (const task of node.sub_tasks ?? []) {
      const name = task.sub_task_name?.trim()
      if (task.is_finished || !name || !scheduledToday(task, today) || !ownerKeys(task).includes(ownerKey)) continue
      const id = task.sub_task_id ?? name
      if (seen.has(id)) continue
      seen.add(id)
      found.push({ id, name, schedule: scheduleText(task) })
    }
  }
  return found
}

interface SpaceCandidate { key: string; name: string; simpleName: string }

/** Collects every object carrying a project key from a `meegle project search` answer, whose envelope varies by version. */
function collectSpaces(value: unknown, found: SpaceCandidate[]): void {
  if (Array.isArray(value)) { for (const item of value) collectSpaces(item, found); return }
  if (!value || typeof value !== 'object') return
  const record = value as Record<string, unknown>
  const key = record.project_key ?? record.projectKey
  if (typeof key === 'string' && key) {
    const name = [record.name, record.project_name, record.projectName].find(item => typeof item === 'string' && item)
    const simple = [record.simple_name, record.simpleName].find(item => typeof item === 'string' && item)
    found.push({ key, name: typeof name === 'string' ? name : '', simpleName: typeof simple === 'string' ? simple : '' })
  }
  for (const child of Object.values(record)) collectSpaces(child, found)
}

/** Runs the Meegle CLI; its arguments are quoted so a space name with spaces stays one argument. */
async function meegle(args: readonly string[]): Promise<unknown> {
  const quoted = args.map(arg => process.platform === 'win32'
    ? `"${arg.replace(/"/g, '""')}"`
    : `'${arg.replace(/'/g, "'\\''")}'`).join(' ')
  const { stdout } = await run(`meegle ${quoted}`, { timeout: 30_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 })
  return JSON.parse(stdout)
}

/**
 * Resolves a space name to its project key with `meegle project search`, the command that exists for this conversion.
 * @throws when the CLI fails, or when the answer is empty or ambiguous, since guessing would take the wrong space's work items.
 */
export async function resolveSpaceKey(projectName: string): Promise<string> {
  if (UNSAFE.test(projectName)) throw new Error(`空间名称包含不允许的字符：${projectName}`)
  let answer: unknown
  try {
    answer = await meegle(['project', 'search', '--project-key', projectName, '--page-num', '1', '--format', 'json'])
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`无法解析空间“${projectName}”，请检查 meegle 是否已登录（meegle auth login）：${detail}`)
  }
  const found: SpaceCandidate[] = []
  collectSpaces(answer, found)
  const unique = [...new Map(found.map(space => [space.simpleName || space.key, space])).values()]
  const exact = unique.filter(space => space.name === projectName || space.simpleName === projectName)
  const candidates = exact.length ? exact : unique
  // MCP tools address a space by its simple name such as `develop-php`, not by the 24-character project key.
  const keyOf = (space: SpaceCandidate): string => space.simpleName || space.key
  if (candidates.length === 1) return keyOf(candidates[0]!)
  if (!candidates.length) throw new Error(`没有找到空间“${projectName}”，请检查空间名称或 meegle 权限。`)
  throw new Error(`空间“${projectName}”匹配到多个空间：${candidates.map(space => `${space.name || '(未命名)'}=${keyOf(space)}`).join('，')}；请把空间名称写得更精确。`)
}

/** Reads the work items of every configured space, type and node and takes each new one in as a Trigger. */
async function poll(source: SourceContext, config: FeishuProjectConfig, url: string, token: string): Promise<number> {
  const mcp = mcpClient({ url, token })
  const webBase = new URL(url).origin
  const types = splitList(config.types), nodes = splitList(config.nodes), roles = splitList(config.roles), members = splitList(config.members)
  let taken = 0
  const failures: string[] = []
  const today = new Date().toLocaleDateString('sv-SE')
  const todayRows: TodaySubtask[] = []
  const todaySeen = new Set<string>()
  const myKey = await currentUserKey(mcp)
  for (const space of config.spaces) {
    if (!space.spaceKey) { failures.push(`${space.projectName}: 缺少空间 key`); continue }
    // The web URL needs the type key (`story`); the configuration holds the display name (`需求`).
    const typeKeys = new Map(((await mcp.call('list_workitem_types', { project_key: space.spaceKey })
      .catch(() => undefined)) as { list?: { type_key?: string; name?: string }[] } | undefined)?.list
      ?.map(entry => [entry.name ?? '', entry.type_key ?? ''] as const) ?? [])
    for (const type of types) {
      const typeKey = typeKeys.get(type) || type
      for (const node of nodes) {
        try {
          const mql = workItemQuery({ projectName: space.projectName, type, nodes: [node], roles, members, limit: 50 })
          const answer = await mcp.call('search_by_mql', { mql, project_key: space.spaceKey }) as MqlAnswer
          for (const row of Object.values(answer.data ?? {}).flat()) {
            const id = Number(cell(row, 'work_item_id'))
            if (!id) continue
            const item = { id, name: cell(row, 'name'), node, status: cell(row, 'work_item_status'), priority: cell(row, 'priority') }
            source.receive(workItemTrigger(item, members[0]!,
              { spaceKey: space.spaceKey, projectName: space.projectName, type, typeKey, webBase }))
            taken += 1
            try {
              const detail = await mcp.call('get_node_detail',
                { work_item_id: String(id), project_key: space.spaceKey, need_sub_task: true }) as NodeDetail
              const url = `${webBase}/${space.spaceKey}/${typeKey}/detail/${id}`
              for (const task of todaySubtasks(detail, today, myKey)) {
                const rowId = `${id}:${task.id}`
                if (todaySeen.has(rowId)) continue
                todaySeen.add(rowId)
                todayRows.push({ id: rowId, title: item.name, subtask: task.name, schedule: task.schedule, url })
              }
            } catch {
              // A failed node detail must not fail the whole poll; this work item's subtasks appear after a later poll.
            }
          }
        } catch (error) {
          failures.push(`${space.projectName}/${type}/${node}: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
    }
  }
  if (failures.length) throw new Error(`${failures.length} 个查询失败，首个：${failures[0]}`)
  source.state.set(KV.feishuProject.todaySubtasks, todayRows)
  return taken
}

export const feishuProjectKind: SourceKind<FeishuProjectConfig> = {
  kind: 'feishu-project',
  title: { zh: '飞书项目', en: 'Feishu Project' },
  description: { zh: '多个空间与类型里、指定节点和角色下的工单；节点或状态变化会成为一条触发。', en: 'Work items in the configured spaces, types, nodes and roles; a node or status change becomes a Trigger.' },
  schema: FeishuProjectConfigSchema,
  fields,
  health: ['feishu-project'],
  // The poll itself selects the work items by configured member, role and node, so it needs no Policy allowlist.
  selfAuthorized: true,
  /** Resolves the space keys the panel leaves blank, before the configuration is stored. */
  async prepare(value) {
    const current = value as { enabled: boolean; config: unknown }
    const config = FeishuProjectConfigSchema.parse(current.config)
    const spaces = []
    for (const space of config.spaces) {
      // A stored 24-character hex key came from an older build; re-resolve it to the simple name MCP expects.
      const stale = /^[0-9a-f]{24}$/i.test(space.spaceKey)
      spaces.push(space.spaceKey && !stale ? space : { ...space, spaceKey: await resolveSpaceKey(space.projectName) })
    }
    return { enabled: current.enabled, config: { ...config, spaces } }
  },
}

export const name = 'dsh-superagent-feishu-project'
/** The kind is registered on the orchestrator, so it must exist before this plugin activates. */
export const inject = ['orchestrator']
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.orchestrator.sources.register(feishuProjectKind), 'feishu-project: source kind')
  ctx.effect(() => {
    const source = sourceContext(ctx.orchestrator, feishuProjectKind)
    const controller = new AbortController()
    const running = (async () => {
      while (!controller.signal.aborted) {
        const config = source.config<FeishuProjectConfig>(feishuProjectKind.kind)
        const url = config?.mcpUrl || process.env.FEISHU_MCP_URL || ''
        const token = config?.mcpToken || process.env.FEISHU_MCP_TOKEN || ''
        if (config && url) {
          try {
            const taken = await poll(source, config, url, token)
            const spaces = config.spaces.map(space => space.projectName).join(',')
            source.report('feishu-project', { state: 'ready', detail: `Feishu Project is polling ${spaces} (${taken} work items)` })
          } catch (error) {
            source.report('feishu-project', { state: 'error', detail: String(error) })
          }
        } else {
          source.state.set(KV.feishuProject.todaySubtasks, [])
          // Settings may not be readable yet right after activation; retry soon instead of sleeping a whole interval.
          await pause(5_000, controller.signal)
          continue
        }
        await pause((config?.pollSeconds ?? 3600) * 1000, controller.signal)
      }
    })().catch(() => undefined)
    return async () => { controller.abort(); await running }
  })
}
