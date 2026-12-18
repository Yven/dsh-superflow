import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { relocateExecution } from '../src/executor/dsh.ts'
import type { Ticket } from '../src/core/index.ts'

const ticket = (workspacePath?: string): Ticket => ({
  id: 't1',
  workspace: workspacePath ? { path: workspacePath } : undefined,
  execution: { name: 'log-export-abort-t1', directory: 'C:/state/superagent/work/log-export-abort-t1', assignment: '' },
} as unknown as Ticket)

describe('a ticket execution prepared before acceptance', () => {
  it('moves under the checkout a person named at G1', () => {
    const relocated = relocateExecution(ticket('D:/work/yanfa_log_center'))
    expect(relocated.execution?.directory).toBe(join('D:/work/yanfa_log_center', '.dsh', 'worktrees', 'log-export-abort-t1'))
  })

  it('is left alone without a workspace, or once already inside it', () => {
    const noWorkspace = ticket()
    expect(relocateExecution(noWorkspace)).toBe(noWorkspace)
    const moved = relocateExecution(ticket('D:/work/yanfa_log_center'))
    expect(relocateExecution(moved)).toBe(moved)
  })
})
