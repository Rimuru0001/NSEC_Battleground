import { useSyncExternalStore } from 'react';

export type Status = 'loading' | 'ready' | 'error';
export type Phase = '' | 'Upcoming' | 'Open' | 'Live' | 'Ended';
export type Difficulty = 'Easy' | 'Medium' | 'Hard';

export interface Problem {
  id: string;
  title: string;
  difficulty: Difficulty;
  tags: string[];
  points: number;
}

export interface Battle {
  id: string;
  title: string;
  startsAt: number | null;
  endsAt: number | null;
  durationMinutes: number;
  problemCount: number;
}

export interface Rank {
  key?: string;
  name: string;
  displayName?: string;
  photo?: string | null;
  score: number;
  solved: number;
  totalProblems: number;
  personal: boolean;
}

export interface DashboardState {
  status: Status;
  events: Battle[];
  upcoming: Battle[];
  event?: Battle;
  phase: Phase;
  problems: Problem[];
  searchProblems: Problem[];
  solved: Record<string, { acceptedAt?: number }>;
  activeDays: string[];
  active: boolean;
  signedIn: boolean;
  selecting: boolean;
  hasResult: boolean;
  remaining?: number;
  now: number;
  view: string;
  ranks: { status: Status; rows: Rank[]; eventId?: string };
  wireUpdate?: string;
  toast?: { id: number; message: string };
}

let state: DashboardState = {
  status: 'loading',
  events: [],
  upcoming: [],
  problems: [],
  searchProblems: [],
  solved: {},
  activeDays: [],
  phase: '',
  active: false,
  signedIn: false,
  selecting: false,
  hasResult: false,
  now: Date.now(),
  view: 'arena',
  ranks: { status: 'loading', rows: [] }
};

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function updateDashboard(patch: Partial<DashboardState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

export function useDashboard() {
  return useSyncExternalStore(subscribe, () => state);
}

export const arenaActions: {
  selectEvent: (id: string) => void;
  searchArchive: (query: string) => void;
} = {
  selectEvent: () => {},
  searchArchive: () => {}
};
