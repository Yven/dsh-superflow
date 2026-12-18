import { describe, expect, it } from 'vitest'
import { currentUserKey, todaySubtasks } from '../src/sources/feishu-project.ts'

describe('todaySubtasks', () => {
  const ME = '7000000000000000001'
  const OTHER = '7000000000000000002'
  const owner = (key: string) => JSON.stringify([{ username: key }])
  const detail = {
    list: [
      // The node's own schedule covers today, but its subtask's doesn't: only subtask dates count.
      { basic: { name: '需求评审' }, schedule: { estimate_start_time: '2026-12-10', estimate_finish_time: '2026-12-20' },
        sub_tasks: [
          { sub_task_id: '1', sub_task_name: '评审今天', is_finished: false, owner: owner(ME), estimate_start_date: '2026-12-16T00:00:00+08:00', estimate_end_date: '2026-12-16T23:59:59+08:00' },
          { sub_task_id: '2', sub_task_name: '明天', is_finished: false, owner: owner(ME), estimate_start_date: '2026-12-17T00:00:00+08:00', estimate_end_date: '2026-12-17T23:59:59+08:00' },
        ] },
      { basic: { name: '开发中' }, sub_tasks: [
        { sub_task_id: '3', sub_task_name: '已完成', is_finished: true, owner: owner(ME), estimate_start_date: '2026-12-16', estimate_end_date: '2026-12-16' },
        { sub_task_id: '4', sub_task_name: '跨天', is_finished: false, owner: owner(ME), estimate_start_date: '2026-12-15', estimate_end_date: '2026-12-17' },
        { sub_task_id: '1', sub_task_name: '重复', is_finished: false, owner: owner(ME), estimate_start_date: '2026-12-16', estimate_end_date: '2026-12-16' },
        { sub_task_id: '5', sub_task_name: '无排期', is_finished: false, owner: owner(ME), estimate_start_date: '', estimate_end_date: '' },
        { sub_task_id: '8', sub_task_name: '别人的', is_finished: false, owner: owner(OTHER), estimate_start_date: '2026-12-16', estimate_end_date: '2026-12-16' },
        { sub_task_id: '9', sub_task_name: '无负责人', is_finished: false, estimate_start_date: '2026-12-16', estimate_end_date: '2026-12-16' },
      ] },
      { basic: { name: '测试中' }, sub_tasks: [
        { sub_task_id: '6', sub_task_name: '结束于今天', is_finished: false, owner: owner(ME), estimate_start_date: '2026-12-10', estimate_end_date: '2026-12-16T23:59:59+08:00' },
        { sub_task_id: '10', sub_task_name: '多负责人含我', is_finished: false, owner: JSON.stringify([{ username: OTHER }, { username: ME }]), estimate_start_date: '2026-12-16', estimate_end_date: '2026-12-16' },
      ] },
      { basic: { name: '文档完善' }, sub_tasks: [
        { sub_task_id: '7', sub_task_name: '单边今天', is_finished: false, owner: owner(ME), estimate_end_date: '2026-12-16' },
      ] },
    ],
  }

  it('keeps unfinished subtasks assigned to me from every node whose own schedule covers today, with their schedule', () => {
    expect(todaySubtasks(detail, '2026-12-16', ME)).toEqual([
      { id: '1', name: '评审今天', schedule: '2026-12-16' },
      { id: '4', name: '跨天', schedule: '2026-12-15 ~ 2026-12-17' },
      { id: '6', name: '结束于今天', schedule: '2026-12-10 ~ 2026-12-16' },
      { id: '10', name: '多负责人含我', schedule: '2026-12-16' },
      { id: '7', name: '单边今天', schedule: '2026-12-16' },
    ])
  })

  it('ignores missing nodes and empty schedules', () => {
    expect(todaySubtasks({ list: [{ basic: { name: '开发中' }, sub_tasks: [{ sub_task_name: '无排期', owner: owner(ME) }] }] }, '2026-12-16', ME)).toEqual([])
    expect(todaySubtasks(undefined, '2026-12-16', ME)).toEqual([])
  })

  it('shows nothing when the current user key is unknown', () => {
    expect(todaySubtasks(detail, '2026-12-16', undefined)).toEqual([])
  })

  it('reads my user key whether the MCP client returns the user array or its text inside data', async () => {
    const users = [{ user_key: ME, username: ME }]
    const caller = (answer: unknown) => ({ call: async () => answer }) as never
    expect(await currentUserKey(caller(users))).toBe(ME)
    expect(await currentUserKey(caller(`${JSON.stringify(users)}log_id: 123`))).toBe(ME)
    expect(await currentUserKey(caller({ data: JSON.stringify(users) }))).toBe(ME)
    expect(await currentUserKey(caller({ data: '[]' }))).toBeUndefined()
    expect(await currentUserKey({ call: async () => { throw new Error('offline') } } as never)).toBeUndefined()
  })
})
