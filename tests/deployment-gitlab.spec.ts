import { describe, expect, it } from 'vitest'
import { GitlabAccountsSchema } from '../src/deployment.ts'

describe('GitLab account configuration', () => {
  it('defaults to gitlab.com without a repository', () => {
    expect(GitlabAccountsSchema.parse({})).toEqual({ host: 'gitlab.com', cli: '', account: '', email: '' })
  })
  it('accepts a self-hosted instance and ignores a stored repository', () => {
    expect(GitlabAccountsSchema.parse({ repository: 'rd/gm', host: 'gitlab.example.com' }))
      .toEqual({ host: 'gitlab.example.com', cli: '', account: '', email: '' })
  })
})
