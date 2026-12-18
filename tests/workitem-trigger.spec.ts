import { describe, expect, it } from 'vitest'
import { cell, workItemQuery, workItemTrigger } from '../src/sources/workitem-trigger.ts'

const row = (fields: Record<string, unknown>): { moql_field_list: { key: string; value: Record<string, unknown> }[] } =>
  ({ moql_field_list: Object.entries(fields).map(([key, value]) => ({ key, value: value as Record<string, unknown> })) })

describe('cell', () => {
  it('reads the string, long and label shapes MQL uses', () => {
    const answered = row({
      name: { value_type: 'string_value', string_value: { string_value: '日志合并' } },
      work_item_id: { value_type: 'long_value', long_value: { long_value: 7200038289 } },
      priority: { value_type: 'key_label_value', key_label_value: { key: '1', label: 'P1' } },
      work_item_status: { value_type: 'key_label_value_list', key_label_value_list: [{ key: 'started', label: '开始' }] },
    })
    expect(cell(answered, 'name')).toBe('日志合并')
    expect(cell(answered, 'work_item_id')).toBe('7200038289')
    expect(cell(answered, 'priority')).toBe('P1')
    expect(cell(answered, 'work_item_status')).toBe('开始')
    expect(cell(answered, 'missing')).toBe('')
  })

  it('reads the bare values the server sends, without the second wrapper', () => {
    const answered = row({
      name: { value_type: 'string_value', string_value: '日志合并' },
      work_item_id: { value_type: 'long_value', long_value: 7200038289 },
      priority: { value_type: 'key_label_value', key_label_value: { key: '1', label: 'P1' } },
      work_item_status: { value_type: 'key_label_value_list', key_label_value_list: [{ key: 'started', label: '开始' }] },
    })
    expect(cell(answered, 'name')).toBe('日志合并')
    expect(cell(answered, 'work_item_id')).toBe('7200038289')
    expect(cell(answered, 'priority')).toBe('P1')
    expect(cell(answered, 'work_item_status')).toBe('开始')
  })
})

describe('workItemQuery', () => {
  const context = { spaceKey: 'develop-php', projectName: '研发后台', type: '需求', typeKey: 'story', webBase: 'https://project.feishu.cn' }

  it('matches any configured node and a role field containing any configured member', () => {
    expect(workItemQuery({ projectName: '研发后台', type: '需求', nodes: ['计划编制', '需求评审'], roles: ['开发', '后端'], members: ['测试成员', '张三'], limit: 50 }))
      .toBe('SELECT `work_item_id`, `name`, `priority`, `work_item_status` FROM `研发后台`.`需求` '
        + "WHERE any_match(in_progress_nodes_name(), x -> x IN ('计划编制', '需求评审')) AND (array_contains(`__开发`, ('测试成员', '张三')) OR array_contains(`__后端`, ('测试成员', '张三'))) LIMIT 50")
  })

  it('escapes a quote in a configured value', () => {
    expect(workItemQuery({ projectName: 'A', type: 'B', nodes: ["it's"], roles: ['R'], members: ['M'], limit: 1 })).toContain("'it\\'s'")
  })

  it('carries the space and type on the trigger so later writes address the same space', () => {
    const trigger = workItemTrigger({ id: 1, name: 'n', node: '计划编制', status: '计划编制', priority: 'P1' }, '测试成员', context)
    expect(trigger.meta).toMatchObject({ spaceKey: 'develop-php', projectName: '研发后台', type: '需求', typeKey: 'story' })
    expect(trigger.url).toBe('https://project.feishu.cn/develop-php/story/detail/1')
  })
})

describe('workItemTrigger', () => {
  const item = { id: 1000000001, name: '示例功能接入需求', node: '计划编制', status: '计划编制', priority: 'P1' }
  const context = { spaceKey: 'develop-php', projectName: '研发后台', type: '需求', typeKey: 'story', webBase: 'https://project.feishu.cn' }

  it('is addressed to the agent and names the work item and node', () => {
    const trigger = workItemTrigger(item, '测试成员', context)
    expect(trigger.source).toBe('feishu-project')
    expect(trigger.addressed).toBe('mention')
    expect(trigger.threads).toEqual([{ source: 'feishu-project', id: '1000000001' }])
    expect(trigger.text).toContain('1000000001')
    expect(trigger.text).toContain('计划编制')
  })

  it('keeps its id across polls and changes it when the node or status changes', () => {
    const first = workItemTrigger(item, '测试成员', context)
    expect(workItemTrigger(item, '测试成员', context).id).toBe(first.id)
    expect(workItemTrigger({ ...item, node: '开发中' }, '测试成员', context).id).not.toBe(first.id)
    expect(workItemTrigger({ ...item, status: '开始' }, '测试成员', context).id).not.toBe(first.id)
  })
})
