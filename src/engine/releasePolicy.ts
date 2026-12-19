import type { FixtureStateCategory } from '../types/football';

const PARIS_TZ = 'Europe/Paris';

/**
 * Returns the YYYY-MM-DD calendar date key in Europe/Paris timezone.
 */
export function getParisDateKey(now: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: PARIS_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/**
 * Shifts a YYYY-MM-DD date key by deltaDays using UTC noon to avoid DST edge cases.
 */
export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const d = new Date(`${dateKey}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

/**
 * Strict D-day publication policy:
 * - Live or finished matches are always released.
 * - Matches on today's Paris date (or earlier) are released.
 * - Future matches (matchDateKey > todayParis) remain strictly embargoed
 *   while the 24/7 research engine monitors news, injuries, and market moves.
 */
export function isMatchReleasedForDay(
  matchDateKey: string,
  todayParis: string = getParisDateKey(),
  stateCategory?: FixtureStateCategory
): boolean {
  if (stateCategory === 'live' || stateCategory === 'finished') {
    return true;
  }
  return matchDateKey <= todayParis;
}

export function getReleaseState(
  matchDateKey: string,
  todayParis: string = getParisDateKey(),
  stateCategory?: FixtureStateCategory
): 'released' | 'embargoed' {
  return isMatchReleasedForDay(matchDateKey, todayParis, stateCategory)
    ? 'released'
    : 'embargoed';
}

export function isFutureDateKey(
  dateKey: string,
  todayParis: string = getParisDateKey()
): boolean {
  return dateKey > todayParis;
}

/**
 * Returns the exact UTC timestamp corresponding to 00:00 Europe/Paris on matchDateKey.
 */
export function getParisMidnightUtcMs(matchDateKey: string): number {
  const [y, m, d] = matchDateKey.split('-').map(Number);
  if (!y || !m || !d) return Date.now();
  // Estimate offset at noon UTC of target day (handles CET +01 / CEST +02 accurately)
  const probe = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: PARIS_TZ,
      timeZoneName: 'shortOffset',
      hour: '2-digit',
    }).formatToParts(probe);
    const tzPart = parts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT+1';
    const match = tzPart.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
    if (match) {
      const sign = match[1] === '-' ? -1 : 1;
      const hours = Number(match[2]) || 0;
      const mins = Number(match[3]) || 0;
      const offsetMinutes = sign * (hours * 60 + mins);
      return Date.UTC(y, m - 1, d, 0, 0, 0) - offsetMinutes * 60 * 1000;
    }
  } catch {
    // Fallback to CET (+01:00)
  }
  return Date.UTC(y, m - 1, d, 0, 0, 0) - 60 * 60 * 1000;
}

/**
 * Computes a human-readable French countdown until D-day 00:00 Paris release.
 */
export function getCountdownToReleaseParis(
  matchDateKey: string,
  now: Date = new Date()
): { label: string; msRemaining: number } {
  const targetMs = getParisMidnightUtcMs(matchDateKey);
  const msRemaining = Math.max(0, targetMs - now.getTime());
  if (msRemaining === 0) {
    return { label: 'Publication imminente', msRemaining: 0 };
  }
  const totalMinutes = Math.ceil(msRemaining / (60 * 1000));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return {
      label: `Dans ${days} j ${hours} h`,
      msRemaining,
    };
  }
  if (hours > 0) {
    return {
      label: `Dans ${hours} h ${String(minutes).padStart(2, '0')} min`,
      msRemaining,
    };
  }
  return {
    label: `Dans ${minutes} min`,
    msRemaining,
  };
}

export function formatFrenchReleaseDate(matchDateKey: string): string {
  const d = new Date(`${matchDateKey}T12:00:00Z`);
  return d.toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}
