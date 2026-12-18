import { describe, expect, it } from 'vitest'
import { FeishuProjectConfigSchema } from '../src/sources/feishu-project.ts'

describe('FeishuProjectConfigSchema', () => {
  it('accepts a fresh, not-yet-configured Source', () => {
    expect(FeishuProjectConfigSchema.parse({})).toMatchObject({ spaces: [], members: '' })
  })

  it('requires members once a space is configured', () => {
    const parsed = FeishuProjectConfigSchema.safeParse({ spaces: [{ projectName: '研发后台' }] })
    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues.map(issue => issue.path.join('.'))).toContain('members')
  })

  it('requires a name for every space row', () => {
    const parsed = FeishuProjectConfigSchema.safeParse({ spaces: [{}], members: '张三' })
    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues.map(issue => issue.path.join('.'))).toContain('spaces.0.projectName')
  })
})
