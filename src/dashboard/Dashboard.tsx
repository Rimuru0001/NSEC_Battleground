import { useMemo, useState } from 'react';
import { arenaActions, type DashboardState, type Difficulty } from './state';
import { Leaderboard, RankPreview } from './Leaderboard';
import { battleDate, CardHeading, DifficultyBadge, formatNumber, Icon, problemCount, Skeleton, SkeletonList } from './ui';
import { warpath } from './warpath';

function Countdown({ target, now }: { target: number; now: number }) {
  const seconds = Math.max(0, Math.ceil((target - now) / 1000));
  const clock = [
    { value: Math.floor(seconds / 3600), label: 'hours', short: 'Hrs' },
    { value: Math.floor(seconds / 60) % 60, label: 'minutes', short: 'Min' },
    { value: seconds % 60, label: 'seconds', short: 'Sec' }
  ];
  return <div id="battle-countdown" className="battle-clock" role="timer" aria-labelledby="hero-battle-status contest-title">
    {clock.map(({ value, label, short }) => <div className="battle-clock-unit" key={label}>
      <strong data-clock={label}>{String(value).padStart(2, '0')}</strong>
      <small aria-hidden="true">{short}</small><span className="sr-only">{label}</span>
    </div>)}
  </div>;
}

function Hero({ state, streak }: { state: DashboardState; streak: number }) {
  const rank = state.ranks.rows.findIndex(person => person.personal) + 1;
  const stats = [
    { label: 'Problems solved', icon: 'check', name: 'solved', value: formatNumber.format(Object.keys(state.solved).length) },
    { label: 'Practice rank', icon: 'trophy', name: 'rank', value: rank ? `#${formatNumber.format(rank)}` : '—' },
    { label: 'Current streak', icon: 'flame', name: 'streak', value: `${formatNumber.format(streak)} ${streak === 1 ? 'day' : 'days'}` }
  ];
  return <section id="arena" className="shell arena-hero" aria-labelledby="arena-heading">
    <div className="arena-intro">
      <span className="arena-hero-label"><Icon name="terminal" /> NSEC CSE Programming Arena</span>
      <h1 id="arena-heading">Code. Compete.<br />Level up<span className="hero-period">.</span></h1>
      <p>Join timed contests, solve programming problems, and track your progress at Netaji Subhash Engineering College.</p>
      <div className="arena-hero-actions">
        <a className="button primary" href="#problems"><Icon name="code" /> Start practicing <Icon name="arrow-right" /></a>
        <a className="button secondary" href="#upcoming-competitions"><Icon name="trophy" /> Explore Contests</a>
      </div>
    </div>
    <dl className="overview-stats" aria-label="Your practice progress">
      {stats.map(({ label, icon, name, value }) => <div key={name}>
        <dt><span className={`stat-icon stat-${name}`} aria-hidden="true"><Icon name={icon} /></span>{label}</dt>
        <dd>{value}</dd>
      </div>)}
    </dl>
    <FeaturedBattle state={state} />
  </section>;
}

export function LiveWire({ state }: { state: DashboardState }) {
  const { event, phase, upcoming, wireUpdate, status } = state;
  const message = status === 'loading' ? 'Loading arena updates…' : status === 'error' ? 'Could not load arena updates.'
    : wireUpdate || (phase === 'Live' ? `${event?.title} is live` : phase === 'Open' ? `${event?.title} is open for entries`
      : upcoming.length ? `${upcoming[0].title} begins ${battleDate.format(upcoming[0].startsAt!)}` : 'Practice is open');
  return <div className="live-wire">
    <span className="status-dot" aria-hidden="true" />
    <div id="arena-wire" aria-live="polite">{message}</div>
    {event && <a href="#featured-battle">View featured contest</a>}
  </div>;
}

function FeaturedBattle({ state }: { state: DashboardState }) {
  const { active, hasResult, phase, status, event, events, selecting, signedIn } = state;
  const title = event?.title ?? (status === 'loading' ? 'Loading contests…'
    : status === 'error' ? 'Could not load contests' : 'No published contests yet');
  const target = phase === 'Upcoming' ? event?.startsAt : phase === 'Live' ? event?.endsAt : null;
  const canJoin = phase === 'Open' || phase === 'Live';
  const buttonLabel = active ? 'Resume Battle' : hasResult ? 'View My Results' : signedIn ? 'Join Battle' : 'Sign In to Compete';
  const notes = {
    '': status === 'error' ? 'Refresh the page to try again.' : 'Browse the problem archive while you wait.',
    Upcoming: 'Entries open when the contest starts.',
    Open: 'Entries are open with no scheduled close.',
    Live: 'Entries are open until the contest ends.',
    Ended: 'This contest has ended.'
  };

  return <section id="featured-battle" className="battle-card" aria-labelledby="featured-heading" tabIndex={-1}>
    <div className="battle-main" aria-busy={status === 'loading'}>
      <div className="battle-labels">
        <p className="arena-section-label">Featured Contest</p>
        {phase && <span className="kicker" id="contest-phase" data-phase={phase.toLowerCase()}>{phase}</span>}
      </div>
      <h2 id="featured-heading"><span id="contest-title">{title}</span></h2>
      {target != null ? <div className="battle-deadline">
        <p id="hero-battle-status">{phase === 'Upcoming' ? 'Contest starts in' : 'Contest ends in'}</p>
        <Countdown target={target} now={state.now} />
      </div> : status !== 'loading' && <p id="battle-note">{hasResult ? 'Your attempt has been submitted.' : notes[phase]}</p>}
      {event && <div className="contest-details">
        <span id="contest-size">{problemCount(event.problemCount)}</span>
        <span id="contest-duration">{event.durationMinutes} {event.durationMinutes === 1 ? 'minute' : 'minutes'}</span>
        {event.startsAt != null && event.endsAt != null && <span id="contest-window">{battleDate.formatRange(event.startsAt, event.endsAt)}</span>}
      </div>}
      {(active || hasResult || canJoin || event) && <div className="battle-actions">
        {(active || hasResult || canJoin) && <button id="contest-entry" className="button primary"
          data-action="contest" type="button" disabled={selecting}>{buttonLabel}</button>}
        {event && <a id="contest-rankings" className="button secondary" href="#event-leaderboard" data-event-standings>Event Rankings</a>}
        {!active && events.length > 1 && <><label className="sr-only" htmlFor="event-picker">Choose an event</label>
          <select id="event-picker" className="catalog-select" value={event?.id ?? ''} onChange={e => arenaActions.selectEvent(e.target.value)}>
            {events.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select></>}
      </div>}
    </div>
  </section>;
}

const contestFilters = ['Upcoming', 'Running', 'Past'] as const;

function ContestSchedule({ state }: { state: DashboardState }) {
  const [filter, setFilter] = useState<(typeof contestFilters)[number]>('Upcoming');
  const events = { Upcoming: state.upcoming, Running: state.running, Past: state.past }[filter];
  const empty = state.status === 'error' ? 'Could not load the contest schedule.'
    : { Upcoming: 'No upcoming contests are scheduled.', Running: 'No contests are open right now.', Past: 'No completed contests yet.' }[filter];

  return <section id="upcoming-competitions" className="dashboard-card contest-schedule" aria-labelledby="upcoming-heading" tabIndex={-1}>
    <div className="dashboard-heading panel-heading">
      <div><h2 id="upcoming-heading"><span className="workspace-heading-icon"><Icon name="trophy" /></span>
        Contest schedule</h2>
        <p>Upcoming rounds, open contests, and past results.</p></div>
      <div className="contest-filters" role="group" aria-label="Contest status">
        {contestFilters.map(choice => <button key={choice} type="button" onClick={() => setFilter(choice)} aria-pressed={filter === choice}>{choice}</button>)}
      </div>
    </div>
    <div id="upcoming-battles" className="contest-list" aria-busy={state.status === 'loading'}>
      {state.status === 'loading' ? <div className="skeleton-row" aria-hidden="true"><Skeleton /></div>
        : events.length ? events.map(event => <article key={event.id} className="contest-row">
          <span className="contest-row-icon"><Icon name={filter === 'Past' ? 'trophy' : 'calendar'} /></span>
          <div className="contest-row-title">
            <h3>{event.title}</h3>
            <p><Icon name="calendar" />{event.startsAt != null ? battleDate.format(event.startsAt) : 'Open for entries'}</p>
            <div className="contest-row-meta">
              {event.durationMinutes != null && <span><Icon name="clock" /> {event.durationMinutes} min</span>}
              {event.problemCount != null && <span><Icon name="code" /> {problemCount(event.problemCount)}</span>}
            </div>
          </div>
          {filter === 'Past' ? <button className="button secondary" type="button" data-action="event-standings" data-event={event.id}>
            Standings<span className="sr-only"> for {event.title}</span></button>
          : <button className="button secondary" type="button" data-action="select-battle" data-event={event.id} disabled={state.active}>
            <span className="contest-details-label">Details</span><span className="sr-only"> for {event.title}</span>
            <Icon name="arrow-up-right" /></button>}
        </article>) : <p className="dashboard-empty">{empty}</p>}
    </div>
    <div className="contest-calendar">
      <a className="dashboard-link accent-link contest-all" href="#upcoming-competitions">All contests <Icon name="arrow-right" /></a>
      <button className="dashboard-link accent-link" type="button" data-action="calendar">View calendar <Icon name="arrow-right" /></button>
    </div>
  </section>;
}

const filters = ['All', 'Easy', 'Medium', 'Hard'] as const;

function PracticeGrounds({ state }: { state: DashboardState }) {
  const [filter, setFilter] = useState<Difficulty | 'All'>('All');
  const visible = state.problems.filter(problem => filter === 'All' || problem.difficulty === filter).slice(0, 4);
  const empty = state.status === 'error' ? 'Could not load practice problems. Reload the page to try again.'
    : state.problems.length ? 'No problems at this difficulty. Try another filter.' : 'New practice problems will appear here when they’re published.';
  return <section id="practice-preview" className="dashboard-card" aria-labelledby="practice-heading">
    <CardHeading id="practice-heading" title="Practice Problems" workspaceIcon="code">
      <a className="button secondary preview-all" href="#problems">All problems <Icon name="arrow-right" /></a>
    </CardHeading>
    <div className="practice-tabs" role="group" aria-label="Practice difficulty">
      {filters.map(choice => <button key={choice} type="button" onClick={() => setFilter(choice)} aria-pressed={filter === choice}>{choice}</button>)}
    </div>
    <ul id="practice-preview-rows" className="practice-rows" aria-live="polite" aria-busy={state.status === 'loading'}>
      {state.status === 'loading' ? <SkeletonList /> : visible.length ? visible.map(problem => {
        const solved = Object.hasOwn(state.solved, problem.id);
        return <li key={problem.id}><a href={`#solve/${problem.id}`}>
          <span className="practice-name">
            <span className={`practice-state${solved ? ' solved' : ''}`} aria-hidden="true">{solved && <Icon name="check" />}</span>
            <span className="sr-only">{solved ? 'Solved' : 'Unsolved'}</span>
            <strong>{problem.title}</strong>
          </span>
          <span className="practice-tags">{problem.tags.map((tag, index) => <span key={index}>{tag}</span>)}</span>
          <DifficultyBadge difficulty={problem.difficulty} />
        </a></li>;
      }) : <li className="dashboard-empty">{empty}</li>}
    </ul>
  </section>;
}

function Warpath({ state, progress }: { state: DashboardState; progress: ReturnType<typeof warpath> }) {
  const { solved, problems, status } = state;
  const count = problems.filter(problem => Object.hasOwn(solved, problem.id)).length;
  return <section className="dashboard-card warpath" aria-labelledby="warpath-heading">
    <CardHeading id="warpath-heading" title="Practice Activity" />
    <div className="warpath-content" aria-busy={status === 'loading'}>
      {status === 'loading' ? <p>Loading practice progress…</p> : <>
        <ol id="warpath-week" className="warpath-week" aria-label="Practice activity over the last seven weeks">
          {progress.history.map(day => <li key={day.key} className={day.practiced ? 'practiced' : undefined}
            title={`${day.name} · ${day.practiced ? 'Practiced' : 'No activity'}`}>
            <span className="sr-only">{day.name}{day.practiced ? ', practiced' : ', no activity'}</span>
          </li>)}
        </ol>
        <p id="warpath-note">{progress.streak ? `${progress.streak}-day streak` : 'Solve a practice problem to start your streak.'}</p>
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

function PracticeResources() {
  return <div className="dashboard-resources">
    <section className="dashboard-card practice-collections" aria-labelledby="collections-heading">
      <h2 id="collections-heading">Practice Collections</h2>
      <ul>
        <li><a href="?practice=external%3Acodeforces#problems">Codeforces archive <Icon name="arrow-right" /></a></li>
        <li><a href="?practice=external%3Ahackerrank#problems">HackerRank workspace <Icon name="arrow-right" /></a></li>
        <li><a href="?practice=external%3Aleetcode#problems">LeetCode workspace <Icon name="arrow-right" /></a></li>
      </ul>
    </section>
    <section className="practice-invite" aria-labelledby="invite-heading">
      <span className="practice-invite-icon"><Icon name="code" /></span>
      <h2 id="invite-heading">Build a daily solving habit.</h2>
      <p>Pick a problem and add a day to your practice streak.</p>
      <a className="button secondary" href="#problems">Start practicing</a>
    </section>
  </div>;
}

export function Dashboard({ state }: { state: DashboardState }) {
  const { activeDays, solved } = state;
  const progress = useMemo(() => warpath(new Date(), activeDays,
    Object.values(solved).flatMap(({ acceptedAt }) => acceptedAt != null && Number.isFinite(acceptedAt) ? [acceptedAt] : [])),
  [activeDays, solved]);
  return <>
    <Hero state={state} streak={progress.streak} />
    <div className="shell workspace-page-banner" id="contests-banner">
      <h1>Contests</h1>
      <p>Find your next challenge and compete with your peers.</p>
    </div>
    <div id="arena-progress" className="shell dashboard" tabIndex={-1}>
      <div className="dashboard-main">
        <ContestSchedule state={state} />
        <PracticeGrounds state={state} />
        <PracticeResources />
      </div>
      <aside className="dashboard-sidebar" aria-label="Standings and progress">
        <Leaderboard ranks={state.ranks} featuredRanks={state.featuredRanks} tableRanks={state.tableRanks}
          contestProblems={state.contestProblems} eventBoard={state.view === 'event-leaderboard'} />
        <Warpath state={state} progress={progress} />
        <section className="dashboard-card featured-standings" aria-labelledby="featured-standings-heading">
          <CardHeading id="featured-standings-heading" title="Event Standings">
            {state.event && <a className="dashboard-link accent-link" href="#event-leaderboard" data-event-standings>Full standings</a>}
          </CardHeading>
          <ol className="rank-list"><RankPreview ranks={state.featuredRanks} empty={state.event ? 'No participants yet.' : 'No event selected.'} /></ol>
        </section>
      </aside>
    </div>
  </>;
}
