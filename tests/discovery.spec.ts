import { describe, expect, it } from 'vitest'
import { discoveryTriggers } from '../src/app/discovery.ts'

const item = {
  space: 'develop-php', typeKey: 'story', id: '1000000001', nodeKey: 'state_0', nodeName: '计划编制',
  title: '示例功能接入需求', owner: 'ou_owner', ownerName: '测试成员',
  url: 'https://meego.example/develop-php/story/1000000001',
}
const at = '2026-12-08T00:00:00.000Z'

describe('discovery triggers', () => {
  it('builds one addressed trigger per work item, attributed to the responsible person', () => {
    const [trigger] = discoveryTriggers([item], at)
    expect(trigger).toMatchObject({
      source: 'feishu-project', human: true, addressed: 'direct', at, url: item.url,
      threads: [{ source: 'feishu-project', id: 'develop-php/story/1000000001' }],
      actor: { source: 'feishu-project', id: 'ou_owner' },
      meta: { space: 'develop-php', typeKey: 'story', workItemId: '1000000001', nodeKey: 'state_0', nodeName: '计划编制' },
    })
    expect(trigger!.text).toContain('示例功能接入需求')
    expect(trigger!.text).toContain('计划编制')
  })
  it('gives the same work item at the same node the same id, and a later node a new one', () => {
    const [first] = discoveryTriggers([item], at)
    const [again] = discoveryTriggers([item], '2026-12-09T00:00:00.000Z')
    const [moved] = discoveryTriggers([{ ...item, nodeKey: 'state_1', nodeName: '开发中' }], at)
    expect(again!.id).toBe(first!.id)
    expect(moved!.id).not.toBe(first!.id)
  })
})
