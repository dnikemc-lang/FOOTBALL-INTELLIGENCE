import {
  computeMatchPrediction,
  type EngineOutput,
  type RawH2HMatch,
  type RawTeamMatch,
  type SeasonTeamStatsInput,
} from '../src/engine/poisson';
import {
  getParisDateKey,
  isMatchReleasedForDay,
  shiftDateKey as shiftDateKeyShared,
} from '../src/engine/releasePolicy';
import type {
  AiAnalysis,
  CompetitionType,
  Fixture,
  FixtureStateCategory,
  Prediction,
  PrematchResearchDossier,
  PrematchResearchSummary,
  Team,
} from '../src/types/football';
import {
  getCalibrationForMatch,
  getLessonsForTeamsAndLeague,
  markLearningScanCompleted,
  recordExpertPrediction,
  verifyPendingWithFixtures,
} from './expertLearning';
import { generateMatchAiReport } from './geminiAnalyst';
import {
  buildBaselineDossier,
  getAdminResearchConsoleState,
  getPrematchDossier,
  getPrematchResearchSummary,
  markResearchCycleCompleted,
  recordResearchLog,
  refreshPrematchResearch,
} from './prematchResearch';

export interface EspnLeagueMeta {
  espnSlug: string;
  competitionId: string;
  apiLeagueId: number;
  name: string;
  country: string;
  type: CompetitionType;
  logo: string;
  priority: number;
}

export const ESPN_LEAGUE_MAP: EspnLeagueMeta[] = [
  {
    espnSlug: 'eng.1',
    competitionId: 'league-39',
    apiLeagueId: 39,
    name: 'Premier League',
    country: 'Angleterre',
    type: 'League',
    logo: 'https://media.api-sports.io/football/leagues/39.png',
    priority: 1,
  },
  {
    espnSlug: 'fra.1',
    competitionId: 'league-61',
    apiLeagueId: 61,
    name: 'Ligue 1',
    country: 'France',
    type: 'League',
    logo: 'https://media.api-sports.io/football/leagues/61.png',
    priority: 2,
  },
  {
    espnSlug: 'uefa.champions',
    competitionId: 'league-2',
    apiLeagueId: 2,
    name: 'UEFA Champions League',
    country: 'Europe',
    type: 'Cup',
    logo: 'https://media.api-sports.io/football/leagues/2.png',
    priority: 3,
  },
  {
    espnSlug: 'esp.1',
    competitionId: 'league-140',
    apiLeagueId: 140,
    name: 'La Liga',
    country: 'Espagne',
    type: 'League',
    logo: 'https://media.api-sports.io/football/leagues/140.png',
    priority: 4,
  },
  {
    espnSlug: 'ita.1',
    competitionId: 'league-135',
    apiLeagueId: 135,
    name: 'Serie A',
    country: 'Italie',
    type: 'League',
    logo: 'https://media.api-sports.io/football/leagues/135.png',
    priority: 5,
  },
  {
    espnSlug: 'ger.1',
    competitionId: 'league-78',
    apiLeagueId: 78,
    name: 'Bundesliga',
    country: 'Allemagne',
    type: 'League',
    logo: 'https://media.api-sports.io/football/leagues/78.png',
    priority: 6,
  },
  {
    espnSlug: 'uefa.europa',
    competitionId: 'league-3',
    apiLeagueId: 3,
    name: 'UEFA Europa League',
    country: 'Europe',
    type: 'Cup',
    logo: 'https://media.api-sports.io/football/leagues/3.png',
    priority: 7,
  },
  {
    espnSlug: 'uefa.europa.conf',
    competitionId: 'league-848',
    apiLeagueId: 848,
    name: 'UEFA Europa Conference League',
    country: 'Europe',
    type: 'Cup',
    logo: 'https://media.api-sports.io/football/leagues/848.png',
    priority: 8,
  },
  {
    espnSlug: 'por.1',
    competitionId: 'league-94',
    apiLeagueId: 94,
    name: 'Primeira Liga',
    country: 'Portugal',
    type: 'League',
    logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/14.png',
    priority: 9,
  },
  {
    espnSlug: 'ned.1',
    competitionId: 'league-88',
    apiLeagueId: 88,
    name: 'Eredivisie',
    country: 'Pays-Bas',
    type: 'League',
    logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/11.png',
    priority: 10,
  },
  {
    espnSlug: 'tur.1',
    competitionId: 'league-203',
    apiLeagueId: 203,
    name: 'Süper Lig',
    country: 'Turquie',
    type: 'League',
    logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/18.png',
    priority: 11,
  },
  {
    espnSlug: 'esp.2',
    competitionId: 'league-141',
    apiLeagueId: 141,
    name: 'LaLiga 2',
    country: 'Espagne',
    type: 'League',
    logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/107.png',
    priority: 12,
  },
  {
    espnSlug: 'ksa.1',
    competitionId: 'league-307',
    apiLeagueId: 307,
    name: 'Saudi Pro League',
    country: 'Arabie saoudite',
    type: 'League',
    logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/2488.png',
    priority: 13,
  },
];

const LEAGUE_BY_COMP_ID = new Map(
  ESPN_LEAGUE_MAP.map((l) => [l.competitionId, l])
);

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

const scoreboardCache = new Map<string, CacheEntry<Fixture[]>>();
const summaryCache = new Map<string, CacheEntry<EspnSummaryRaw>>();
const standingsCache = new Map<
  string,
  CacheEntry<Map<number, { team: Team; seasonStats: SeasonTeamStatsInput }>>
>();
const engineCache = new Map<string, CacheEntry<EngineOutput>>();
const aiCache = new Map<string, AiAnalysis>();
const aiInflight = new Map<string, Promise<AiAnalysis>>();
const fixtureLookup = new Map<string, { fixture: Fixture; espnSlug: string }>();

interface EspnCompetitorRaw {
  id?: string;
  homeAway?: 'home' | 'away';
  score?: string;
  team?: {
    id?: string;
    displayName?: string;
    shortDisplayName?: string;
    abbreviation?: string;
    logo?: string;
  };
  records?: Array<{ summary?: string }>;
  form?: string;
}

interface EspnEventRaw {
  id: string;
  date: string;
  season?: { year?: number };
  status?: {
    displayClock?: string;
    type?: {
      name?: string;
      state?: 'pre' | 'in' | 'post';
      completed?: boolean;
      shortDetail?: string;
      description?: string;
    };
  };
  competitions?: Array<{
    venue?: { fullName?: string };
    competitors?: EspnCompetitorRaw[];
  }>;
}

interface EspnScoreboardRaw {
  events?: EspnEventRaw[];
}

interface EspnSummaryRaw {
  lastFiveGames?: Array<{
    team?: { id?: string; displayName?: string };
    events?: Array<{
      id?: string;
      gameDate?: string;
      homeTeamId?: string;
      awayTeamId?: string;
      homeTeamScore?: string;
      awayTeamScore?: string;
      opponent?: { id?: string; displayName?: string };
    }>;
  }>;
  seasonseries?: Array<{
    events?: Array<{
      id?: string;
      date?: string;
      statusType?: { completed?: boolean };
      competitors?: Array<{
        homeAway?: 'home' | 'away';
        score?: string;
        team?: { id?: string; displayName?: string };
      }>;
    }>;
  }>;
  news?: {
    articles?: Array<{
      headline?: string;
      description?: string;
    }>;
  };
  pickcenter?: Array<{
    provider?: { name?: string };
    details?: string;
    overUnder?: number;
    homeTeamOdds?: { moneyLine?: number; favorite?: boolean };
    awayTeamOdds?: { moneyLine?: number; favorite?: boolean };
  }>;
}

interface EspnStandingsRaw {
  children?: Array<{
    standings?: {
      entries?: Array<{
        team?: {
          id?: string;
          displayName?: string;
          abbreviation?: string;
          logos?: Array<{ href?: string }>;
        };
        stats?: Array<{
          name?: string;
          value?: number;
        }>;
      }>;
    };
  }>;
}

function toParisDateKey(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Paris',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

function toSlug(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

function mapEspnStatus(ev: EspnEventRaw): {
  statusShort: string;
  statusLong: string;
  elapsed: number | null;
  stateCategory: FixtureStateCategory;
} {
  const type = ev.status?.type;
  const name = (type?.name ?? '').toUpperCase();
  const state = type?.state ?? 'pre';

  if (name.includes('POSTPONED') || name.includes('SUSPENDED')) {
    return {
      statusShort: 'PST',
      statusLong: type?.description ?? 'Reporté',
      elapsed: null,
      stateCategory: 'postponed',
    };
  }
  if (name.includes('CANCELED') || name.includes('CANCELLED')) {
    return {
      statusShort: 'CANC',
      statusLong: type?.description ?? 'Annulé',
      elapsed: null,
      stateCategory: 'cancelled',
    };
  }
  if (state === 'in') {
    const clockNum = parseInt(ev.status?.displayClock ?? '', 10);
    return {
      statusShort: name.includes('HALFTIME') ? 'HT' : 'LIVE',
      statusLong: type?.shortDetail ?? 'En direct',
      elapsed: Number.isFinite(clockNum) ? clockNum : null,
      stateCategory: 'live',
    };
  }
  if (state === 'post' || type?.completed) {
    return {
      statusShort: 'FT',
      statusLong: type?.description ?? 'Terminé',
      elapsed: 90,
      stateCategory: 'finished',
    };
  }
  return {
    statusShort: 'NS',
    statusLong: type?.description ?? 'Programmé',
    elapsed: null,
    stateCategory: 'scheduled',
  };
}

function parseIntSafe(val: string | undefined): number | null {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n) : null;
}

async function fetchJsonWithTimeout<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} on ${url}`);
  }
  return (await res.json()) as T;
}

async function fetchLeagueDateFixtures(
  league: EspnLeagueMeta,
  dateKey: string
): Promise<Fixture[]> {
  const compactDate = dateKey.replace(/-/g, '');
  const url = `https://site.web.api.espn.com/apis/site/v2/sports/soccer/${league.espnSlug}/scoreboard?dates=${compactDate}`;
  const raw = await fetchJsonWithTimeout<EspnScoreboardRaw>(url);
  const events = raw.events ?? [];
  const nowIso = new Date().toISOString();
  const list: Fixture[] = [];

  for (const ev of events) {
    const comp = ev.competitions?.[0];
    const competitors = comp?.competitors ?? [];
    const home =
      competitors.find((c) => c.homeAway === 'home') ?? competitors[0];
    const away =
      competitors.find((c) => c.homeAway === 'away') ?? competitors[1];
    if (!home?.team || !away?.team) continue;

    const homeId = Number(home.team.id) || 0;
    const awayId = Number(away.team.id) || 0;
    const homeName = home.team.displayName ?? home.team.shortDisplayName ?? 'Équipe Domicile';
    const awayName = away.team.displayName ?? away.team.shortDisplayName ?? 'Équipe Extérieur';
    const statusInfo = mapEspnStatus(ev);
    const hasStarted =
      statusInfo.stateCategory === 'live' ||
      statusInfo.stateCategory === 'finished';

    const fixture: Fixture = {
      id: `espn-${ev.id}`,
      apiFixtureId: Number(ev.id) || 0,
      slug: toSlug(`${homeName}-vs-${awayName}-${ev.id}`),
      competitionId: league.competitionId,
      competitionName: league.name,
      competitionLogo: league.logo,
      season: ev.season?.year ?? new Date().getFullYear(),
      round: '',
      kickoffIso: ev.date,
      dateKey: toParisDateKey(ev.date),
      statusShort: statusInfo.statusShort,
      statusLong: statusInfo.statusLong,
      elapsed: statusInfo.elapsed,
      stateCategory: statusInfo.stateCategory,
      homeTeamId: `${league.competitionId}-espn-${homeId}`,
      homeTeamName: homeName,
      homeTeamLogo: home.team.logo ?? '',
      awayTeamId: `${league.competitionId}-espn-${awayId}`,
      awayTeamName: awayName,
      awayTeamLogo: away.team.logo ?? '',
      venue: comp?.venue?.fullName ?? '',
      goalsHome: hasStarted ? parseIntSafe(home.score) : null,
      goalsAway: hasStarted ? parseIntSafe(away.score) : null,
      halftimeHome: null,
      halftimeAway: null,
      hasPrediction: false,
      hasAnalysis: false,
      isPublic: true,
      updatedAt: nowIso,
    };

    fixtureLookup.set(fixture.id, { fixture, espnSlug: league.espnSlug });
    fixtureLookup.set(fixture.slug, { fixture, espnSlug: league.espnSlug });
    list.push(fixture);
  }

  return list;
}

export async function fetchEspnDateFixtures(
  dateKey: string
): Promise<Fixture[]> {
  const cached = scoreboardCache.get(dateKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const results = await Promise.allSettled(
    ESPN_LEAGUE_MAP.map((league) => fetchLeagueDateFixtures(league, dateKey))
  );

  const combined: Fixture[] = [];
  for (const res of results) {
    if (res.status === 'fulfilled') {
      combined.push(...res.value);
    }
  }

  combined.sort((a, b) => {
    const pA = LEAGUE_BY_COMP_ID.get(a.competitionId)?.priority ?? 99;
    const pB = LEAGUE_BY_COMP_ID.get(b.competitionId)?.priority ?? 99;
    if (pA !== pB) return pA - pB;
    return a.kickoffIso.localeCompare(b.kickoffIso);
  });

  const todayParis = toParisDateKey(new Date().toISOString());
  const ttlMs = dateKey === todayParis ? 60 * 1000 : 5 * 60 * 1000;
  scoreboardCache.set(dateKey, {
    expiresAt: Date.now() + ttlMs,
    value: combined,
  });

  return combined;
}

async function fetchLeagueStandingsMap(
  league: EspnLeagueMeta
): Promise<Map<number, { team: Team; seasonStats: SeasonTeamStatsInput }>> {
  const cached = standingsCache.get(league.espnSlug);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const map = new Map<
    number,
    { team: Team; seasonStats: SeasonTeamStatsInput }
  >();
  try {
    const url = `https://site.web.api.espn.com/apis/v2/sports/soccer/${league.espnSlug}/standings`;
    const raw = await fetchJsonWithTimeout<EspnStandingsRaw>(url);
    const entries = raw.children?.[0]?.standings?.entries ?? [];
    const nowIso = new Date().toISOString();

    for (const entry of entries) {
      const apiTeamId = Number(entry.team?.id);
      if (!apiTeamId) continue;
      const getStat = (name: string) =>
        entry.stats?.find((s) => s.name === name)?.value ?? 0;

      const played = getStat('gamesPlayed');
      const wins = getStat('wins');
      const draws = getStat('ties');
      const losses = getStat('losses');
      const points = getStat('points');
      const rank = getStat('rank');
      const goalDiff = getStat('pointDifferential');
      const goalsFor = getStat('pointsFor');
      const goalsAgainst = getStat('pointsAgainst');

      const team: Team = {
        id: `${league.competitionId}-espn-${apiTeamId}`,
        apiTeamId,
        name: entry.team?.displayName ?? 'Club',
        code: entry.team?.abbreviation ?? '',
        logo: entry.team?.logos?.[0]?.href ?? '',
        competitionId: league.competitionId,
        leagueRank: rank > 0 ? rank : undefined,
        points,
        played,
        wins,
        draws,
        losses,
        goalsFor,
        goalsAgainst,
        goalDiff,
        isPublic: true,
        updatedAt: nowIso,
      };

      const seasonStats: SeasonTeamStatsInput = {
        played,
        homePlayed: Math.ceil(played / 2),
        awayPlayed: Math.floor(played / 2),
        goalsFor,
        homeGoalsFor: Math.round(goalsFor * 0.55),
        awayGoalsFor: Math.round(goalsFor * 0.45),
        goalsAgainst,
        homeGoalsAgainst: Math.round(goalsAgainst * 0.45),
        awayGoalsAgainst: Math.round(goalsAgainst * 0.55),
      };

      map.set(apiTeamId, { team, seasonStats });
    }
  } catch {
    // Standings optional for Cups or off-season
  }

  standingsCache.set(league.espnSlug, {
    expiresAt: Date.now() + 15 * 60 * 1000,
    value: map,
  });
  return map;
}

async function fetchEspnSummary(
  espnSlug: string,
  eventId: number
): Promise<EspnSummaryRaw> {
  const key = `${espnSlug}:${eventId}`;
  const cached = summaryCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const url = `https://site.web.api.espn.com/apis/site/v2/sports/soccer/${espnSlug}/summary?event=${eventId}`;
  const raw = await fetchJsonWithTimeout<EspnSummaryRaw>(url);
  summaryCache.set(key, {
    expiresAt: Date.now() + 15 * 60 * 1000,
    value: raw,
  });
  return raw;
}

function parseLastFiveForTeam(
  summary: EspnSummaryRaw,
  targetTeamId: number,
  targetTeamName: string
): RawTeamMatch[] {
  const block = (summary.lastFiveGames ?? []).find(
    (b) => Number(b.team?.id) === targetTeamId
  );
  if (!block?.events) return [];

  return block.events
    .map((ev): RawTeamMatch | null => {
      const hId = Number(ev.homeTeamId);
      const aId = Number(ev.awayTeamId);
      const gH = parseIntSafe(ev.homeTeamScore);
      const gA = parseIntSafe(ev.awayTeamScore);
      if (!hId || !aId || gH === null || gA === null) return null;

      const oppName = ev.opponent?.displayName ?? 'Adversaire';
      return {
        fixtureId: Number(ev.id) || 0,
        dateIso: ev.gameDate ?? new Date().toISOString(),
        homeTeamId: hId,
        awayTeamId: aId,
        homeTeamName: hId === targetTeamId ? targetTeamName : oppName,
        awayTeamName: aId === targetTeamId ? targetTeamName : oppName,
        goalsHome: gH,
        goalsAway: gA,
        statusShort: 'FT',
      };
    })
    .filter((m): m is RawTeamMatch => m !== null);
}

function parseH2H(summary: EspnSummaryRaw): RawH2HMatch[] {
  const seriesEvents = summary.seasonseries?.[0]?.events ?? [];
  const list: RawH2HMatch[] = [];

  for (const ev of seriesEvents) {
    if (!ev.statusType?.completed) continue;
    const comps = ev.competitors ?? [];
    const home = comps.find((c) => c.homeAway === 'home');
    const away = comps.find((c) => c.homeAway === 'away');
    if (!home || !away) continue;

    const gH = parseIntSafe(home.score);
    const gA = parseIntSafe(away.score);
    if (gH === null || gA === null) continue;

    list.push({
      dateIso: ev.date ?? new Date().toISOString(),
      homeTeamId: Number(home.team?.id) || 0,
      awayTeamId: Number(away.team?.id) || 0,
      homeTeamName: home.team?.displayName ?? 'Domicile',
      awayTeamName: away.team?.displayName ?? 'Extérieur',
      goalsHome: gH,
      goalsAway: gA,
      statusShort: 'FT',
    });
  }

  return list;
}

export async function computeEspnEngineForFixture(
  fixture: Fixture,
  espnSlug: string
): Promise<EngineOutput> {
  const cached = engineCache.get(fixture.id);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const leagueMeta = LEAGUE_BY_COMP_ID.get(fixture.competitionId);
  const homeApiId = Number(fixture.homeTeamId.match(/(\d+)$/)?.[1]) || 0;
  const awayApiId = Number(fixture.awayTeamId.match(/(\d+)$/)?.[1]) || 0;

  const [summary, standingsMap] = await Promise.all([
    fetchEspnSummary(espnSlug, fixture.apiFixtureId),
    leagueMeta
      ? fetchLeagueStandingsMap(leagueMeta)
      : Promise.resolve(new Map()),
  ]);

  const homeRecent = parseLastFiveForTeam(
    summary,
    homeApiId,
    fixture.homeTeamName
  );
  const awayRecent = parseLastFiveForTeam(
    summary,
    awayApiId,
    fixture.awayTeamName
  );
  const h2hMatches = parseH2H(summary);

  const homeStanding = standingsMap.get(homeApiId);
  const awayStanding = standingsMap.get(awayApiId);
  const calibration = getCalibrationForMatch(
    fixture.competitionId,
    fixture.homeTeamName,
    fixture.awayTeamName
  );

  const engine = computeMatchPrediction({
    fixtureId: fixture.id,
    competitionId: fixture.competitionId,
    competitionName: fixture.competitionName,
    competitionType: leagueMeta?.type ?? 'League',
    kickoffIso: fixture.kickoffIso,
    homeTeamId: fixture.homeTeamId,
    homeApiTeamId: homeApiId,
    homeTeamName: fixture.homeTeamName,
    awayTeamId: fixture.awayTeamId,
    awayApiTeamId: awayApiId,
    awayTeamName: fixture.awayTeamName,
    homeRecentMatches: homeRecent,
    awayRecentMatches: awayRecent,
    h2hMatches,
    homeSeasonStats: homeStanding?.seasonStats,
    awaySeasonStats: awayStanding?.seasonStats,
    homeRank: homeStanding?.team.leagueRank,
    awayRank: awayStanding?.team.leagueRank,
    homePoints: homeStanding?.team.points,
    awayPoints: awayStanding?.team.points,
    playedMatches: homeStanding?.team.played,
    totalTeamsInLeague: standingsMap.size || undefined,
    calibration,
    injuriesHome: [],
    injuriesAway: [],
    injuriesKnown: false,
    createdByUid: 'expert-poisson-engine',
  });

  // Record pre-match prediction ONLY for D-day matches (never lock future predictions early)
  const todayParis = getParisDateKey();
  if (isMatchReleasedForDay(fixture.dateKey, todayParis, fixture.stateCategory)) {
    recordExpertPrediction(fixture, engine.prediction);
  }

  engineCache.set(fixture.id, {
    expiresAt: Date.now() + 15 * 60 * 1000,
    value: engine,
  });

  return engine;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let idx = 0;
  async function next() {
    while (idx < items.length) {
      const current = idx++;
      results[current] = await worker(items[current]);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => next())
  );
  return results;
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  return shiftDateKeyShared(dateKey, deltaDays);
}

function extractEspnNews(summary: EspnSummaryRaw): string[] {
  return (summary.news?.articles ?? [])
    .slice(0, 5)
    .map((a) => [a.headline, a.description].filter(Boolean).join(' — '))
    .filter(Boolean);
}

function extractEspnOdds(summary: EspnSummaryRaw): string[] {
  return (summary.pickcenter ?? [])
    .slice(0, 3)
    .map((p) => {
      const parts: string[] = [];
      if (p.provider?.name) parts.push(p.provider.name);
      if (p.details) parts.push(`Ligne: ${p.details}`);
      if (typeof p.overUnder === 'number') parts.push(`O/U: ${p.overUnder}`);
      return parts.join(' | ');
    })
    .filter(Boolean);
}

export async function getPublicCalendarData(dateKey: string): Promise<{
  dateKey: string;
  todayParis: string;
  isFutureDay: boolean;
  fixtures: Fixture[];
  predictions: Prediction[];
  dayCounts: Record<string, number>;
  researchByFixture: Record<string, PrematchResearchDossier>;
  researchSummary: PrematchResearchSummary;
}> {
  const todayParis = getParisDateKey();
  const stripDates = [-2, -1, 0, 1, 2, 3, 4].map((d) =>
    shiftDateKey(dateKey, d)
  );

  const dayFixtureLists = await Promise.all(
    stripDates.map(async (dk) => ({
      dk,
      list: await fetchEspnDateFixtures(dk).catch(() => [] as Fixture[]),
    }))
  );

  const dayCounts: Record<string, number> = {};
  let activeFixtures: Fixture[] = [];
  for (const { dk, list } of dayFixtureLists) {
    dayCounts[dk] = list.length;
    if (dk === dateKey) activeFixtures = list;
  }

  const releasedFixtures = activeFixtures.filter((f) =>
    isMatchReleasedForDay(f.dateKey, todayParis, f.stateCategory)
  );
  const embargoedFixtures = activeFixtures.filter(
    (f) => !isMatchReleasedForDay(f.dateKey, todayParis, f.stateCategory)
  );

  // Compute Poisson predictions strictly for D-day & past/live/finished fixtures ONLY
  const releasedEngineMap = new Map<string, EngineOutput>();
  await mapWithConcurrency(releasedFixtures, 6, async (f) => {
    const meta = LEAGUE_BY_COMP_ID.get(f.competitionId);
    if (!meta) return null;
    try {
      const out = await computeEspnEngineForFixture(f, meta.espnSlug);
      releasedEngineMap.set(f.id, out);
      return out;
    } catch {
      return null;
    }
  });

  // For embargoed future fixtures, expose ONLY factual pre-match research dossiers (NO prediction!)
  const researchByFixture: Record<string, PrematchResearchDossier> = {};
  for (const f of embargoedFixtures) {
    const existing = getPrematchDossier(f.id);
    if (existing) {
      researchByFixture[f.id] = existing;
    } else {
      researchByFixture[f.id] = buildBaselineDossier(f);
    }
  }

  const predictions: Prediction[] = [];
  const enrichedFixtures = activeFixtures.map((f) => {
    if (!isMatchReleasedForDay(f.dateKey, todayParis, f.stateCategory)) {
      return {
        ...f,
        hasPrediction: false,
        hasAnalysis: false,
      };
    }
    const out = releasedEngineMap.get(f.id);
    if (!out) return f;
    predictions.push(out.prediction);
    return {
      ...f,
      hasPrediction: out.prediction.status === 'published',
      hasAnalysis: aiCache.has(f.id),
    };
  });

  return {
    dateKey,
    todayParis,
    isFutureDay: dateKey > todayParis,
    fixtures: enrichedFixtures,
    predictions,
    dayCounts,
    researchByFixture,
    researchSummary: getPrematchResearchSummary(todayParis),
  };
}

export async function getPublicMatchDetail(idOrSlug: string) {
  let entry = fixtureLookup.get(idOrSlug);
  const todayParis = getParisDateKey();

  if (!entry) {
    const probeDates = [0, 1, -1, 2, 3, 4].map((d) =>
      shiftDateKey(todayParis, d)
    );
    for (const dk of probeDates) {
      await fetchEspnDateFixtures(dk);
      entry = fixtureLookup.get(idOrSlug);
      if (entry) break;
    }
  }

  if (!entry) return null;

  const { fixture, espnSlug } = entry;
  const leagueMeta = LEAGUE_BY_COMP_ID.get(fixture.competitionId);
  const released = isMatchReleasedForDay(
    fixture.dateKey,
    todayParis,
    fixture.stateCategory
  );
  const homeApiId = Number(fixture.homeTeamId.match(/(\d+)$/)?.[1]) || 0;
  const awayApiId = Number(fixture.awayTeamId.match(/(\d+)$/)?.[1]) || 0;

  // STRICT D-DAY EMBARGO: Never expose prediction, probabilities, or verdict before D-day!
  if (!released) {
    const [standingsMap, summary] = await Promise.all([
      leagueMeta
        ? fetchLeagueStandingsMap(leagueMeta)
        : Promise.resolve(new Map()),
      fetchEspnSummary(espnSlug, fixture.apiFixtureId).catch(
        () => ({} as EspnSummaryRaw)
      ),
    ]);
    const espnNews = extractEspnNews(summary);
    const espnOdds = extractEspnOdds(summary);
    const existingDossier = getPrematchDossier(fixture.id);
    const prematchResearch =
      existingDossier ?? buildBaselineDossier(fixture, espnNews, espnOdds);

    return {
      embargoed: true,
      todayParis,
      releaseDateKey: fixture.dateKey,
      fixture: {
        ...fixture,
        hasPrediction: false,
        hasAnalysis: false,
      },
      homeTeam: standingsMap.get(homeApiId)?.team ?? null,
      awayTeam: standingsMap.get(awayApiId)?.team ?? null,
      homeForm: null,
      awayForm: null,
      h2h: null,
      matchStats: null,
      prediction: null,
      aiAnalysis: null,
      prematchResearch,
      result: null,
      audit: null,
    };
  }

  const [engine, standingsMap] = await Promise.all([
    computeEspnEngineForFixture(fixture, espnSlug),
    leagueMeta
      ? fetchLeagueStandingsMap(leagueMeta)
      : Promise.resolve(new Map()),
  ]);

  const aiAnalysis = aiCache.get(fixture.id) ?? null;
  const prematchResearch = getPrematchDossier(fixture.id);

  return {
    embargoed: false,
    todayParis,
    releaseDateKey: fixture.dateKey,
    fixture: {
      ...fixture,
      hasPrediction: engine.prediction.status === 'published',
      hasAnalysis: Boolean(aiAnalysis),
    },
    homeTeam: standingsMap.get(homeApiId)?.team ?? null,
    awayTeam: standingsMap.get(awayApiId)?.team ?? null,
    homeForm: engine.homeForm,
    awayForm: engine.awayForm,
    h2h: engine.h2h,
    matchStats: engine.matchStats,
    prediction: engine.prediction,
    aiAnalysis,
    prematchResearch,
    result: null,
    audit: null,
  };
}

export async function getAdminResearchMatches(dateKey: string): Promise<
  Array<{
    fixture: Fixture;
    dossier: PrematchResearchDossier | null;
  }>
> {
  const list = await fetchEspnDateFixtures(dateKey);
  return list.map((fixture) => ({
    fixture,
    dossier: getPrematchDossier(fixture.id),
  }));
}

export async function refreshPublicMatchResearch(
  fixtureId: string,
  options?: { bypassCooldown?: boolean; forceGemini?: boolean }
): Promise<PrematchResearchDossier> {
  let entry = fixtureLookup.get(fixtureId);
  const todayParis = getParisDateKey();
  if (!entry) {
    for (const delta of [1, 2, 3, 4, 0]) {
      await fetchEspnDateFixtures(shiftDateKey(todayParis, delta));
      entry = fixtureLookup.get(fixtureId);
      if (entry) break;
    }
  }
  if (!entry) {
    throw new Error('Rencontre introuvable dans la veille active.');
  }

  const espnStart = Date.now();
  let espnHttpStatus = 200;
  const summary = await fetchEspnSummary(
    entry.espnSlug,
    entry.fixture.apiFixtureId
  ).catch(() => {
    espnHttpStatus = 502;
    return {} as EspnSummaryRaw;
  });

  return refreshPrematchResearch({
    fixture: entry.fixture,
    espnNews: extractEspnNews(summary),
    espnOddsSummary: extractEspnOdds(summary),
    espnDurationMs: Date.now() - espnStart,
    espnHttpStatus,
    force: true,
    bypassCooldown: options?.bypassCooldown ?? false,
    forceGemini: options?.forceGemini ?? false,
  });
}

export async function generateOrGetPublicAiAnalysis(
  fixtureId: string
): Promise<AiAnalysis> {
  const existing = aiCache.get(fixtureId);
  if (existing) return existing;

  const inflight = aiInflight.get(fixtureId);
  if (inflight) return inflight;

  const promise = (async () => {
    const bundle = await getPublicMatchDetail(fixtureId);
    if (!bundle) {
      throw new Error('Rencontre introuvable dans le calendrier actif.');
    }
    if (bundle.embargoed) {
      throw new Error(
        `Verrou Jour J actif : l'analyse experte de ${bundle.fixture.homeTeamName} vs ${bundle.fixture.awayTeamName} sera publiée le ${bundle.fixture.dateKey}. La veille en temps réel est disponible dès maintenant.`
      );
    }
    const entry = fixtureLookup.get(bundle.fixture.id);
    if (!entry) {
      throw new Error('Métadonnées de ligue introuvables pour ce match.');
    }
    const engine = await computeEspnEngineForFixture(
      bundle.fixture,
      entry.espnSlug
    );
    if (engine.prediction.status !== 'published') {
      throw new Error(
        'Données statistiques insuffisantes pour générer une interprétation IA fiable.'
      );
    }
    const leagueMeta = LEAGUE_BY_COMP_ID.get(bundle.fixture.competitionId);
    const [summary, standingsMap] = await Promise.all([
      fetchEspnSummary(entry.espnSlug, bundle.fixture.apiFixtureId).catch(
        () => ({} as EspnSummaryRaw)
      ),
      leagueMeta
        ? fetchLeagueStandingsMap(leagueMeta)
        : Promise.resolve(new Map()),
    ]);
    const homeApiId = Number(bundle.fixture.homeTeamId.match(/(\d+)$/)?.[1]) || 0;
    const awayApiId = Number(bundle.fixture.awayTeamId.match(/(\d+)$/)?.[1]) || 0;

    const espnNews = extractEspnNews(summary);
    const espnOddsSummary = extractEspnOdds(summary);
    const pastLessons = getLessonsForTeamsAndLeague(
      bundle.fixture.competitionId,
      bundle.fixture.homeTeamName,
      bundle.fixture.awayTeamName
    );
    const prematch = getPrematchDossier(bundle.fixture.id);
    const prematchNotes = prematch
      ? [
          `Veille accumulée (${prematch.scanCount} rafraîchissement(s), ${prematch.sourcesCheckedCount} source(s) web).`,
          `Actualités clubs : ${prematch.clubNewsSummary}`,
          `Effectif / blessures : ${prematch.injuriesAndAbsences}`,
          `Polémiques : ${prematch.controversiesWatch}`,
          `Tendances publiques : ${prematch.publicConsensusSummary}`,
        ]
      : [];

    const report = await generateMatchAiReport(bundle.fixture, engine, {
      homeRank: standingsMap.get(homeApiId)?.team.leagueRank,
      awayRank: standingsMap.get(awayApiId)?.team.leagueRank,
      homePoints: standingsMap.get(homeApiId)?.team.points,
      awayPoints: standingsMap.get(awayApiId)?.team.points,
      espnNews,
      espnOddsSummary,
      pastLessons,
      prematchNotes,
    });
    aiCache.set(bundle.fixture.id, report);
    return report;
  })();

  aiInflight.set(fixtureId, promise);
  try {
    return await promise;
  } finally {
    aiInflight.delete(fixtureId);
  }
}

export async function runBackgroundLearningCycle(): Promise<{
  fixturesScanned: number;
  verifiedCount: number;
  researchedCount: number;
}> {
  const today = getParisDateKey();
  const yesterday = shiftDateKey(today, -1);
  const tomorrow = shiftDateKey(today, 1);

  const [yesterdayList, todayList, tomorrowList] = await Promise.all([
    fetchEspnDateFixtures(yesterday).catch(() => [] as Fixture[]),
    fetchEspnDateFixtures(today).catch(() => [] as Fixture[]),
    fetchEspnDateFixtures(tomorrow).catch(() => [] as Fixture[]),
  ]);

  const allFixtures = [...yesterdayList, ...todayList, ...tomorrowList];

  // 1. Verify finished matches against locked D-day pre-match predictions
  const verifiedCount = verifyPendingWithFixtures(allFixtures);

  // 2. Compute & lock pre-match predictions ONLY for TODAY's D-day matches
  const todayScheduled = todayList
    .filter((f) => f.stateCategory === 'scheduled')
    .slice(0, 25);

  await mapWithConcurrency(todayScheduled, 4, async (f) => {
    const meta = LEAGUE_BY_COMP_ID.get(f.competitionId);
    if (!meta) return null;
    try {
      return await computeEspnEngineForFixture(f, meta.espnSlug);
    } catch {
      return null;
    }
  });

  // 3. 24/7 Live Pre-Match Research for ALL tomorrow's embargoed matches (fair rotation: unscanned & oldest first)
  const tomorrowScheduled = tomorrowList.filter(
    (f) => f.stateCategory === 'scheduled'
  );
  recordResearchLog({
    dateKey: tomorrow,
    stage: 'cycle_start',
    engine: 'system',
    status: 'running',
    message: `Cycle veille 24/7 démarré : ${tomorrowScheduled.length} match(s) de demain (${tomorrow}) en surveillance.`,
  });

  const tomorrowTargets = [...tomorrowScheduled]
    .sort((a, b) => {
      const da = getPrematchDossier(a.id);
      const db = getPrematchDossier(b.id);
      const sa = da?.scanCount ?? 0;
      const sb = db?.scanCount ?? 0;
      if (sa !== sb) return sa - sb;
      return (da?.lastRefreshedAt ?? '').localeCompare(
        db?.lastRefreshedAt ?? ''
      );
    })
    .slice(0, 8);

  let researchedCount = 0;
  for (const f of tomorrowTargets) {
    const meta = LEAGUE_BY_COMP_ID.get(f.competitionId);
    if (!meta) continue;
    try {
      const espnStart = Date.now();
      let espnHttpStatus = 200;
      const summary = await fetchEspnSummary(meta.espnSlug, f.apiFixtureId).catch(
        () => {
          espnHttpStatus = 502;
          return {} as EspnSummaryRaw;
        }
      );
      await refreshPrematchResearch({
        fixture: f,
        espnNews: extractEspnNews(summary),
        espnOddsSummary: extractEspnOdds(summary),
        espnDurationMs: Date.now() - espnStart,
        espnHttpStatus,
        force: false,
      });
      researchedCount += 1;
    } catch {
      // Quiet retry on next cycle
    }
  }

  markLearningScanCompleted();
  markResearchCycleCompleted();
  recordResearchLog({
    dateKey: tomorrow,
    stage: 'cycle_end',
    engine: 'system',
    status: 'ok',
    message: `Cycle veille 24/7 terminé : ${researchedCount}/${tomorrowScheduled.length} match(s) de demain actualisé(s), ${verifiedCount} résultat(s) vérifié(s).`,
  });
  return {
    fixturesScanned: allFixtures.length,
    verifiedCount,
    researchedCount,
  };
}

export { getAdminResearchConsoleState, getPrematchResearchSummary };
