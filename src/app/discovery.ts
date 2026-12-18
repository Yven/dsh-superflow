/** Turns the work items a discovery pass found in a work-item system into Triggers the core can evaluate. */
import { key } from '../core/ids.ts'
import type { Trigger } from '../core/model.ts'

/** One work item a discovery pass found, as the work-item system reported it. */
export interface DiscoveredItem {
  /** The space the work item lives in, such as a FeishuProject project key. */
  space: string
  typeKey: string
  id: string
  /** The node the work item waits at; a later node is new work, so it gets its own Trigger. */
  nodeKey: string
  nodeName: string
  title: string
  /** Who is responsible for it: the person the item is addressed to. */
  owner: string
  ownerName?: string
  url: string
  /** Where the item lives, for the card: the work-item system's own name for the space. */
  spaceName?: string
}

/**
 * Builds one Trigger per discovered item. The id is derived from the item and its node, so a discovery pass that runs again
 * stores each item once and a work item that moved to a later node becomes new work.
 */
export function discoveryTriggers(items: DiscoveredItem[], at: string): Trigger[] {
  return items.map(item => ({
    id: key('discovered', item.space, item.typeKey, item.id, item.nodeKey),
    source: 'feishu-project',
    threads: [{ source: 'feishu-project', id: `${item.space}/${item.typeKey}/${item.id}` }],
    actor: { source: 'feishu-project', id: item.owner },
    human: true,
    addressed: 'direct',
    at,
    text: `${item.title} — ${item.nodeName}${item.ownerName ? ` (${item.ownerName})` : ''}: ${item.url}`,
    url: item.url,
    meta: { space: item.space, spaceName: item.spaceName, typeKey: item.typeKey, workItemId: item.id,
      nodeKey: item.nodeKey, nodeName: item.nodeName, owner: item.owner },
  }))
}
