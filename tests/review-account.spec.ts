import { describe, expect, it } from 'vitest'
import { reviewAccount } from '../src/deployment.ts'
import { testDeployment } from './fixtures/deployment.ts'

const gitlab = { repository: 'rd/gm', host: 'gitlab.example.com', cli: '/opt/glab', login: 'bot', noreply: 'bot@users.noreply.gitlab.example.com' }

describe('reviewAccount', () => {
  it('prefers the GitLab account and its host', () => {
    expect(reviewAccount(testDeployment({ stateDir: 's', gitlab })))
      .toEqual({ cli: '/opt/glab', login: 'bot', host: 'gitlab.example.com' })
  })

  it('falls back to the GitHub account on github.com', () => {
    const deployment = testDeployment({ stateDir: 's' })
    const account = reviewAccount(deployment)
    expect(account.host).toBe('github.com')
    expect(account.login).toBe(deployment.github!.login)
  })
})
