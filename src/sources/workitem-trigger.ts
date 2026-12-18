/** Builds Triggers from Feishu Project work items: the v2 intake, where a work item waiting in a node becomes a ticket. */
import { key } from '../core/ids.ts'
import type { Trigger } from '../core/model.ts'

/** The fields the poll keeps from a `search_by_mql` row. */
export interface WorkItem {
  id: number
  name: string
  node: string
  status: string
  priority: string
}

/** The space and type a work item was read from, kept on its Trigger so later writes address the same space. */
export interface WorkItemContext {
  spaceKey: string
  projectName: string
  type: string
  /** The type key the web URL uses (`story`), not the configured display name (`需求`). */
  typeKey: string
  /** Origin of the Feishu Project site, derived from the MCP endpoint. */
  webBase: string
}

/** Reads one MQL cell, which the server tags by `value_type`. */
export function cell(row: { moql_field_list?: { key?: string; value?: Record<string, unknown> }[] }, field: string): string {
  const item = row.moql_field_list?.find(entry => entry.key === field)?.value as Record<string, any> | undefined
  if (!item) return ''
  // The server sends the typed value bare (`{ string_value: 'x' }`) or, on some builds, one level deeper.
  const typed = (value: any): any => value?.string_value ?? value?.long_value ?? value
  const string = typed(item.string_value)
  if (typeof string === 'string' && string) return string
  const long = typed(item.long_value)
  if (long !== undefined && long !== null && long !== '') return String(long)
  // `key_label_value` carries the label beside its key; a list wraps one or more of them.
  const one = typed(item.key_label_value)
  if (typeof one?.label === 'string') return one.label
  const list = typed(item.key_label_value_list) ?? item.key_label_value_list
  const first = Array.isArray(list) ? list[0] : Array.isArray(list?.key_label_value_list) ? list.key_label_value_list[0] : undefined
  return typeof first?.label === 'string' ? first.label : ''
}

/**
 * Builds the Trigger for one work item in the configured nodes. Its id names the work item, the configured node set and the
 * status, so a poll that sees the same work item again stores nothing new, while a status change becomes a new event.
 */
export function workItemTrigger(item: WorkItem, member: string, context: WorkItemContext): Trigger {
  const thread = String(item.id)
  const url = `${context.webBase}/${context.spaceKey}/${context.typeKey}/detail/${item.id}`
  const text = `工单 #${item.id} ${item.name}（节点 ${item.node}，状态 ${item.status}，优先级 ${item.priority}）：${url}`
  return {
    id: key('feishu-workitem', thread, item.node, item.status),
    source: 'feishu-project',
    threads: [{ source: 'feishu-project', id: thread }],
    actor: { source: 'feishu-project', id: member },
    human: true,
    addressed: 'mention',
    at: new Date().toISOString(),
    text,
    url,
    meta: {
      workItemId: item.id, name: item.name, node: item.node, status: item.status, priority: item.priority,
      spaceKey: context.spaceKey, projectName: context.projectName, type: context.type, typeKey: context.typeKey, url,
    },
  }
}

export interface WorkItemQueryInput {
  projectName: string
  type: string
  nodes: readonly string[]
  roles: readonly string[]
  members: readonly string[]
  limit: number
}

/**
 * The MQL for one space and type: work items in any configured node whose configured role contains any configured member.
 * Node names go through `any_match` because the node function does not accept `IN`; role fields are arrays matched with a tuple.
 */
export function workItemQuery(input: WorkItemQueryInput): string {
  const quote = (text: string): string => `'${text.replace(/'/g, "\\'")}'`
  const nodes = input.nodes.map(quote).join(', ')
  const roles = input.roles.map(role => `array_contains(\`__${role}\`, (${input.members.map(quote).join(', ')}))`).join(' OR ')
  return `SELECT \`work_item_id\`, \`name\`, \`priority\`, \`work_item_status\` FROM \`${input.projectName}\`.\`${input.type}\` `
    + `WHERE any_match(in_progress_nodes_name(), x -> x IN (${nodes})) AND (${roles}) LIMIT ${input.limit}`
}
