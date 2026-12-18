# dsh-superagent

> Repository: [Yven/dsh-superflow](https://github.com/Yven/dsh-superflow) · A [DeepSeek Harness](https://www.deepseek.com/en/harness/) (DSH) bundle.

dsh-superagent turns **Feishu Project (Meegle)** work items into executable tickets for a coding agent. When an eligible work item enters the configured node, the plugin evaluates it under a policy, opens a ticket, works on it in its own DSH session and workspace, and delivers the result as a **GitLab** merge request. A web panel shows what needs a person.

## Features

- **Feishu Project source** — polls configured work items / nodes, turns matching items into triggers and tickets. Feishu Project spaces are discovered automatically; you do not need to fill in a space key manually.
- **Feishu chat source (optional)** — disabled by default; enable it when you want requests from Feishu conversations.
- **Policy-driven intake** — controls who may request work, which requests are accepted, and whether the agent only observes or actually executes.
- **Isolated execution** — each ticket gets its own DSH session and workspace; long-running commands and background subagents are supervised.
- **GitLab delivery** — the project is determined at submit time from the workspace repository's git remote, so no repository path needs to be configured. Changes are pushed to a branch and submitted as a merge request using the configured GitLab account.
- **Web panel** — a **Superagent** entry in the sidebar with overview, tickets, approvals and settings.
- **Today's unfinished subtasks card** — shown at the top of the overview. It lists subtasks assigned to the current user under any node whose schedule covers today and that are not marked complete yet: ticket title, subtask name, schedule and a jump link. The card refreshes together with the source poll.

## Requirements

- DeepSeek Harness with a matching `engines.dsh` (`^0.3.0-rc.1`, developed against DSH `0.3.0-rc.1`)
- Feishu Project access for the Meegle source
- GitLab host, account and an access token for delivery
- For building from source: Node.js `^22.19.0 || >=24.0.0` and pnpm 11

## Install

Install the published bundle into a DSH profile:

```sh
dsh plugin --profile <profile> add dsh-superagent@<version>
```

Point the profile at a state directory (see [examples/profile.cordis.patch.yml](examples/profile.cordis.patch.yml)):

```yaml
- id: dsh-superagent
  config:
    stateDir: /absolute/path/to/state
```

Then start DSH, open the **Superagent** entry in the sidebar, and configure the Feishu Project source, members, delivery account and prompts in the panel settings. Secrets such as the GitLab token are stored in the state directory, not in the profile file.

To install a local checkout instead:

```sh
pnpm install
pnpm build
dsh plugin --profile <profile> add "link:$PWD"
```

## Development

```sh
pnpm install
pnpm typecheck
pnpm test        # full suite needs a configured DSH test environment
pnpm build       # bundles src/ into lib/
pnpm pack        # produces an installable tarball
```

The bundle manifest lives in `package.json` (`dsh.bundle` + `dsh.client`), and the profile patch is [cordis.patch.yml](cordis.patch.yml). The main plugin code is under `src/`, with the web client under `src/client/`, tests under `tests/` and integration notes under `docs/`.

## Documentation

- [000 Philosophy](docs/000-philosophy.md)
- [001 Domain model](docs/001-domain.md)
- [002 Authorization](docs/002-authorization.md)
- [003 Execution](docs/003-execution.md)
- [004 Prompts](docs/004-prompts.md)
- [005 Panel](docs/005-panel.md)
- [006 Deployment](docs/006-deployment.md)
- [007 Architecture](docs/007-architecture.md)
- [008 Cookbook](docs/008-cookbook.md)

Some documents in `docs/` still describe the earlier GitHub-first prototype; for the current Feishu Project + GitLab workflow, the settings panel and this README take precedence.

## License

[MIT](LICENSE)
