import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCountdownToReleaseParis,
  getReleaseState,
  isFutureDateKey,
  isMatchReleasedForDay,
  shiftDateKey,
} from './releasePolicy.ts';

test('isMatchReleasedForDay enforces strict D-day embargo for future matches', () => {
  const today = '2026-12-19';
  assert.equal(isMatchReleasedForDay('2026-12-18', today, 'finished'), true);
  assert.equal(isMatchReleasedForDay('2026-12-19', today, 'scheduled'), true);
  assert.equal(isMatchReleasedForDay('2026-12-20', today, 'scheduled'), false);
  assert.equal(isMatchReleasedForDay('2026-12-21', today, 'scheduled'), false);
  assert.equal(getReleaseState('2026-12-20', today, 'scheduled'), 'embargoed');
  assert.equal(getReleaseState('2026-12-19', today, 'scheduled'), 'released');
});

test('live and finished matches are always released even if dateKey differs', () => {
  const today = '2026-12-19';
  assert.equal(isMatchReleasedForDay('2026-12-20', today, 'live'), true);
  assert.equal(isMatchReleasedForDay('2026-12-20', today, 'finished'), true);
  assert.equal(isFutureDateKey('2026-12-20', today), true);
  assert.equal(isFutureDateKey('2026-12-19', today), false);
});

test('getCountdownToReleaseParis computes accurate CET/CEST release countdown', () => {
  // 2026-12-19 20:00 UTC = 2026-12-19 21:00 CET (Paris is UTC+1 in December) -> 3h to 2026-12-20 00:00 CET
  const nowWinter = new Date('2026-12-19T20:00:00Z');
  const cdWinter = getCountdownToReleaseParis('2026-12-20', nowWinter);
  assert.equal(cdWinter.label, 'Dans 3 h 00 min');
  assert.equal(cdWinter.msRemaining, 3 * 60 * 60 * 1000);

  // Already past release
  const after = new Date('2026-12-20T01:00:00Z');
  const cdAfter = getCountdownToReleaseParis('2026-12-20', after);
  assert.equal(cdAfter.msRemaining, 0);
});

test('shiftDateKey moves cleanly across month boundaries', () => {
  assert.equal(shiftDateKey('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftDateKey('2027-01-01', -1), '2026-12-31');
});
