/** A worker's background work in DSH: waiting for its shell jobs and subagents, and stopping them. */
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { expect, it, vi } from 'vitest'
import { stopBackground, stopSubagents, untilQuiet } from '../src/executor/background.ts'
import { jobRegistry } from './fixtures/host.ts'

interface Setup {
  live?: () => readonly { id: string; kind?: string }[]
  waitForTreeWork?: () => Promise<boolean>
  onTreeWork?: () => void
  drainDescendants?: () => Promise<void>
}

/** A context with DSH's job registry and subagents, and an idle worker agent. */
function setup(options: Setup = {}) {
  const jobs = jobRegistry()
  const agent = { id: 'worker-t1', status: 'idle', whenIdle: async () => {}, inbox: { nextTurn: [], nextStep: [] }, cancel: vi.fn() } as unknown as
    Agent & { status: string; cancel: ReturnType<typeof vi.fn> }
  const subagents = {
    waitForTreeWork: vi.fn(async () => { options.onTreeWork?.(); return options.waitForTreeWork ? await options.waitForTreeWork() : false }),
    listDescendants: vi.fn(async () => options.live?.() ?? []),
    drainDescendants: vi.fn(options.drainDescendants ?? (async () => {})),
  }
  const services: Record<string, unknown> = { jobs: jobs.service, subagents }
  const ctx = {
    get: (name: string) => services[name],
    agents: { get: (id: string) => id === agent.id ? agent : { id } as unknown as Agent },
  } as unknown as Context
  return { ctx, agent, jobs, subagents }
}

it('is not quiet when the worker left idle while its subagents ran, and its own idle looks again', async () => {
  let woke = false
  const { ctx, agent, jobs } = setup({
    waitForTreeWork: async () => true,
    onTreeWork: () => {
      // The job settles meanwhile, and its end wakes the worker.
      if (woke) return
      woke = true
      jobs.end(id)
      agent.status = 'running'
    },
  })
  const id = jobs.run('worker-t1')
  expect(await untilQuiet(ctx, agent, new AbortController().signal)).toBe(false)
})

it('stops waiting for subagents that never settle once the host stops', async () => {
  const { ctx, agent } = setup({ waitForTreeWork: () => new Promise(() => {}) })
  const stop = new AbortController()
  const quiet = untilQuiet(ctx, agent, stop.signal)
  // The host stops while the wait for its subagents runs.
  await Promise.resolve()
  stop.abort()
  expect(await quiet).toBe(false)
})

it('looks at the jobs only when one ends, not at each output of a noisy one', async () => {
  const { ctx, agent, jobs } = setup()
  const id = jobs.run('worker-t1')
  const stop = new AbortController()
  const quiet = untilQuiet(ctx, agent, stop.signal)
  await new Promise(resolve => setTimeout(resolve, 0))
  const looked = jobs.service.list.mock.calls.length
  for (let line = 0; line < 100; line++) jobs.output(id)
  expect(jobs.service.list.mock.calls.length).toBe(looked)
  jobs.end(id)
  expect(await quiet).toBe(true)
})

it('returns true once the subagents that ran all ended', async () => {
  const tree = Promise.withResolvers<boolean>()
  let calls = 0
  const { ctx, agent } = setup({ waitForTreeWork: () => { calls += 1; return calls === 1 ? tree.promise : Promise.resolve(false) } })
  const quiet = untilQuiet(ctx, agent, new AbortController().signal)
  tree.resolve(true)
  expect(await quiet).toBe(true)
})

it('gives up a release of subagents that does not end within 10 seconds, and cancels the turn their ends woke', async () => {
  const { ctx, agent } = setup({ live: () => [{ id: 'child-1', kind: 'agent' }], drainDescendants: () => new Promise(() => {}) })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    let stopped = false
    const stopping = stopSubagents(ctx, agent).then(() => { stopped = true })
    await vi.advanceTimersByTimeAsync(9_999)
    expect(stopped).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await stopping
  } finally { vi.useRealTimers() }
  expect(agent.cancel).toHaveBeenCalledWith({ kind: 'user' }, { keepInbox: false })
})

it('does not report a kill that raced with the job ending as a failed stop', async () => {
  const { ctx, jobs } = setup()
  const id = jobs.run('worker-t1')
  jobs.service.kill.mockImplementationOnce(() => { jobs.end(id); throw new Error('the job is not running') })
  await expect(stopBackground(ctx, 'worker-t1', 'assignment ended')).resolves.toBeUndefined()
})
