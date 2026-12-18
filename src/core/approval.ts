/** Which work-item nodes an approval may close, and once: the guard the worker cannot route around. */
import type { WorkItem } from './model.ts'

/** The nodes the agent may close on a person's behalf in this deployment. */
export const CLOSABLE_NODES = ['state_22', 'state_13', 'state_0', 'state_1'] as const

/**
 * Whether an approval may close `nodeId` on `workItem`: only a listed node, only the ticket's own current node, and only if
 * the agent has not already signed that node.
 */
export function closableNode(workItem: WorkItem, nodeId: string): boolean {
  return (CLOSABLE_NODES as readonly string[]).includes(nodeId)
    && nodeId === workItem.nodeKey && !(workItem.advanced ?? []).includes(nodeId)
}
