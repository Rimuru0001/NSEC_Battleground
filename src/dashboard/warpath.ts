import { localDay } from '../../js/practice-days.js';

const milestoneDays = [3, 7, 14, 30];
const activityDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export function warpath(today: Date, activeDays: string[], legacyDates: number[]) {
  const todayKey = localDay(today);
  const days = new Set([...activeDays, ...legacyDates.map(time => localDay(new Date(time)))]
    .filter(day => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) && day <= todayKey));
  const dayNumber = (day: string) => Date.parse(day) / 86_400_000;
  const todayNumber = dayNumber(todayKey);
  let longest = 0;
  let streak = 0;
  let previous = -Infinity;
  for (const day of [...days].sort()) {
    const number = dayNumber(day);
    streak = number === previous + 1 ? streak + 1 : 1;
    longest = Math.max(longest, streak);
    previous = number;
  }
  if (previous < todayNumber - 1) streak = 0;

  const history = Array.from({ length: 49 }, (_, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() - 48 + index);
    const key = localDay(date);
    return { key, name: activityDate.format(date), practiced: days.has(key) };
  });
  return { history, streak, longest, milestones: milestoneDays.map(days => ({ days, earned: longest >= days })) };
}
