// @vitest-environment jsdom
// The overview: intake summary, Tickets by stage, system problems.
import { expect, it } from 'vitest'
import { en, zh } from '../src/client/locales.ts'
import { usePanel, mount, remount, all, find, tab, click, text } from './fixtures/panel.tsx'
import { server, droppedReply, threadSummary, ticketSummary } from './fixtures/panel-server.ts'

usePanel()
it('leads the overview with the intake summary, the Tickets that need a person, then the other Tickets by stage', async () => {
  await mount()
  expect(tab(zh['tab.overview']).getAttribute('aria-selected')).toBe('true')
  expect(all('[role="tab"]').map(tab => tab.textContent)).toEqual(['概览', '来源', '触发', '评估', '执行', '设置'])
  expect(all('.dt-paper-stat').map(stat => stat.textContent)).toEqual(['待处理工单2', '处理中1', '等待新触发0', '已完成1'])
  // Failed Tickets come first among the pending ones.
  expect(all('.dt-paper-attention .dt-cards .dt-ticket-stage').map(item => item.textContent)).toEqual(['待处理失败', '待回答'])
  expect(all('.dt-paper-tickets .dt-cards .dt-ticket-stage').map(item => item.textContent)).toEqual(['执行中'])
  expect(document.querySelector('.dt-paper-ended-list')).toBeNull()
  expect(all('.dt-section-title').map(title => title.textContent)).toEqual(['系统问题2'])
  expect(all('.dt-cards .dt-att-what').map(item => item.textContent)).toEqual(['飞书 来源异常', '评估未完成：这个文案好奇怪'])
  // Actions sit below the title and Threads, apart from the stage, each with its icon.
  expect(all('.dt-ticket').every(row => row.querySelector('.dt-ticket-stage button, .dt-ticket-stage a') === null
    && [...row.querySelectorAll('.dt-ticket-actions button, .dt-ticket-actions a')].every(action => action.querySelector('svg')))).toBe(true)
  expect(text()).toContain('来源会在每次轮询时自动重试')
  expect(text()).toContain('需要确认按钮颜色')
  expect(document.querySelector('.dt-paper-meta-line')?.textContent).toContain('执行器')
  expect(document.querySelector('.dt-paper-meta-line')?.textContent).toContain('2 / 3')
  expect(all('.dt-paper-capacity .dt-paper-slot').length).toBe(3)
  expect(all('.dt-paper-capacity .dt-paper-slot[data-on]').length).toBe(2)
  expect(document.querySelector('.dt-paper-flow')?.textContent).toContain('到达 12')
  expect(all('.dt-paper-flow-link').map(link => link.textContent)).toEqual(['被过滤 2', '接单或续做 1'])
  expect(document.querySelector('.dt-paper-rate')?.textContent).toContain('8%')
  expect(all('.dt-paper-rate').length).toBe(1)
  expect(all('.dt-chip').map(chip => chip.textContent)[0]).toBe('GitHub#42CI 失败1')
  expect(document.querySelector('.dt-chip-problem')?.textContent).toBe('CI 失败1')
  expect(document.querySelector<HTMLAnchorElement>('a.dt-chip-link')?.href).toBe('https://github.com/acme/widgets/pull/42')
  await click(document.querySelector<HTMLButtonElement>('.dt-paper-tickets .dt-paper-band-head .dt-paper-link')!)
  expect(tab(zh['tab.execution']).getAttribute('aria-selected')).toBe('true')
})

it('collapses the finished Tickets by default, expands them from the toggle or their stat, and jumps from a stat to its group', async () => {
  await mount()
  const toggle = () => document.querySelector<HTMLButtonElement>('.dt-paper-toggle')!
  expect(toggle().getAttribute('aria-expanded')).toBe('false')
  expect(all('.dt-paper-ended-list .dt-ticket-stage')).toEqual([])
  const scrolled: string[] = []
  const original = Element.prototype.scrollIntoView
  Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this.id) }
  try {
    await click(toggle())
    expect(toggle().getAttribute('aria-expanded')).toBe('true')
    expect(all('.dt-paper-ended-list .dt-ticket-stage').map(item => item.textContent)).toEqual(['人工停止'])
    await click(toggle())
    expect(toggle().getAttribute('aria-expanded')).toBe('false')
    expect(document.querySelector('.dt-paper-ended-list')).toBeNull()
    await click(all('.dt-paper-stat')[1]!)
    await click(all('.dt-paper-stat')[3]!)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(scrolled).toEqual(['dt-group-working', 'dt-group-ended'])
    expect(toggle().getAttribute('aria-expanded')).toBe('true')
  } finally {
    Element.prototype.scrollIntoView = original
  }
})

it('shows the Waiting for a Trigger group only while some Ticket waits for one', async () => {
  await mount()
  expect(document.querySelector('#dt-group-idle')).toBeNull()
  server.tickets.open.push(ticketSummary({ id: 't9', title: '等新消息', actions: { retry: false, stop: false } }, { stage: 'idle' }))
  await remount()
  expect(all('.dt-paper-stat').map(stat => stat.textContent)).toEqual(['待处理工单2', '处理中1', '等待新触发1', '已完成1'])
  expect(all('#dt-group-idle .dt-ticket-stage').map(item => item.textContent)).toEqual(['等待新触发'])
})

it('re-evaluates or dismisses an unjudged Eval from the problem list', async () => {
  await mount()
  await click(zh.requeue)
  expect(server.requests.some(request => request.path === 'triggers/e3/requeue' && request.method === 'POST')).toBe(true)
  await click(zh.dismiss)
  expect(server.requests.some(request => request.path === 'decisions/u1/dismiss' && request.method === 'POST')).toBe(true)
  expect(server.requests.filter(request => request.path === 'overview').length).toBeGreaterThan(2)
})

it('opens the Thread of an unjudged Eval at its Trigger from the problem list', async () => {
  await mount()
  await click('评估未完成：这个文案好奇怪')
  expect(server.requests.some(request => request.path.startsWith('threads/feishu:oc_1:om_root'))).toBe(true)
  expect(document.querySelector('.dt-highlight')?.textContent).toContain('message e3')
})

it('follows the last day\'s counts to the status of each stage', async () => {
  await mount()
  // Arrived Triggers include filtered ones, which have no Thread, so no list has that count to link to.
  expect(all('.dt-paper-flow-link').map(link => link.textContent)).toEqual(['被过滤 2', '接单或续做 1'])
  await click(all('.dt-paper-flow-link')[0]!)
  expect(tab(zh['tab.source']).getAttribute('aria-selected')).toBe('true')
  await click(zh.sourceFilteredTitle)
  expect(text()).toContain('looks wrong')
  expect(text()).toContain(zh['reason.source_disabled'])
})

it('offers each Ticket that needs a person its actions on the overview: answer in its Channel, retry or open a failed worker, and stop',
  async () => {
  await mount()
  expect(all('.dt-paper-attention .dt-ticket-actions a').map(link => [link.textContent, link.getAttribute('href')])).toEqual([['去飞书回答',
    'https://applink.feishu.cn/client/chat/open?openChatId=oc_1']])
  expect(all('.dt-ticket-note').map(note => note.textContent)).toContain('LlmError: no adapter registered for provider "provider-a"')
  await click(find(zh.retry, '.dt-paper-attention .dt-ticket-actions button'))
  await click(zh.confirm)
  expect(server.requests.some(request => request.path === 'tickets/t4/retry' && request.method === 'POST')).toBe(true)
  await click(all('.dt-paper-attention .dt-ticket-actions button').find(button => button.textContent === '打开 Session')!)
  expect(server.opened).toEqual(['worker-t4'])
  // The failed Ticket (t4) sorts first, ahead of the one awaiting an answer.
  await click(all('.dt-paper-attention .dt-ticket-actions button').filter(button => button.textContent === '停止').at(0)!)
  await click(zh.confirm)
  expect(server.requests.some(request => request.path === 'tickets/t4/stop' && request.method === 'POST')).toBe(true)
  expect(text()).not.toContain('截图工具')
})

it('shows paused processing as a system problem with its resume action, and says so on the Policy records', async () => {
  server.settings = { ...server.settings, paused: true }
  await mount()
  expect(text()).toContain(zh.problemPaused)
  await click(zh['tab.eval'])
  expect(text()).toContain(zh.evalRecordsPaused)
  await click(zh.resumeWhere)
  expect(tab(zh['tab.execution']).getAttribute('aria-selected')).toBe('true')
  await click(zh['tab.overview'])
  await click(find(zh.resumeProcessing, '.dt-att button'))
  await click(zh.confirm)
  expect(server.requests.find(request => request.path === 'executor/pause')).toMatchObject({ method: 'POST', body: { paused: false } })
})

it('offers the step that fixes a settings problem as a button on the overview', async () => {
  server.settings = { ...server.settings, policy: { ...server.settings.policy, sources: { feishu: { allowed: [], admission: {} },
    github: { allowed: [], admission: {} } } } }
  await mount()
  expect(text()).toContain(zh.problemNoAllowed)
  await click(zh.actionAddAllowed)
  expect(tab(zh['tab.settings']).getAttribute('aria-selected')).toBe('true')
  expect(document.querySelector('.dt-settings-link[aria-current="page"]')?.textContent).toBe(zh['term.eval'])
})

it('counts the messages not sent in the last day, linking to the Source status, and shows nothing when there are none', async () => {
  await mount()
  expect(document.querySelector('.dt-paper-dropped')).toBeNull()
  server.dropped = [droppedReply('m2', 1, 'feishu', 'channelGone'), droppedReply('m1', 2, 'github', 'channelIgnored'), droppedReply('m0',
    30, 'feishu', 'channelGone')]
  await remount()
  const dropped = document.querySelector<HTMLButtonElement>('.dt-paper-dropped')!
  expect(dropped.textContent).toBe(`${zh.flowDroppedLabel} 2`)
  await click(dropped)
  expect(tab(zh['tab.source'])?.getAttribute('aria-selected')).toBe('true')
})

it('names a failing part of dsh-superagent itself by its label', async () => {
  server.health = { launch: { state: 'error', detail: 'spawn failed' }, relay: { state: 'ready', detail: 'Nothing waiting' } }
  await mount()
  expect(all('.dt-cards .dt-att-what').map(item => item.textContent)).toContain(zh.problemRuntime.replace('{name}', zh['health.launch']))
  expect(text()).toContain('spawn failed')
})

it('words a refused retry in the interface language by its code', async () => {
  await mount()
  // Simulate another user retrying the ticket after the overview loaded.
  server.person = server.person.map(ticket => ticket.id === 't4' ? { ...ticket, actions: { ...ticket.actions, retry: false } } : ticket)
  await click(find(zh.retry, '.dt-paper-attention .dt-ticket-actions button'))
  await click(zh.confirm)
  expect(document.querySelector('.dt-toast')?.textContent).toBe(zh['userError.notRetryable'])
  expect(text()).not.toContain('Only an open ticket can be retried, and only when its worker last reported failed or blocked and no person has sent a message since, or when delivering an Input to its worker failed')
})

it('shows the overview in English', async () => {
  await mount(en)
  expect(all('.dt-paper-stat').map(stat => stat.textContent)).toEqual([`${en.pendingTickets}2`, `${en.overviewWorking}1`,
    `${en.idleLabel}0`, `${en.overviewEnded}1`])
  expect(all('.dt-paper-attention .dt-cards .dt-ticket-stage').map(item => item.textContent)).toEqual([en['stage.failed'], en['stage.answer']])
  expect(all('.dt-section-title').map(title => title.textContent)).toEqual([`${en.problems}2`])
  expect(document.querySelector('.dt-paper-flow')?.textContent).toContain(`${en.flowReceivedLabel} 12`)
  expect(all('.dt-paper-flow-link').map(link => link.textContent)).toEqual([`${en.flowFilteredLabel} 2`, `${en.flowAcceptedLabel} 1`])
  expect(document.querySelector('.dt-paper-meta-line')?.textContent).toContain(en.executingLabel)
  expect(document.querySelector('#dt-paper-person-title')?.textContent).toBe(en.overviewNeedsYou)
  expect(document.querySelector('.dt-paper-today .dt-paper-h')?.textContent).toBe(en.todayTitle)
  expect(document.querySelector('.dt-paper-today')?.textContent).toContain(en.todayNone)
})

it('lists the unavailable Evals one by one, without the health entry that counts them as a failure of dsh-superagent', async () => {
  server.health.evals = { state: 'error', detail: '1 Eval(s) unavailable in the last hour without a later judgement' }
  await mount()
  expect(all('.dt-cards .dt-att-what').map(item => item.textContent)).toEqual(['飞书 来源异常', '评估未完成：这个文案好奇怪'])
  expect(text()).not.toContain(zh['health.evals'])
})

it('shows the unfinished subtasks scheduled today with their schedule and a jump to their work item', async () => {
  server.today = [{ id: '1:2', title: '工单 A', subtask: '子任务 A', schedule: '2026-12-15 ~ 2026-12-17', url: 'https://project.example/story/detail/1' }]
  await mount(en)
  const box = document.querySelector('.dt-paper-today')
  expect(box?.querySelector('.dt-paper-h')?.textContent).toBe(en.todayTitle)
  expect(box?.querySelectorAll('tbody tr').length).toBe(1)
  expect([...(box?.querySelectorAll('thead th') ?? [])].map(cell => cell.textContent)).toEqual([en.todayTicket, en.todaySubtask, en.todaySchedule, en.todayJump])
  expect(box?.querySelector('tbody')?.textContent).toContain('工单 A')
  expect(box?.querySelector('tbody')?.textContent).toContain('子任务 A')
  expect(box?.querySelector('tbody')?.textContent).toContain('2026-12-15 ~ 2026-12-17')
  expect(box?.querySelector('tbody a')?.getAttribute('href')).toBe('https://project.example/story/detail/1')
})

it('says when no Source is on, an Eval is past its deadline or a message keeps failing, each with the way to it', async () => {
  for (const kind of ['feishu', 'github']) server.settings.sources[kind] = { ...server.settings.sources[kind]!, enabled: false }
  server.threads = [threadSummary({ key: 'github:9', title: '#9 迟迟未决', stage: 'evaluating',
    evaluating: { id: 'v9', triggers: 1, strength: 'inferred', startedAt: '2026-08-31T23:58:00Z', deadline: '2026-09-01T00:00:00Z' } })]
  server.failing = [{ id: 'm1', channel: { source: 'github', thread: 'github:42', address: { number: '42' } },
    text: '已修复', attempts: 4,
    error: 'HTTP 502 from GitHub' }]
  await mount()
  const titles = () => all('.dt-cards .dt-att-what').map(item => item.textContent)
  // The Feishu Source is off, so its error is no problem any more.
  expect(titles()).toEqual([zh.problemNoSource, '评估超时未决定：#9 迟迟未决', '评估未完成：这个文案好奇怪', 'GitHub 回复发送失败（已重试 4 次）'])
  expect(text()).toContain('HTTP 502 from GitHub')
  await click(zh.actionOpenSources)
  expect(document.querySelector('.dt-settings-link[aria-current="page"]')?.textContent).toBe(zh['settingsGroup.source'])
  await click(tab(zh['tab.overview']))
  await click('评估超时未决定：#9 迟迟未决')
  expect(server.requests.some(request => request.path.startsWith('threads/github:9'))).toBe(true)
})
