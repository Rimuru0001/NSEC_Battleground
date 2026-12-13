import { useMemo, useRef, useState } from 'react';
import { localDay } from '../../js/practice-days.js';
import type { DashboardState, Difficulty } from './state';
import { FeaturedBattle } from './FeaturedBattle';
import { CompetitorStat, Leaderboard } from './Leaderboard';
import { battleDate, CardHeading, DifficultyBadge, formatNumber, Icon, problemCount, Skeleton, SkeletonList, Stat } from './ui';
import { warpath } from './warpath';

const month = new Intl.DateTimeFormat(undefined, { month: 'short' });
const day = new Intl.DateTimeFormat(undefined, { day: '2-digit' });
const time = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });

function UpcomingBattles({ state }: { state: DashboardState }) {
  const { status, active, selecting, upcoming } = state;
  const [list, setList] = useState(false);
  return <section className="schedule" aria-labelledby="upcoming-heading">
    <CardHeading id="upcoming-heading" title="Upcoming contests">
      <div className="schedule-tools">
        <button className="dashboard-link" type="button" data-action="calendar" aria-haspopup="dialog">
          <Icon name="calendar" />View calendar
        </button>
        {upcoming.length > 1 && <div className="layout-switch" role="group" aria-label="Contest layout">
          <button type="button" title="Card view" aria-label="Card view" aria-pressed={!list} onClick={() => setList(false)}><Icon name="grid" /></button>
          <button type="button" title="List view" aria-label="List view" aria-pressed={list} onClick={() => setList(true)}><Icon name="list-view" /></button>
        </div>}
      </div>
    </CardHeading>
    <div id="upcoming-battles" className={list || upcoming.length === 1 ? 'contest-list' : 'contest-cards'} aria-busy={status === 'loading'}>
      {status === 'loading' ? <div className="dashboard-card skeleton-row" aria-hidden="true"><Skeleton /></div>
        : upcoming.length ? upcoming.slice(0, list ? upcoming.length : 3).map(event => {
          const start = new Date(event.startsAt!);
          const selected = event.id === state.event?.id;
          return <button key={event.id} type="button" className="upcoming-battle" data-action="select-battle"
            data-event={event.id} aria-current={selected || undefined} disabled={active || selecting}
            title={active ? 'Finish your current contest to switch events' : battleDate.format(start)}>
            <time dateTime={start.toISOString()} className="contest-date">
              <span>{month.format(start)}</span>{day.format(start)}
            </time>
            <span className="upcoming-copy"><strong>{event.title}</strong><span>{time.format(start)}</span></span>
            <span className="upcoming-detail duration"><Icon name="clock" />{event.durationMinutes} min</span>
            <span className="upcoming-detail count"><Icon name="layers" />{problemCount(event.problemCount)}</span>
            <span className="contest-arrow"><Icon name="chevron-right" /></span>
          </button>;
        }) : <p className="dashboard-card dashboard-empty">No upcoming battles are scheduled.</p>}
    </div>
  </section>;
}

const contestFilters = ['Upcoming', 'Running', 'Past'] as const;

function ContestSchedule({ state }: { state: DashboardState }) {
  const [filter, setFilter] = useState<(typeof contestFilters)[number]>('Upcoming');
  const events = { Upcoming: state.upcoming, Running: state.running, Past: state.past }[filter];
  const empty = state.status === 'error' ? 'Could not load the contest schedule.'
    : { Upcoming: 'No upcoming contests are scheduled.', Running: 'No contests are open right now.', Past: 'No completed contests yet.' }[filter];

  return <section id="upcoming-competitions" className="shell" aria-labelledby="contests-heading" tabIndex={-1}>
    <div className="section-banner"><h1 id="contests-heading">Contests</h1><p>Upcoming rounds, open contests, and past results.</p></div>
    <div className="dashboard-heading">
      <h2>Contest schedule</h2>
      <div className="contest-filters" role="group" aria-label="Contest status">
        {contestFilters.map(choice => <button key={choice} type="button" onClick={() => setFilter(choice)} aria-pressed={filter === choice}>{choice}</button>)}
      </div>
    </div>
    <div className="contest-list dashboard-card" aria-busy={state.status === 'loading'}>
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
      <button className="dashboard-link" type="button" data-action="calendar">View calendar <Icon name="arrow-right" /></button>
    </div>
  </section>;
}

const filters = ['All', 'Easy', 'Medium', 'Hard'] as const;

function PracticeGrounds({ state }: { state: DashboardState }) {
  const [filter, setFilter] = useState<Difficulty | 'All'>('All');
  const [unsolvedOnly, setUnsolvedOnly] = useState(false);
  const visible = state.problems.filter(problem => (filter === 'All' || problem.difficulty === filter)
    && (!unsolvedOnly || !Object.hasOwn(state.solved, problem.id))).slice(0, 5);
  const empty = state.status === 'error' ? 'Could not load practice problems. Reload the page to try again.'
    : unsolvedOnly && state.problems.length ? 'No unsolved problems match these filters.'
    : state.problems.length ? 'No problems at this difficulty. Try another filter.' : 'New practice problems will appear here when they’re published.';
  return <section id="practice-preview" className="practice-preview" aria-labelledby="practice-heading">
    <CardHeading id="practice-heading" title="Practice problems">
      <a className="dashboard-link" href="#problems">
        <span id="practice-archive-label">All problems</span><Icon name="arrow-right" />
      </a>
    </CardHeading>
    <div className="dashboard-card">
      <div className="practice-tabs" role="group" aria-label="Practice difficulty">
        {filters.map(choice => <button key={choice} type="button" onClick={() => setFilter(choice)} aria-pressed={filter === choice}>{choice}</button>)}
        <label className="hide-solved"><input type="checkbox" checked={unsolvedOnly} onChange={event => setUnsolvedOnly(event.target.checked)} />Hide solved</label>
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
    </div>
  </section>;
}

type Activity = ReturnType<typeof warpath>;

function Streak({ activity }: { activity: Activity }) {
  const ref = useRef<HTMLDialogElement>(null);
  return <>
    <button className="streak" type="button" aria-haspopup="dialog" aria-controls="streak-details"
      onClick={() => ref.current?.showModal()}>
      <Icon name="flame" />{activity.streak}-day streak<Icon name="chevron-right" />
    </button>
    <dialog id="streak-details" ref={ref} aria-labelledby="milestones-heading"
      onClick={event => { if (event.target === ref.current) ref.current.close(); }}>
      <div className="streak-dialog">
        <button type="button" className="close-streak" aria-label="Close streak milestones" onClick={() => ref.current?.close()}><Icon name="x-close" /></button>
        <span className="section-icon"><Icon name="flame" /></span>
        <h2 id="milestones-heading">Streak milestones</h2>
        <p>Your best streak is {activity.longest} {activity.longest === 1 ? 'day' : 'days'}. Practice on consecutive days to unlock milestones.</p>
        <ul className="warpath-milestones">
          {activity.milestones.map(milestone => <li key={milestone.days} className={milestone.earned ? 'earned' : undefined}>
            <Icon name={milestone.earned ? 'check' : 'lock'} />{milestone.days} days
            <span className="sr-only">, {milestone.earned ? 'earned' : 'locked'}</span>
          </li>)}
        </ul>
        <ol className="practice-history" aria-label="Practice activity over the last seven weeks">
          {activity.history.map(day => <li key={day.key} className={day.practiced ? 'practiced' : undefined}
            title={`${day.name} · ${day.practiced ? 'Practiced' : 'No activity'}`}>
            <span className="sr-only">{day.name}{day.practiced ? ', practiced' : ', no activity'}</span>
          </li>)}
        </ol>
      </div>
    </dialog>
  </>;
}

function Progress({ state }: { state: DashboardState }) {
  const { activeDays, solved } = state;
  const now = new Date(state.now);
  const today = localDay(now);
  const activity = useMemo(() => warpath(now, activeDays,
    Object.values(solved).flatMap(({ acceptedAt }) => acceptedAt != null && Number.isFinite(acceptedAt) ? [acceptedAt] : [])),
  [activeDays, solved, today]);
  const { problems, ranks, status } = state;
  const count = useMemo(() => problems.filter(problem => Object.hasOwn(solved, problem.id)).length, [problems, solved]);
  const position = ranks.rows.findIndex(person => person.personal);
  const player = ranks.rows[position];
  const pending = status === 'loading';
  const percentage = problems.length ? count / problems.length * 100 : 0;
  return <section className="progress-card" aria-labelledby="progress-heading">
    <CardHeading id="progress-heading" title="Your progress">
      {!pending && <Streak activity={activity} />}
    </CardHeading>
    <div className="dashboard-card progress-content" aria-busy={pending}>
      {pending ? <div className="skeleton-row"><Skeleton /></div> : <>
        <div className="practice-stats">
          <div className="solved-ring">
            <svg viewBox="0 0 100 100" aria-hidden="true">
              <circle cx="50" cy="50" r="44" />
              {count > 0 && <circle className="solved-value" cx="50" cy="50" r="44" pathLength="100"
                strokeDasharray={`${percentage} 100`} transform="rotate(-90 50 50)" />}
            </svg>
            <div>{formatNumber.format(count)}<small> / {formatNumber.format(problems.length)}</small></div>
            <span>Solved</span>
          </div>
          <dl className="personal-stats">
            <div><dt><Icon name="medallion" />Practice rank</dt><dd>{player ? '#' + formatNumber.format(position + 1) : '—'}</dd></div>
            <div><dt><Icon name="points" />Total points</dt><dd>{player ? formatNumber.format(player.score) : '—'}</dd></div>
          </dl>
        </div>
        <ol id="warpath-week" className="warpath-week" aria-label="Practice activity this week">
          {activity.week.map(day => <li key={day.key} className={day.practiced ? 'practiced' : undefined}
            aria-current={day.key === today ? 'date' : undefined} title={day.name + (day.practiced ? ' · Practiced' : '')}>
            <span aria-hidden="true">{Array.from(day.name)[0]}</span>
            <span className="day-check" aria-hidden="true">{day.practiced ? <Icon name="check" /> : Number(day.key.slice(-2))}</span>
            <span className="sr-only">{day.name}{day.practiced ? ', practiced' : ''}</span>
          </li>)}
        </ol>
      </>}
    </div>
  </section>;
}

export function Dashboard({ state }: { state: DashboardState }) {
  const offline = state.status === 'error' && !state.event;
  return <>
    <div id="arena" className="shell">
      <FeaturedBattle state={state} />
      <div id="arena-wire" className={state.wireUpdate ? undefined : 'sr-only'} role="status">
        {state.wireUpdate && <><Icon name="radio" />{state.wireUpdate}</>}
      </div>
      <div id="arena-progress" className="dashboard" tabIndex={-1} hidden={offline}>
        <div className="dashboard-main">
          <UpcomingBattles state={state} />
          <PracticeGrounds state={state} />
        </div>
        <aside className="dashboard-sidebar" aria-label="Progress and rankings">
          <Progress state={state} />
          <Leaderboard ranks={state.ranks} featuredRanks={state.featuredRanks} tableRanks={state.tableRanks}
            contestProblems={state.contestProblems} eventBoard={state.view === 'event-leaderboard'} />
        </aside>
      </div>
      {state.status === 'ready' && <dl className="arena-stats">
        <CompetitorStat ranks={state.ranks} />
        <Stat id="arena-events" label="Published contests" status={state.status} value={state.events.length} />
        <Stat id="arena-practice" label="Practice problems" status={state.status} value={state.problems.length} />
      </dl>}
    </div>
    <ContestSchedule state={state} />
  </>;
}
