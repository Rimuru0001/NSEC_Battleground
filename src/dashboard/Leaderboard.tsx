import { memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { DashboardState, Rank, Rankings } from './state';
import { CardHeading, formatNumber, Icon, Skeleton, SkeletonList, Stat } from './ui';

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase();
}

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
    setMovement(shifts);
  }, [eventId, rows]);

  return rows.map((person, index) => ({ person, key: keys[index], rank: index + 1, moved: movement.get(keys[index]) ?? 0 }));
}

type Row = ReturnType<typeof usePositions>[number];

function Position({ row, padded }: { row: Row; padded?: boolean }) {
  return <>
    {padded ? String(row.rank).padStart(2, '0') : row.rank}
    {row.moved !== 0 && <span className={`rank-change ${row.moved > 0 ? 'rank-up' : 'rank-down'}`}
      aria-label={`Moved ${row.moved > 0 ? 'up' : 'down'} ${Math.abs(row.moved)}`}>
      {row.moved > 0 ? '↑' : '↓'}
    </span>}
  </>;
}

function Avatar({ name, photo }: Pick<Rank, 'name' | 'photo'>) {
  const [failedPhoto, setFailedPhoto] = useState<string>();
  return <span className="avatar" aria-hidden="true">{photo && photo !== failedPhoto
    ? <img src={photo} alt="" loading="lazy" onError={() => setFailedPhoto(photo)} />
    : initials(name)}</span>;
}

function RankedName({ person, children }: { person: Rank; children?: ReactNode }) {
  const handle = person.displayName?.trim().replace(/^@+/, '');
  return <span className="rank-name"><strong>{person.name}</strong>{handle && <small>@{handle}</small>}{children}</span>;
}

function Empty({ status, children }: { status: Rankings['status']; children: ReactNode }) {
  const message = status === 'error' ? 'Could not load standings. Retrying…' : children;
  return <div className="standings-empty"><Icon name="trophy" /><p>{message}</p></div>;
}

export function RankPreview({ ranks, empty }: { ranks: Rankings; empty: string }) {
  const rows = usePositions(ranks.eventId, ranks.rows);
  return ranks.status === 'loading' ? <SkeletonList /> : rows.length ? rows.slice(0, 3).map(row => <li key={row.key}>
    <span className={`rank-number${row.rank === 1 ? ' first' : ''}`}><Position row={row} padded /></span>
    <Avatar name={row.person.name} photo={row.person.photo} />
    <RankedName person={row.person} />
    <span className="rank-score" aria-label={`${row.person.score} points`}>{formatNumber.format(row.person.score)}</span>
  </li>) : <li className="empty-standings"><Empty status={ranks.status}>{empty}</Empty></li>;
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

type LeaderboardProps = Pick<DashboardState, 'ranks' | 'featuredRanks' | 'tableRanks' | 'contestProblems'> & {
  eventBoard: boolean;
};

export const Leaderboard = memo(function Leaderboard({ ranks, featuredRanks, tableRanks, contestProblems, eventBoard }: LeaderboardProps) {
  const rows = usePositions(ranks.eventId, ranks.rows);
  const personal = rows.find(row => row.person.personal);
  const busy = ranks.status === 'loading';
  const sidebar = document.querySelector('#rank-preview');
  const table = document.querySelector('#leaderboard-rows');
  return <>
    <section className="dashboard-card season-standings" aria-labelledby="season-standings-heading">
      <CardHeading id="season-standings-heading" title="Practice Leaderboard" icon="trophy" />
      <ol id="season-standings-rows" className="season-ranks" aria-busy={busy}>
        {busy ? <SkeletonList /> : rows.length ? rows.slice(0, 5).map(row => <li key={row.key}
          className={`season-rank${row.person.personal ? ' personal' : ''}`} data-rank-moved={row.moved !== 0 ? row.moved : undefined}>
          <span className="season-rank-number"><Position row={row} padded /></span>
          <Avatar name={row.person.name} photo={row.person.photo} />
          <RankedName person={row.person}><small>{row.person.solved} solved</small></RankedName>
          <strong className="season-score" aria-label={`${row.person.score} points`}>{formatNumber.format(row.person.score)}</strong>
        </li>) : <li className="dashboard-empty"><Empty status={ranks.status}>No practice rankings yet.</Empty></li>}
      </ol>
      <div id="season-personal" className="season-personal" hidden={!personal}>{personal &&
        <><span className="personal-avatar" aria-hidden="true"><Icon name="trophy" /></span>
          <p><strong>Your rank · #{formatNumber.format(personal.rank)}</strong>
            <small>{formatNumber.format(personal.person.score)} pts · {personal.person.solved} solved</small></p>
        </>}</div>
      <a className="button secondary" href="#leaderboard">Full Rankings</a>
    </section>
    {sidebar && createPortal(<RankPreview ranks={contestProblems ? featuredRanks : ranks}
      empty={contestProblems ? 'No participants yet.' : 'No practice rankings yet.'} />, sidebar)}
    {table && createPortal(<StandingsTable ranks={tableRanks} event={eventBoard} />, table)}
  </>;
});

export function CompetitorStat({ ranks }: Pick<DashboardState, 'ranks'>) {
  return <Stat id="arena-competitors" label="Ranked competitors" status={ranks.status} value={ranks.rows.length} />;
}
