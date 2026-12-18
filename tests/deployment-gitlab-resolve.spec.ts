import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveGitlab } from '../src/deployment.ts'
import { testMachine } from './fixtures/deployment.ts'

const reply = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('resolveGitlab', () => {
  it('requires GITLAB_TOKEN', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    await expect(resolveGitlab(testMachine({ stateDir: 's' }), { host: 'gitlab.example.com' }, ''))
      .rejects.toMatchObject({ code: 'gitlabTokenUnset' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('reports a token the site rejects', async () => {
    vi.stubGlobal('fetch', async () => reply(401, { message: '401 Unauthorized' }))
    await expect(resolveGitlab(testMachine({ stateDir: 's' }), { host: 'gitlab.example.com' }, 'bad'))
      .rejects.toMatchObject({ code: 'gitlabTokenRejected' })
  })

  it('verifies the account and leaves the repository to the workspace', async () => {
    vi.stubGlobal('fetch', async () => reply(200, { id: 82, username: 'chenyifan1' }))
    await expect(resolveGitlab(testMachine({ stateDir: 's' }), { host: 'gitlab.leniu.com' }, 'good'))
      .resolves.toMatchObject({ repository: '', host: 'gitlab.leniu.com', login: 'chenyifan1', noreply: 'chenyifan1@users.noreply.gitlab.leniu.com' })
  })
})
