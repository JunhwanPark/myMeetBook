import test from 'node:test';
import assert from 'node:assert/strict';
import { monthDays, shiftMonth, meetingDateCounts, validMonth } from '../src/calendar.js';

test('calendar handles leap years, weekdays and padded weeks without timezone shifts', () => {
  assert.equal(monthDays('2024-02').filter(Boolean).length, 29);
  assert.equal(monthDays('2026-02').filter(Boolean).length, 28);
  const december = monthDays('2026-12');
  assert.equal(december[0], null); assert.equal(december[1], null);
  assert.deepEqual(december[2], { day: 1, date: '2026-12-01' });
  assert.equal(december.length % 7, 0);
});
test('month navigation crosses year boundaries and rejects malformed months', () => {
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2027-01', -1), '2026-12');
  assert.equal(validMonth('2026-13'), false);
  assert.throws(() => monthDays('2026-99'));
});
test('only known valid dates are marked and multiple meetings share one date count', () => {
  const counts = meetingDateCounts([{ date: '2026-12-15' }, { date: '2026-12-15' }, { date: '' }, { date: '2026-02-31' }]);
  assert.equal(counts.size, 1); assert.equal(counts.get('2026-12-15'), 2);
});
