import type { Battle } from './state';

function utc(timestamp: number) {
  return new Date(timestamp).toISOString().replace(/[-:]|\.\d{3}/g, '');
}

// iCalendar content lines wrap at 75 octets, including the space on continuation lines.
function fold(line: string) {
  const encoder = new TextEncoder();
  let length = 0;
  let result = '';
  for (const character of line) {
    const bytes = encoder.encode(character).length;
    if (length + bytes > 75) {
      result += '\r\n ';
      length = 1;
    }
    length += bytes;
    result += character;
  }
  return result;
}

export function calendarFile(event: Battle, origin: string, now: number) {
  if (event.startsAt == null) return '';
  const end = event.endsAt ?? event.startsAt + event.durationMinutes * 60_000;
  const url = new URL('/', origin);
  url.searchParams.set('event', event.id);
  const title = event.title.replace(/[\\,;]/g, '\\$&').replace(/\r\n?|\n/g, '\\n');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//NSEC Battleground//Contest calendar//EN',
    'BEGIN:VEVENT',
    'UID:' + encodeURIComponent(event.id) + '@' + url.host,
    'DTSTAMP:' + utc(now),
    'DTSTART:' + utc(event.startsAt),
    'DTEND:' + utc(end),
    'SUMMARY:' + title,
    'URL:' + url.href,
    'END:VEVENT',
    'END:VCALENDAR',
    ''
  ].map(fold).join('\r\n');
}

export function downloadCalendar(event: Battle) {
  const contents = calendarFile(event, window.location.origin, Date.now());
  if (!contents) return;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([contents], { type: 'text/calendar;charset=utf-8' }));
  link.download = 'nsec-' + encodeURIComponent(event.id) + '.ics';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
