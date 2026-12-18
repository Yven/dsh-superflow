import { afterEach, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import type { Agent, ModelSelection } from '@deepseek-ai/dsh-agent'
import { initializeRoleModel } from '../src/app/role-models.ts'
const contexts: Context[] = []
afterEach(async () => { await Promise.all(contexts.splice(0).map(ctx => ctx.fiber.dispose())); vi.restoreAllMocks() })
async function fixture(header?: ModelSelection, selected?: ModelSelection) {
  const ctx = new Context(); contexts.push(ctx)
  ctx.reflect.provide('sessionProjections', { register: async () => () => {} })
  await ctx.plugin(SystemPrompt)
  const resolve = vi.fn(async value => value)
  const flush = vi.fn(async () => {})
  ctx.reflect.provide('llm', { resolveCallConfig: resolve })
  ctx.reflect.provide('sessionPersistence', { flush })
  const events: { type: string; value: ModelSelection }[] = []
  if (selected) events.push({ type: 'model/selection', value: selected })
  const session = {
    requestHeader: () => header ? { config: header } : undefined,
    snapshotEvents: () => events,
    append: (type: string, value: ModelSelection) => { const event = { type, value }; events.push(event); ctx.emit('session/event', session as never, event as never); return event },
  }
  const agent = { ctx, session } as unknown as Agent
  return { ctx, agent, events, resolve, flush }
}
it('seeds a brand-new session with the role model without saving the host default', async () => {
  const { ctx, agent, events, resolve, flush } = await fixture()
  await initializeRoleModel(ctx, agent, { provider: 'worker-provider', model: 'worker-model' })
  expect(resolve).toHaveBeenCalledWith({ provider: 'worker-provider', model: 'worker-model' })
  expect(events.map(event => event.type)).toContain('model/selection')
  expect((await ctx.systemPrompt.assemble()).variables).toMatchObject({ provider: 'worker-provider', model: 'worker-model' })
  expect(flush).toHaveBeenCalledOnce()
})
it.each(['header', 'selection'])('preserves a resumed Session with existing %s', async kind => {
  const existing = { provider: 'existing', model: 'keep' }
  const { ctx, agent, events, resolve } = await fixture(kind === 'header' ? existing : undefined, kind === 'selection' ? existing : undefined)
  await initializeRoleModel(ctx, agent, { provider: 'worker', model: 'new' })
  expect(resolve).not.toHaveBeenCalled()
  expect(events.filter(event => event.type === 'model/selection')).toHaveLength(kind === 'selection' ? 1 : 0)
})
it('leaves an unset role model to the host', async () => {
  const { ctx, agent, events, resolve } = await fixture()
  await initializeRoleModel(ctx, agent, null)
  expect(resolve).not.toHaveBeenCalled()
  expect(events).toHaveLength(0)
})
