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

type ScheduleEvent = Pick<Battle, 'id' | 'title' | 'startsAt' | 'endsAt'> &
  Partial<Pick<Battle, 'durationMinutes' | 'problemCount'>>;

export interface Rank {
  key?: string;
  name: string;
  displayName?: string;
  photo?: string | null;
  stream?: string;
  yearOfStudy?: number | null;
  score: number;
  solved: number;
  totalProblems?: number;
  personal: boolean;
}

export interface Rankings {
  status: Status;
  rows: Rank[];
  eventId?: string;
}

export interface DashboardState {
  status: Status;
  events: Battle[];
  upcoming: Battle[];
  running: Battle[];
  past: ScheduleEvent[];
  event?: Battle;
  phase: Phase;
  problems: Problem[];
  searchProblems: Problem[];
  solved: Record<string, { acceptedAt?: number }>;
  activeDays: string[];
  active: boolean;
  signedIn: boolean;
  profile?: { name: string; displayName?: string; photo?: string | null };
  selecting: boolean;
  hasResult: boolean;
  today: number;
  view: string;
  ranks: Rankings;
  featuredRanks: Rankings;
  tableRanks: Rankings;
  sidebarBoard?: 'practice' | 'contest';
  wireUpdate?: string;
  toast?: { id: number; message: string };
}

let state: DashboardState = {
  status: 'loading',
  events: [],
  upcoming: [],
  running: [],
  past: [],
  problems: [],
  searchProblems: [],
  solved: {},
  activeDays: [],
  phase: '',
  active: false,
  signedIn: false,
  selecting: false,
  hasResult: false,
  today: new Date().setHours(0, 0, 0, 0),
  view: 'arena',
  ranks: { status: 'loading', rows: [] },
  featuredRanks: { status: 'loading', rows: [] },
  tableRanks: { status: 'loading', rows: [] }
};

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function updateDashboard(patch: Partial<DashboardState>) {
  const keys = Object.keys(patch) as (keyof DashboardState)[];
  if (keys.every(key => Object.is(state[key], patch[key]))) return;
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

export function useDashboard() {
  return useSyncExternalStore(subscribe, () => state);
}

// Only the two countdowns need a new snapshot every second.
let clock: { now: number; remaining?: number } = { now: Date.now() };

export function updateClock(now: number, remaining?: number) {
  clock = { now, remaining };
  for (const listener of listeners) listener();
}

export function useClock() {
  return useSyncExternalStore(subscribe, () => clock);
}

export const arenaActions: {
  openEvent: (id: string) => void;
  selectEvent: (id: string) => void;
  searchArchive: (query: string) => void;
} = {
  openEvent: () => {},
  selectEvent: () => {},
  searchArchive: () => {}
};
