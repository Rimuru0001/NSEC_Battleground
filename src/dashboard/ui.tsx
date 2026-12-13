import type { ReactNode } from 'react';
import type { Difficulty } from './state';

export const formatNumber = new Intl.NumberFormat();
export const battleDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
export const problemCount = (count: number) => `${formatNumber.format(count)} ${count === 1 ? 'problem' : 'problems'}`;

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

export function CardHeading({ id, title, icon, workspaceIcon, children }: {
  id: string; title: string; icon?: string; workspaceIcon?: string; children?: ReactNode;
}) {
  return <div className="dashboard-heading"><h2 id={id}>{icon && <Icon name={icon} />}
    {workspaceIcon && <span className="workspace-heading-icon"><Icon name={workspaceIcon} /></span>}
    {title}</h2>{children}</div>;
}
