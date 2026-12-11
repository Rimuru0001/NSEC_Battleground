import { useMemo, useState } from 'react';
import { arenaActions, type DashboardState, type Difficulty } from './state';
import { CompetitorStat, Leaderboard } from './Leaderboard';
import { battleDate, CardHeading, DifficultyBadge, formatNumber, Icon, problemCount, Skeleton, SkeletonList, Stat } from './ui';
import { warpath } from './warpath';

function Countdown({ target, now }: { target: number; now: number }) {
  const seconds = Math.max(0, Math.ceil((target - now) / 1000));
  const clock = [
    { value: Math.floor(seconds / 3600), label: 'Hours' },
    { value: Math.floor(seconds / 60) % 60, label: 'Minutes' },
    { value: seconds % 60, label: 'Seconds' }
  ];
  return <div id="battle-countdown" className="battle-clock" role="timer" aria-labelledby="hero-battle-status hero-battle-name">
    {clock.map(({ value, label }, index) => <div className="battle-clock-unit" key={label}>
      {index > 0 && <span className="clock-separator" aria-hidden="true">:</span>}
      <div><strong data-clock={label.toLowerCase()}>{String(value).padStart(2, '0')}</strong> <small>{label}</small></div>
    </div>)}
  </div>;
}

export function Hero({ state }: { state: DashboardState }) {
  const { status, event, phase, now } = state;
  const target = phase === 'Upcoming' ? event?.startsAt : phase === 'Live' ? event?.endsAt : null;
  const label = phase === 'Upcoming' ? 'Battle starts in' : phase === 'Live' ? 'Battle ends in' : 'Open for entries';
  return <div id="arena" className="shell arena-intro">
    <div className="intro-copy">
      <div className="season-line"><span className="season-label">Season 04 • Techfest Qualifiers</span><span>Netaji Subhash Engineering College</span></div>
      <h1>Code. Clash. <strong>Conquer.</strong></h1>
      <p>The official competitive programming arena of NSEC CSE. Battle live, grind practice sets, and carry your division to the finals.</p>
    </div>
    <div className="intro-aside">
      {status === 'loading' ? <div className="hero-battle hero-battle-loading" aria-hidden="true"><Skeleton /></div>
        : event && phase !== 'Ended' && <div id="hero-battle" className="hero-battle">
        <div className="hero-battle-copy"><p id="hero-battle-status">{label}</p><p id="hero-battle-name">{event.title}</p></div>
        {target != null && <Countdown target={target} now={now} />}
      </div>}
      <dl className="arena-stats">
        <CompetitorStat ranks={state.ranks} />
        <Stat id="arena-events" label="Published battles" status={status} value={state.events.length} />
        <Stat id="arena-practice" label="Practice problems" status={status} value={state.problems.length} />
      </dl>
    </div>
  </div>;
}

function LiveWire({ state }: { state: DashboardState }) {
  const { event, phase, upcoming, problems, wireUpdate, status } = state;
  const items = [
    wireUpdate,
    phase === 'Live' ? `${event?.title} is live` : phase === 'Open' ? `${event?.title} is open for entries` : null,
    upcoming.length ? `Next battle: ${upcoming[0].title}` : null,
    problems.length ? `${problemCount(problems.length)} in Practice Grounds` : null
  ];
  const message = status === 'loading' ? 'Loading arena updates…' : status === 'error'
    ? 'Could not load arena updates.' : items.filter(Boolean).join(' • ') || 'No arena updates yet.';
  return <div className="live-wire"><strong id="live-wire-heading">Live Wire</strong>
    <div id="arena-wire" role="region" aria-labelledby="live-wire-heading" tabIndex={0}>{message}</div>
  </div>;
}

function DivisionStandings() {
  return <section className="division-panel" id="divisions" aria-labelledby="division-heading" tabIndex={-1}>
    <h3 id="division-heading">Division Standings</h3>
    <ul>
      <li><span aria-hidden="true">A</span>CSE-A Glitch</li>
      <li><span aria-hidden="true">B</span>CSE-B Kernel</li>
      <li><span aria-hidden="true">C</span>CSE-C Stack</li>
    </ul>
    <div className="division-note"><Icon name="trophy" /><p>Division scores haven’t been posted yet.</p></div>
  </section>;
}

export function FeaturedBattle({ state }: { state: DashboardState }) {
  const { active, hasResult, phase, status, event, events, selecting, signedIn } = state;
  const title = event?.title ?? (status === 'loading' ? 'Contests'
    : status === 'error' ? 'Could not load battles' : 'No published battles yet');
  const canJoin = phase === 'Open' || phase === 'Live';
  const buttonLabel = active ? 'Resume Battle' : hasResult ? 'View My Results' : signedIn ? 'Join Battle' : 'Sign In to Compete';
  const notes = {
    '': status === 'loading' ? 'Loading published contests…' : status === 'error' ? 'Reload the page to try again.'
      : 'Check Practice Grounds while you wait for the next battle.',
    Upcoming: 'You can join once the battle opens.',
    Open: 'Entries are open with no scheduled close.',
    Live: 'Entries are open until the battle ends.',
    Ended: 'This battle has ended.'
  };

  return <section id="featured-battle" className="battle-card" aria-labelledby="featured-heading" tabIndex={-1}>
    <div className="battle-main" aria-busy={status === 'loading'}>
      <div className="battle-labels">
        {phase && <span className="kicker" id="contest-phase" data-phase={phase.toLowerCase()}>{phase}</span>}
        <span className="outline-label">Featured Battle</span>
        {!active && events.length > 1 && <><label className="sr-only" htmlFor="event-picker">Choose an event</label>
          <select id="event-picker" className="catalog-select" value={event?.id ?? ''} onChange={e => arenaActions.selectEvent(e.target.value)}>
            {events.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select></>}
      </div>
      <h2 id="featured-heading"><span id="contest-title">{title}</span></h2>
      {event && <div className="contest-details">
        <span id="contest-size">{problemCount(event.problemCount)}</span>
        <span id="contest-duration">{event.durationMinutes} {event.durationMinutes === 1 ? 'minute' : 'minutes'}</span>
        {event.startsAt != null && event.endsAt != null && <span id="contest-window">{battleDate.formatRange(event.startsAt, event.endsAt)}</span>}
      </div>}
      <div className="battle-meta"><p id="battle-note">{hasResult ? 'Your attempt has been submitted.' : notes[phase]}</p></div>
      {(active || hasResult || canJoin || event) && <div className="battle-actions">
        {(active || hasResult || canJoin) && <button id="contest-entry" className={`button ${hasResult ? 'secondary' : 'primary'}`}
          data-action="contest" type="button" disabled={selecting}><Icon name="swords" />{buttonLabel}</button>}
        {event && <a id="contest-rankings" className="button secondary" href="#leaderboard"><Icon name="trophy" />View Rankings</a>}
      </div>}
    </div>
    <DivisionStandings />
  </section>;
}

function UpcomingBattles({ state }: { state: DashboardState }) {
  return <section aria-labelledby="upcoming-heading">
    <CardHeading id="upcoming-heading" title="Upcoming Battles">
      <button className="dashboard-link" type="button" data-action="calendar">View calendar <Icon name="calendar" /></button>
    </CardHeading>
    <div id="upcoming-battles" className="upcoming-battles" aria-busy={state.status === 'loading'}>
      {state.status === 'loading' ? <div className="upcoming-battle skeleton-row" aria-hidden="true"><Skeleton /></div>
        : state.upcoming.length ? state.upcoming.slice(0, 3).map(event => <article key={event.id} className="upcoming-battle">
          <span className="upcoming-tag">Scheduled</span>
          <div><h3>{event.title}</h3><p>{battleDate.format(event.startsAt ?? undefined)} • {event.durationMinutes} min</p></div>
          <span className="upcoming-size">{problemCount(event.problemCount)}</span>
          <button className="button secondary" type="button" data-action="select-battle" data-event={event.id} disabled={state.active}>View Battle</button>
        </article>) : <p className="dashboard-empty">{state.status === 'error' ? 'Could not load the battle schedule.' : 'No upcoming battles are scheduled.'}</p>}
    </div>
  </section>;
}

const filters = ['All', 'Easy', 'Medium', 'Hard'] as const;

export function PracticeGrounds({ state }: { state: DashboardState }) {
  const [filter, setFilter] = useState<Difficulty | 'All'>('All');
  const visible = state.problems.filter(problem => filter === 'All' || problem.difficulty === filter).slice(0, 4);
  const empty = state.status === 'error' ? 'Could not load practice problems. Reload the page to try again.'
    : state.problems.length ? 'No problems at this difficulty. Try another filter.' : 'New practice problems will appear here when they’re published.';
  return <section id="practice-preview" className="dashboard-card" aria-labelledby="practice-heading" hidden={state.active}>
    <CardHeading id="practice-heading" title="Practice Grounds">
      <a className="dashboard-link accent-link" href="#problems">
        <span id="practice-archive-label">{state.problems.length ? `View ${problemCount(state.problems.length)}` : 'View all problems'}</span><Icon name="arrow-right" />
      </a>
    </CardHeading>
    <div className="practice-tabs" role="group" aria-label="Practice difficulty">
      {filters.map(choice => <button key={choice} type="button" onClick={() => setFilter(choice)} aria-pressed={filter === choice}>{choice}</button>)}
    </div>
    <ul id="practice-preview-rows" className="practice-rows" aria-live="polite" aria-busy={state.status === 'loading'}>
      {state.status === 'loading' ? <SkeletonList /> : visible.length ? visible.map(problem => {
        const solved = Object.hasOwn(state.solved, problem.id);
        return <li key={problem.id}><a href={`#solve/${problem.id}`}>
          <span className={`practice-state${solved ? ' solved' : ''}`} aria-hidden="true">{solved && <Icon name="check" />}</span>
          <span className="sr-only">{solved ? 'Solved' : 'Unsolved'}</span>
          <span className="practice-name"><strong>{problem.title}</strong><small>{problem.tags.join(' • ')}</small></span>
          <DifficultyBadge difficulty={problem.difficulty} /><span className="practice-points">{problem.points} pts</span>
          <span className="practice-arrow"><Icon name="chevron-right" /></span>
        </a></li>;
      }) : <li className="dashboard-empty">{empty}</li>}
    </ul>
  </section>;
}

export function Warpath({ state }: { state: DashboardState }) {
  const { activeDays, solved, problems, status } = state;
  const progress = useMemo(() => warpath(new Date(), activeDays,
    Object.values(solved).flatMap(({ acceptedAt }) => acceptedAt != null && Number.isFinite(acceptedAt) ? [acceptedAt] : [])),
  [activeDays, solved]);
  const count = problems.filter(problem => Object.hasOwn(solved, problem.id)).length;
  return <section className="dashboard-card warpath" aria-labelledby="warpath-heading">
    <CardHeading id="warpath-heading" title="Your Warpath" icon="flame" />
    <div className="warpath-content" aria-busy={status === 'loading'}>
      {status === 'loading' ? <p>Loading practice progress…</p> : <>
        <ol id="warpath-week" className="warpath-week" aria-label="Practice activity this week">
          {progress.week.map(day => <li key={day.key} className={day.practiced ? 'practiced' : undefined}>
            <span aria-hidden="true">{Array.from(day.name)[0]}<small>{day.practiced ? '✓' : '·'}</small></span>
            <span className="sr-only">{day.name}{day.practiced ? ', practiced' : ''}</span>
          </li>)}
        </ol>
        <p id="warpath-note">{progress.streak ? `${progress.streak}-day streak! Keep it going with a practice problem.` : 'Solve a practice problem to start your streak.'}</p>
        {Boolean(problems.length) && <>
          <progress id="warpath-progress" aria-label="Practice catalog completion" max={problems.length} value={count} />
          <div className="warpath-caption"><strong>Practice progress</strong><span>{formatNumber.format(count)} / {formatNumber.format(problems.length)} solved</span></div>
        </>}
        <h3 className="warpath-milestone-heading">Streak milestones</h3>
        <ul className="warpath-milestones">
          {progress.milestones.map(milestone => <li key={milestone.days} className={milestone.earned ? 'earned' : undefined}>
            {milestone.earned && <Icon name="check" />}{milestone.days} days<span className="sr-only">, {milestone.earned ? 'earned' : 'locked'}</span>
          </li>)}
        </ul>
      </>}
    </div>
  </section>;
}

export function Dashboard({ state }: { state: DashboardState }) {
  return <>
    <Hero state={state} />
    <LiveWire state={state} />
    <div className="shell dashboard">
      <div className="dashboard-main">
        <FeaturedBattle state={state} />
        <UpcomingBattles state={state} />
        <PracticeGrounds state={state} />
      </div>
      <aside className="dashboard-sidebar" aria-label="Standings and progress">
        <Leaderboard state={state} />
        <Warpath state={state} />
        <section className="finals-card" aria-labelledby="finals-heading">
          <p className="finals-label">NSEC Techfest • Finals</p>
          <h2 id="finals-heading">Code Clash Finals</h2>
          <p>Follow published battles and check the contest schedule.</p>
          <button className="button secondary" type="button" data-action="calendar">View battle calendar</button>
        </section>
      </aside>
    </div>
  </>;
}
