import type { Rank } from './state';

export function liveRows(value: unknown): Rank[] | undefined {
  if (!Array.isArray(value)) return;
  const valid = value.every((row): row is Rank => row && typeof row.name === 'string' && row.name.length <= 80
    && (row.key === undefined || typeof row.key === 'string') && typeof row.personal === 'boolean'
    && (row.displayName === undefined || (typeof row.displayName === 'string' && row.displayName.length <= 80))
    && (row.stream === undefined || (typeof row.stream === 'string' && row.stream.length <= 80))
    && (row.yearOfStudy == null || (Number.isSafeInteger(row.yearOfStudy) && row.yearOfStudy > 0))
    && (row.photo == null || (typeof row.photo === 'string' && row.photo.startsWith('/api/leaderboard/photo?')))
    && [row.score, row.solved, row.totalProblems].every(number => Number.isSafeInteger(number) && number >= 0));
  return valid ? value : undefined;
}

export function createLiveRankings({ receive, fallback }: {
  receive: (id: string, rows: Rank[]) => void;
  fallback: () => void;
}) {
  let eventId: string | undefined;
  let socket: WebSocket | undefined;
  let reconnect: number | undefined;
  let poll: number | undefined;
  let deadline: number | undefined;
  let failures = 0;

  function clearPolling() {
    window.clearInterval(poll);
    poll = undefined;
  }

  function retry() {
    if (!eventId) return;
    if (poll === undefined) {
      fallback();
      poll = window.setInterval(fallback, 12_000);
    }
    reconnect = window.setTimeout(connect, Math.min(30_000, 2_000 * 2 ** Math.min(failures++, 4)));
  }

  function connect() {
    if (!eventId) return;
    const id = eventId;
    const url = new URL('/api/standings-live', window.location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('event', id);
    let current: WebSocket;
    try {
      current = socket = new WebSocket(url);
    } catch {
      retry();
      return;
    }
    deadline = window.setTimeout(() => current.close(), 8500);
    current.addEventListener('message', message => {
      if (socket !== current || typeof message.data !== 'string') return;
      try {
        const data = JSON.parse(message.data);
        if (data.eventId !== id) return;
        const rows = liveRows(data.rows);
        if (!rows) return;
        failures = 0;
        clearPolling();
        window.clearTimeout(deadline);
        receive(id, rows);
      } catch {
        // Keep waiting for a valid snapshot.
      }
    });
    current.addEventListener('error', () => current.close());
    current.addEventListener('close', () => {
      if (socket !== current) return;
      socket = undefined;
      window.clearTimeout(deadline);
      retry();
    });
  }

  return {
    follow(id?: string) {
      if (id === eventId) return;
      const previous = socket;
      socket = undefined;
      eventId = id;
      failures = 0;
      window.clearTimeout(reconnect);
      window.clearTimeout(deadline);
      clearPolling();
      previous?.close();
      if (id) connect();
    }
  };
}
