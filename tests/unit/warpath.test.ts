import { describe, expect, it } from 'vitest';
import { warpath } from '../../src/dashboard/warpath';
import { createArenaService } from '../../js/service.js';

const localDate = (day: number) => new Date(2026, 11, day, 12);

describe('Warpath', () => {
  it('deduplicates current and legacy days, keeping yesterday’s streak until today ends', () => {
    const activity = warpath(localDate(11), ['2026-12-08', '2026-12-09', '2026-12-10'],
      [localDate(8).valueOf(), localDate(12).valueOf()]);
    expect(activity.streak).toBe(3);
    expect(activity.history).toHaveLength(49);
    expect(activity.history.at(-1)?.key).toBe('2026-12-11');
    expect(activity.history.filter(day => day.practiced)).toHaveLength(3);
    expect(activity.milestones.filter(badge => badge.earned).map(badge => badge.days)).toEqual([3]);
  });

  it('keeps past badges after the current streak ends', () => {
    const days = Array.from({ length: 7 }, (_, index) => '2026-12-0' + (index + 1));
    const activity = warpath(localDate(11), days, []);
    expect(activity.streak).toBe(0);
    expect(activity.longest).toBe(7);
    expect(activity.milestones.map(badge => badge.earned)).toEqual([true, true, false, false]);
  });

  it('preserves days a student earned with an older version when they solve the same problem again', () => {
    const data = new Map([['nsec-battleground-v1', JSON.stringify({
      practice: { drafts: {}, accepted: { sum: { source: 'legacy', acceptedAt: localDate(5).valueOf() } } }
    })]]);
    const service = createArenaService({
      getItem: (key: string) => data.get(key),
      setItem: (key: string, value: string) => { data.set(key, value); }
    });
    service.recordPracticeAccepted('sum', { acceptedAt: Date.now(), points: 100 });
    expect(service.getProgress(undefined).activeDays).toContain('2026-12-05');
  });
});
