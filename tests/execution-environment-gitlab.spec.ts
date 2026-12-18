import { describe, expect, it } from 'vitest'
import { environmentOf } from '../src/app/execution-environment.ts'
import type { Settings } from '../src/policy.ts'
import type { SourceRegistry } from '../src/sources/registry.ts'
import { testDeployment } from './fixtures/deployment.ts'

const noSources = { environments: () => [], declarations: () => [] } as unknown as SourceRegistry
const settings = { executor: { directory: '', blockedCommands: [] } } as unknown as Settings
const gitlab = { repository: '', host: 'gitlab.example.com', cli: '/opt/glab', login: 'bot', noreply: 'bot@users.noreply.gitlab.example.com' }

describe('execution environment of a GitLab deployment', () => {
  it('declares the repository, host and account', () => {
    const vars = environmentOf({ deployment: testDeployment({ stateDir: 's', gitlab }), sources: noSources, settings })
    const byKey = new Map(vars.map(item => [item.key, item.value]))
    expect(byKey.get('DSH_SUPERAGENT_GITLAB_REPOSITORY')).toBe('')
    expect(byKey.get('DSH_SUPERAGENT_GITLAB_HOST')).toBe('gitlab.example.com')
    expect(byKey.get('DSH_SUPERAGENT_GITLAB_ACCOUNT')).toBe('bot')
    expect(byKey.get('DSH_SUPERAGENT_GITLAB_COMMIT_EMAIL')).toBe('bot@users.noreply.gitlab.example.com')
  })

  // The prompts name these variables whichever Source a deployment runs, so a GitHub deployment declares them empty.
  it('declares them empty without a GitLab account', () => {
    const vars = environmentOf({ deployment: testDeployment({ stateDir: 's' }), sources: noSources, settings })
    expect(vars.filter(item => item.key.startsWith('DSH_SUPERAGENT_GITLAB_')).map(item => item.value)).toEqual(['', '', '', ''])
  })
})
