import { downloadCalendar } from './calendar';
import { arenaActions, type DashboardState, useClock } from './state';
import { battleDate, formatNumber, Icon, problemCount, Skeleton } from './ui';

function Countdown({ target, label }: { target: number; label: string }) {
  const { now } = useClock();
  const seconds = Math.max(0, Math.ceil((target - now) / 1000));
  const days = Math.floor(seconds / 86400);
  const parts = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60];
  return <div id="battle-countdown" className="battle-clock" role="timer" aria-label={label}>
    <Icon name="timer" />{label}
    <strong>{days > 0 && `${days}d `}{parts.map(n => String(n).padStart(2, '0')).join(':')}</strong>
  </div>;
}

function BattlePicker({ events, event, active, selecting }: Pick<DashboardState, 'events' | 'event' | 'active' | 'selecting'>) {
  if (active || !event || events.length < 2) return null;
  const index = events.findIndex(item => item.id === event.id);
  const step = (direction: number) => arenaActions.selectEvent(events[(index + direction + events.length) % events.length].id);
  return <div className="battle-picker" role="group" aria-label="Featured battles">
    <label className="battle-index">
      <span aria-hidden="true"><b>{String(index + 1).padStart(2, '0')}</b> / {String(events.length).padStart(2, '0')}</span>
      <Icon name="chevron-down" />
      <select aria-label="Choose an event" id="event-picker" value={event.id} disabled={selecting} onChange={e => arenaActions.selectEvent(e.target.value)}>
        {events.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select>
    </label>
    <button type="button" aria-label="Previous battle" disabled={selecting} onClick={() => step(-1)}><Icon name="chevron-left" /></button>
    <button type="button" aria-label="Next battle" disabled={selecting} onClick={() => step(1)}><Icon name="chevron-right" /></button>
  </div>;
}

function BattleDetails({ state }: { state: DashboardState }) {
  const { active, hasResult, phase, event, selecting, signedIn, featuredRanks } = state;
  if (!event) return null;
  const target = phase === 'Upcoming' ? event.startsAt : phase === 'Live' ? event.endsAt : null;
  const canJoin = phase === 'Open' || phase === 'Live';
  const buttonLabel = active ? 'Resume Battle' : hasResult ? 'View My Results' : signedIn ? 'Join Battle' : 'Sign In to Compete';
  const participants = featuredRanks.rows.length;
  const start = !canJoin && event.startsAt != null ? new Date(event.startsAt) : null;
  const [, title, number] = /^(.*?)(\s*#\d+)$/.exec(event.title) ?? ['', event.title, ''];

  return <>
    <div className="battle-labels">
      <span className="phase" id="contest-phase" data-phase={phase.toLowerCase()}>
        <span className="status-dot" />{phase === 'Live' ? 'Live now' : phase === 'Open' ? 'Open for entries' : phase}
      </span>
      {target != null && <Countdown target={target} label={phase === 'Upcoming' ? 'Starts in' : 'Ends in'} />}
      {hasResult && <span className="submitted"><Icon name="check" />Submitted</span>}
    </div>
    <h1 id="featured-heading" aria-live="polite">
      <span id="contest-title">{title}<em>{number}</em></span>
    </h1>
    <div className="contest-details">
      <span id="contest-size"><Icon name="layers" />{problemCount(event.problemCount)}</span>
      <span id="contest-duration"><Icon name="clock" />{event.durationMinutes} min</span>
      {start ? <span id="contest-window"><Icon name="calendar" />
        <time dateTime={start.toISOString()} title={event.endsAt ? battleDate.formatRange(start, event.endsAt) : undefined}>
          {battleDate.format(start)}
        </time>
      </span>
        : featuredRanks.status === 'ready' && <span><Icon name="users" />
          {formatNumber.format(participants)} {participants === 1 ? 'participant' : 'participants'}
        </span>}
    </div>
    <div className="battle-actions">
      {active || hasResult || canJoin
        ? <button id="contest-entry" className="button primary" data-action="contest" type="button" disabled={selecting}>
          {buttonLabel}<Icon name="arrow-right" />
        </button>
        : phase === 'Upcoming'
          ? <button className="button primary" type="button" onClick={() => downloadCalendar(event)}>
            <Icon name="calendar-add" />Add to calendar
          </button>
          : <a className="button primary" href="#problems">Practice<Icon name="arrow-right" /></a>}
      <a id="contest-rankings" className="button secondary" href="#event-leaderboard" data-event-standings>
        <Icon name="trophy" />View rankings
      </a>
    </div>
  </>;
}

function Intro({ status }: Pick<DashboardState, 'status'>) {
  const offline = status === 'error';
  return <>
    <div className="battle-labels"><span className="arena-label"><Icon name="code" /> NSEC Battleground</span></div>
    <h1 id="featured-heading">{offline ? 'Arena unavailable' : 'Programming contests'}</h1>
    {status === 'loading' ? <div className="skeleton-row"><Skeleton /></div> : <>
      <p>{offline ? 'We couldn’t reach the arena. Check your connection and try again.'
        : 'No battles are open right now. Sharpen your skills with a practice problem.'}</p>
      <div className="battle-actions">
        {offline ? <button type="button" className="button primary" onClick={() => location.reload()}><Icon name="rotate" />Retry connection</button>
          : <a href="#problems" className="button primary"><Icon name="code" />Start practicing</a>}
      </div>
    </>}
  </>;
}

export function FeaturedBattle({ state }: { state: DashboardState }) {
  return <section data-phase={state.phase} id="featured-battle" className="battle-card" aria-labelledby="featured-heading" tabIndex={-1}>
    <div className="battle-main" aria-busy={state.status === 'loading'}>
      {state.event ? <BattleDetails state={state} /> : <Intro status={state.status} />}
    </div>
    <BattlePicker events={state.events} event={state.event} active={state.active} selecting={state.selecting} />
  </section>;
}
