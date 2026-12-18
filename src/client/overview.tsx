/** Overview page: intake summary, tickets by stage, active system problems, and 24-hour flow counts. */
import { useState, type ReactNode } from 'react'
import { usePoll, type Problem, type TicketRow } from './api.ts'
import { Button, Icon } from './controls.tsx'
import { useAction, usePanel, usePanelData } from './provider.tsx'
import { setupPage, settingsRoute, type Route } from './route.ts'
import { TicketLine } from './rows.tsx'
import { healthText, localized, reasonLabel, valueLabel, readableMarkers } from './text.ts'
import { CheckSetupButton, ConfirmButton, ExternalLink, Hint, LoadState, Section, SetupMessage } from './widgets.tsx'

function ProblemLine({ problem, onChanged }: { problem: Problem; onChanged: () => Promise<void> }) {
  const { t, call, navigate } = usePanel()
  const post = useAction((request: () => Promise<unknown>) => request(), { reload: onChanged })
  const row = (title: string, detail: ReactNode, route: Route | undefined, hint?: string, actions?: ReactNode) => <li
    className="dt-row dt-link dt-att dt-att-error">
    <div className="dt-row-main">
      <div className="dt-att-what">{route ? <button type="button" className="dt-open dt-open-wrap"
        onClick={() => navigate(route)}>{title}</button> : title}</div>
      {detail}{hint && <Hint>{hint}</Hint>}{actions && <div className="dt-row-meta dt-row-buttons">{actions}</div>}
    </div>
  </li>
  const go = (label: string, route: Route) => <Button variant="outline" size="sm" icon={<Icon name="settings"
    size={14} />} onClick={() => navigate(route)}>{label}</Button>
  const raw = (text: string | undefined) => text && <p className="dt-error dt-clamp dt-mono">{text}</p>
  const worded = (text: string) => <p className="dt-error">{text}</p>
  switch (problem.kind) {
    // A failed Feishu bot check pauses only the Feishu Source; other setup problems halt the entire service.
    case 'setup': return row(t(problem.place === 'feishu' ? 'problemSetupFeishu' : 'problemSetup'), <p className="dt-error"><SetupMessage
      problem={problem} /></p>,
      setupPage(problem.place), t(`problemSetupFix.${problem.place}`), <CheckSetupButton />)
    case 'no-source': return row(t('problemNoSource'), undefined, settingsRoute('source'), undefined, go(t('actionOpenSources'),
      settingsRoute('source')))
    case 'no-allowed': return row(t('problemNoAllowed'), undefined, settingsRoute('eval'), undefined, go(t('actionAddAllowed'),
      settingsRoute('eval')))
    case 'executor-paused': return row(t('problemPaused'), undefined, { page: 'execution' }, undefined,
      <ConfirmButton variant="outline" icon="play" label={t('resumeProcessing')} title={t('resumeProcessing')}
        message={t('resumeProcessingConfirm')}
        onConfirm={async () => { await call('POST executor/pause', { body: { paused: false } }); await onChanged() }} />)
    case 'runtime-error': return row(t('problemRuntime', { name: valueLabel(t, 'health', problem.name) }), raw(problem.detail), undefined)
    case 'source-error': {
      const health = problem.source.health
      return row(t('sourceError', { source: localized(t, problem.source.title) }), health.code ? worded(healthText(t, health))
        : raw(health.detail), { page: 'source' }, t('sourceErrorHint'))
    }
    case 'eval-overdue': return row(t('problemEvalOverdue', { thread: readableMarkers(t, problem.thread.title) }), undefined, { page: 'trigger',
      id: problem.thread.key })
    case 'eval-unavailable': return row(t('problemEvalUnavailable', { thread: readableMarkers(t, problem.thread.title) }), raw(reasonLabel(t,
      problem.reason)),
      { page: 'trigger', id: problem.thread.key, query: { trigger: problem.triggerId } }, undefined, <>
        <Button variant="outline" size="sm" icon={<Icon name="refresh" size={14} />} disabled={post.busy}
          onClick={() => { void post.run(() => call('POST triggers/:id/requeue', { id: problem.triggerId })) }}>{t('requeue')}</Button>
        <Button variant="outline" size="sm" icon={<Icon name="dismiss" size={14} />} disabled={post.busy}
          onClick={() => { void post.run(() => call('POST decisions/:id/dismiss', { id: problem.decisionId })) }}>{t('dismiss')}</Button>
      </>)
    case 'outgoing': return row(t('problemReply', { source: valueLabel(t, 'source', problem.outgoing.channel.source),
      attempts: problem.outgoing.attempts }),
      raw(problem.outgoing.error), undefined)
  }
}

export function OverviewPage() {
  const { t, call, navigate } = usePanel()
  const { setup } = usePanelData()
  const { data, error, reload } = usePoll(() => call('GET overview'), [])
  const [endedOpen, setEndedOpen] = useState(false)
  if (!data) return <LoadState error={error} loading />
  const { flow, executor, counts } = data
  const failed = (ticket: TicketRow) => ticket.stage === 'person' && ticket.action === 'failed' ? 1 : 0
  const person = [...data.person].sort((a, b) => failed(b) - failed(a))
  const total = counts.person + counts.working + counts.idle + counts.ended
  const rate = flow.received > 0 ? Math.round((flow.accepted / flow.received) * 100) : null
  const go = (group: 'person' | 'working' | 'idle' | 'ended') => {
    if (group === 'ended') setEndedOpen(true)
    // Let the expanded group render before scrolling to it.
    window.setTimeout(() => document.getElementById(`dt-group-${group}`)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }), 0)
  }
  const stat = (tone: string, label: string, value: number, group: 'person' | 'working' | 'idle' | 'ended') => <button
    type="button" className="dt-paper-stat" data-tone={tone} onClick={() => go(group)}>
    <span className="dt-paper-stat-label">{label}</span>
    <span className="dt-paper-stat-num">{value}</span>
  </button>
  const allTickets = <button type="button" className="dt-textlink dt-paper-link"
    onClick={() => navigate({ page: 'execution' })}>{t('overviewAllTickets')}</button>
  const groupHead = (tone: string, title: string, count: number, hint?: string) => <>
    <span className="dt-paper-dot" data-tone={tone} aria-hidden="true" />
    <span className="dt-paper-group-title">{title}</span>
    <span className="dt-paper-count">{count}</span>
    {hint && <span className="dt-paper-hint">{hint}</span>}
  </>
  return <>
    <section className="dt-paper-today" aria-labelledby="dt-paper-today-title">
      <header className="dt-paper-band-head">
        <div className="dt-paper-band-title">
          <h2 id="dt-paper-today-title" className="dt-paper-h">{t('todayTitle')}</h2>
          <span className="dt-paper-count">{data.today.length}</span>
          <span className="dt-paper-hint">{t('todayHint')}</span>
        </div>
      </header>
      {data.today.length ? <table className="dt-table dt-today">
        <thead><tr>
          <th>{t('todayTicket')}</th><th>{t('todaySubtask')}</th><th>{t('todaySchedule')}</th><th>{t('todayJump')}</th>
        </tr></thead>
        <tbody>{data.today.map(row => <tr key={row.id}>
          <td>{row.title}</td>
          <td>{row.subtask}</td>
          <td>{row.schedule}</td>
          <td><ExternalLink href={row.url}>{t('todayJump')}</ExternalLink></td>
        </tr>)}</tbody>
      </table> : <Hint>{t('todayNone')}</Hint>}
    </section>
    <section className="dt-paper-summary" aria-label={t('overviewSummary')}>
      <div className="dt-paper-stats">
        {stat('amber', t('pendingTickets'), counts.person, 'person')}
        {stat('blue', t('overviewWorking'), counts.working, 'working')}
        {stat('gray', t('idleLabel'), counts.idle, 'idle')}
        {stat('green', t('overviewEnded'), counts.ended, 'ended')}
      </div>
      <div className="dt-paper-summary-meta">
        {setup?.problem ? <p className="dt-paper-meta-line">{t('executorWaitingSetup')}</p> : <>
          <p className="dt-paper-meta-line">
            <span className="dt-paper-meta-key">{t('term.executor')}</span>
            <b>{executor.running} / {executor.maxWorkers}</b> {t('executingLabel')}
          </p>
          <div className="dt-paper-capacity" role="img"
            aria-label={`${t('overviewCapacity')} ${executor.running} / ${executor.maxWorkers}`}>
            {Array.from({ length: Math.max(1, executor.maxWorkers) }, (_, index) => <span key={index}
              className="dt-paper-slot" data-on={index < executor.running ? 'true' : undefined} />)}
          </div>
          <p className="dt-paper-meta-sub">{t('queuedLabel')} {executor.queued} · {t('idleLabel')} {counts.idle}</p>
        </>}
        <p className="dt-paper-flow">
          <span className="dt-paper-meta-key">{t('lastDay')}</span>
          {t('flowReceivedLabel')} <b>{flow.received}</b> → {flow.filtered ? <button type="button" className="dt-textlink dt-paper-flow-link"
            onClick={() => navigate({ page: 'source' })}>{t('flowFilteredLabel')} {flow.filtered}</button> : <>{t('flowFilteredLabel')} <b>{flow.filtered}</b></>}
          {' → '}{t('flowJudgedLabel')} <b>{flow.judged}</b> → {flow.accepted ? <button type="button" className="dt-textlink dt-paper-flow-link"
            onClick={() => navigate({ page: 'eval', query: { window: '24h' } })}>{t('flowAcceptedLabel')} {flow.accepted}</button> : <>{t('flowAcceptedLabel')} <b>{flow.accepted}</b></>}
          {flow.dropped > 0 && <button type="button" className="dt-textlink dt-paper-flow-link dt-paper-dropped"
            onClick={() => navigate({ page: 'source' })}>{t('flowDroppedLabel')} {flow.dropped}</button>}
          <span className="dt-paper-rate"><b>{rate === null ? '—' : `${rate}%`}</b> {t('overviewAcceptRate')}</span>
        </p>
      </div>
    </section>
    <section className="dt-paper-attention" id="dt-group-person" aria-labelledby="dt-paper-person-title">
      <header className="dt-paper-band-head">
        <div className="dt-paper-band-title">
          <span className="dt-paper-band-mark" aria-hidden="true">!</span>
          <h2 id="dt-paper-person-title" className="dt-paper-h">{t('overviewNeedsYou')}</h2>
          <span className="dt-paper-count">{counts.person}</span>
        </div>
        {allTickets}
      </header>
      {person.length ? <ul className="dt-list dt-cards">{person.map(ticket => <TicketLine key={ticket.id} ticket={ticket} question
        onChanged={reload} />)}</ul>
        : <Hint>{t('needsYouNone')}</Hint>}
    </section>
    <section className="dt-paper-tickets" aria-labelledby="dt-paper-tickets-title">
      <header className="dt-paper-band-head">
        <div className="dt-paper-band-title">
          <h2 id="dt-paper-tickets-title" className="dt-paper-h">{t('overviewTickets')}</h2>
          <span className="dt-paper-count">{t('overviewTicketTotal', { count: total })}</span>
        </div>
        {allTickets}
      </header>
      <div className="dt-paper-group" id="dt-group-working">
        <header className="dt-paper-group-head">
          {groupHead('blue', t('overviewWorking'), counts.working, t('overviewWorkingHint'))}
        </header>
        {data.working.length ? <ul className="dt-list dt-cards">{data.working.map(ticket => <TicketLine key={ticket.id} ticket={ticket} />)}</ul>
          : <Hint>{t('none')}</Hint>}
      </div>
      {data.idle.length > 0 && <div className="dt-paper-group" id="dt-group-idle">
        <header className="dt-paper-group-head">{groupHead('gray', t('idleLabel'), counts.idle)}</header>
        <ul className="dt-list dt-cards">{data.idle.map(ticket => <TicketLine key={ticket.id} ticket={ticket} />)}</ul>
      </div>}
      <div className="dt-paper-group" id="dt-group-ended">
        <button type="button" className="dt-paper-group-head dt-paper-toggle" aria-expanded={endedOpen}
          aria-controls="dt-paper-ended-list" onClick={() => setEndedOpen(open => !open)}>
          {groupHead('green', t('overviewEnded'), counts.ended, endedOpen ? undefined : t('overviewEndedHint'))}
          <span className="dt-paper-chevron" aria-hidden="true">{endedOpen ? '−' : '+'}</span>
        </button>
        {endedOpen && <div className="dt-paper-ended-list" id="dt-paper-ended-list">
          {data.ended.length ? <ul className="dt-list dt-cards">{data.ended.map(ticket => <TicketLine key={ticket.id} ticket={ticket} />)}</ul>
            : <Hint>{t('none')}</Hint>}
          {counts.ended > data.ended.length && <button type="button" className="dt-textlink dt-paper-link dt-paper-more"
            onClick={() => navigate({ page: 'execution', query: { filter: 'ended' } })}>{t('overviewEndedAll', { count: counts.ended })}</button>}
        </div>}
      </div>
    </section>
    {error && <LoadState error={error} loading={false} />}
    {data.problems.length > 0 && <Section title={t('problems')} count={data.problems.length}>
      <ul className="dt-list dt-cards">{data.problems.map((problem, index) => <ProblemLine key={index} problem={problem}
        onChanged={reload} />)}</ul>
    </Section>}
  </>
}
