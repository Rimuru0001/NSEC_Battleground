import { useState, type ReactNode } from 'react';
import type { Difficulty, Rank, Status } from './state';

export const formatNumber = new Intl.NumberFormat();
export const battleDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
export const problemCount = (count: number) => `${formatNumber.format(count)} ${count === 1 ? 'problem' : 'problems'}`;

export function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase();
}

export function Avatar({ name, photo }: Pick<Rank, 'name' | 'photo'>) {
  const [failedPhoto, setFailedPhoto] = useState<string>();
  return <span className="avatar" aria-hidden="true">{photo && photo !== failedPhoto
    ? <img src={photo} alt="" loading="lazy" onError={() => setFailedPhoto(photo)} />
    : initials(name)}</span>;
}

export function Icon({ name }: { name: string }) {
  return <svg aria-hidden="true"><use href={`#${name}`} /></svg>;
}

export function DifficultyBadge({ difficulty }: { difficulty: Difficulty }) {
  return <span className={`difficulty ${difficulty.toLowerCase()}`}>{difficulty}</span>;
}

export function Skeleton() {
  return <><span className="skeleton" /><span className="skeleton" /></>;
}

export function SkeletonList({ length = 3 }: { length?: number }) {
  return Array.from({ length }, (_, index) => <li key={index} className="skeleton-row" aria-hidden="true"><Skeleton /></li>);
}

export function CardHeading({ id, title, icon, children }: { id: string; title: string; icon?: string; children?: ReactNode }) {
  return <div className="dashboard-heading"><h2 id={id}>{icon && <Icon name={icon} />}{title}</h2>{children}</div>;
}

export function Stat({ id, status, label, value }: { id: string; status: Status; label: string; value: number }) {
  return <div>
    <dt>{label}</dt>
    <dd id={id} aria-busy={status === 'loading'} className={status === 'error' ? 'stat-unavailable' : undefined}>
      {status === 'loading' ? <span className="sr-only">Loading</span> : status === 'error' ? 'Unavailable' : formatNumber.format(value)}
    </dd>
  </div>;
}
