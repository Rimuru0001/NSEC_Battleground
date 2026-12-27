import { memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { DashboardState, Rank, Rankings } from './state';
import { Avatar, CardHeading, formatNumber, Icon, Skeleton, SkeletonList, Stat } from './ui';

export function rankKeys(rows: Rank[]) {
  const names = new Map<string, number>();
  return rows.map(person => {
    if (person.key) return person.key;
    const occurrence = (names.get(person.name) ?? 0) + 1;
    names.set(person.name, occurrence);
    return JSON.stringify([person.name, occurrence]);
  });
}

function usePositions(eventId: string | undefined, rows: Rank[]) {
  const keys = useMemo(() => rankKeys(rows), [rows]);
  const previous = useRef<{ eventId?: string; ranks: Map<string, number> }>({ ranks: new Map() });
  const [movement, setMovement] = useState<Map<string, number>>(() => new Map());
  useLayoutEffect(() => {
    const ranks = new Map(keys.map((key, index) => [key, index]));
    const shifts = new Map<string, number>();
    if (previous.current.eventId === eventId) {
      for (const [key, index] of ranks) {
        const old = previous.current.ranks.get(key);
        if (old !== undefined && old !== index) shifts.set(key, old - index);
      }
    }
    previous.current = { eventId, ranks };
    setMovement(previous => shifts.size || previous.size ? shifts : previous);
  }, [eventId, keys]);

  return rows.map((person, index) => ({ person, key: keys[index], rank: index + 1, moved: movement.get(keys[index]) ?? 0 }));
}

type Row = ReturnType<typeof usePositions>[number];

function Position({ row }: { row: Row }) {
  return <span className="rank-number">
    <span className={row.rank <= 3 ? 'medal' : undefined} data-place={row.rank}>{row.rank}</span>
    {row.moved !== 0 && <span className={`rank-change ${row.moved > 0 ? 'rank-up' : 'rank-down'}`}
      aria-label={`Moved ${row.moved > 0 ? 'up' : 'down'} ${Math.abs(row.moved)}`}>
      {row.moved > 0 ? '↑' : '↓'}
    </span>}
  </span>;
}

function RankedName({ person, children }: { person: Rank; children?: ReactNode }) {
  const handle = person.displayName?.trim().replace(/^@+/, '');
  return <span className="rank-name"><strong>{person.name}</strong>{handle && <small>@{handle}</small>}{children}</span>;
}

function Empty({ status, children }: { status: Rankings['status']; children: ReactNode }) {
  const message = status === 'error' ? 'Could not load standings. Retrying…' : children;
  return <div className="standings-empty"><Icon name="trophy" /><p>{message}</p></div>;
}

function RankPreview({ ranks, empty, practice = false, limit = 3 }: {
  ranks: Rankings; empty: string; practice?: boolean; limit?: number;
}) {
  const rows = usePositions(ranks.eventId, ranks.rows);
  const personal = rows.find(row => row.person.personal);
  if (ranks.status === 'loading') return <SkeletonList length={limit} />;
  if (!rows.length) return <li className="empty-standings"><Empty status={ranks.status}>{empty}</Empty></li>;
  const leaders = rows.slice(0, limit);
  if (personal && personal.rank > limit) leaders.push(personal);
  return leaders.map(row => <li key={row.key} className={practice ? 'season-rank' : undefined}
    data-personal={row.person.personal || undefined} data-rank-moved={row.moved || undefined}>
    <Position row={row} />
    <Avatar name={row.person.name} photo={row.person.photo} />
    <RankedName person={row.person}>
      {!row.person.displayName && <small>{row.person.solved} solved</small>}
    </RankedName>
    <span className="rank-score" aria-label={`${row.person.score} points`}>{formatNumber.format(row.person.score)} <small>pts</small></span>
  </li>);
}

function StandingsTable({ ranks, event }: { ranks: Rankings; event: boolean }) {
  const rows = usePositions(ranks.eventId, ranks.rows);
  if (ranks.status === 'loading') {
    return Array.from({ length: 3 }, (_, index) => <tr key={index} aria-hidden="true"><td colSpan={6}><div className="skeleton-row"><Skeleton /></div></td></tr>);
  }
  if (!rows.length) {
    const empty = event ? ranks.eventId ? 'No participants yet.' : 'No event selected.' : 'No practice rankings yet.';
    return <tr><td colSpan={6} className="empty"><Empty status={ranks.status}>{empty}</Empty></td></tr>;
  }
  return rows.map(row => <tr key={row.key} className={row.person.personal ? 'personal' : undefined} data-rank-moved={row.moved !== 0 ? row.moved : undefined}>
    <td><Position row={row} /></td>
    <td><span className="rank-profile"><Avatar name={row.person.name} photo={row.person.photo} /><RankedName person={row.person} /></span></td>
    <td>{row.person.stream || '—'}</td><td>{row.person.yearOfStudy ?? '—'}</td>
    <td>{row.person.solved}{event && row.person.totalProblems != null ? ` / ${row.person.totalProblems}` : ''}</td>
    <td>{formatNumber.format(row.person.score)}</td>
  </tr>);
}

type LeaderboardProps = Pick<DashboardState, 'ranks' | 'featuredRanks' | 'tableRanks' | 'view' | 'sidebarBoard'>;

export const Leaderboard = memo(function Leaderboard({ ranks, featuredRanks, tableRanks, view, sidebarBoard }: LeaderboardProps) {
  const [mode, setMode] = useState('practice');
  const event = mode === 'event';
  const eventBoard = view === 'event-leaderboard';
  const contestProblems = sidebarBoard === 'contest';
  const sidebar = sidebarBoard && document.querySelector('#rank-preview');
  const table = (eventBoard || view === 'leaderboard') && document.querySelector('#leaderboard-rows');
  return <>
    <section className="season-standings" aria-labelledby="season-standings-heading">
      <CardHeading id="season-standings-heading" title="Leaderboard">
        <select aria-label="Leaderboard preview" className="catalog-select" value={mode} onChange={e => setMode(e.target.value)}>
          <option value="practice">Practice</option>
          <option value="event">Contest</option>
        </select>
      </CardHeading>
      <div className="dashboard-card">
        <ol id="season-standings-rows" className="rank-list" hidden={event} aria-label="Practice leaderboard" aria-busy={ranks.status === 'loading'}>
          <RankPreview ranks={ranks} empty="No practice rankings yet." practice limit={5} />
        </ol>
        <div className="featured-standings" hidden={!event}>
          <ol className="rank-list" aria-label="Event standings" aria-busy={featuredRanks.status === 'loading'}>
            <RankPreview ranks={featuredRanks} empty={featuredRanks.eventId ? 'No participants yet.' : 'No event selected.'} limit={5} />
          </ol>
        </div>
        <a className="standings-link" href={event ? '#event-leaderboard' : '#leaderboard'} data-event-standings={event || undefined}>
          Full rankings <Icon name="arrow-right" />
        </a>
      </div>
    </section>
    {sidebar && createPortal(<RankPreview ranks={contestProblems ? featuredRanks : ranks}
      empty={contestProblems ? 'No participants yet.' : 'No practice rankings yet.'} />, sidebar)}
    {table && createPortal(<StandingsTable ranks={tableRanks} event={eventBoard} />, table)}
  </>;
});

export function CompetitorStat({ ranks }: Pick<DashboardState, 'ranks'>) {
  return <Stat id="arena-competitors" label="Ranked competitors" status={ranks.status} value={ranks.rows.length} />;
}
