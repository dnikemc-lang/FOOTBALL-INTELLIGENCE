import {
  computeMatchPrediction,
  type EngineOutput,
  type RawH2HMatch,
  type RawTeamMatch,
  type SeasonTeamStatsInput,
} from '../engine/poisson';
import {
  getParisDateKey,
  isMatchReleasedForDay,
} from '../engine/releasePolicy';
import type {
  CompetitionType,
  ExpertMemorySnapshot,
  Fixture,
  FixtureStateCategory,
  LeagueLearningStat,
  LearningRecord,
  Prediction,
  PrematchResearchDossier,
  PrematchResearchSummary,
  Team,
  TeamBiasStat,
} from '../types/football';

interface EspnLeagueMeta {
  espnSlug: string;
  competitionId: string;
  name: string;
  type: CompetitionType;
  logo: string;
  priority: number;
}

const ESPN_LEAGUES: EspnLeagueMeta[] = [
  {
    espnSlug: 'eng.1',
    competitionId: 'league-39',
    name: 'Premier League',
    type: 'League',
    logo: 'https://media.api-sports.io/football/leagues/39.png',
    priority: 1,
  },
  {
    espnSlug: 'fra.1',
    competitionId: 'league-61',
    name: 'Ligue 1',
    type: 'League',
    logo: 'https://media.api-sports.io/football/leagues/61.png',
    priority: 2,
  },
  {
    espnSlug: 'uefa.champions',
    competitionId: 'league-2',
    name: 'UEFA Champions League',
    type: 'Cup',
    logo: 'https://media.api-sports.io/football/leagues/2.png',
    priority: 3,
  },
  {
    espnSlug: 'esp.1',
    competitionId: 'league-140',
    name: 'La Liga',
    type: 'League',
    logo: 'https://media.api-sports.io/football/leagues/140.png',
    priority: 4,
  },
  {
    espnSlug: 'ita.1',
    competitionId: 'league-135',
    name: 'Serie A',
    type: 'League',
    logo: 'https://media.api-sports.io/football/leagues/135.png',
    priority: 5,
  },
  {
    espnSlug: 'ger.1',
    competitionId: 'league-78',
    name: 'Bundesliga',
    type: 'League',
    logo: 'https://media.api-sports.io/football/leagues/78.png',
    priority: 6,
  },
  {
    espnSlug: 'uefa.europa',
    competitionId: 'league-3',
    name: 'UEFA Europa League',
    type: 'Cup',
    logo: 'https://media.api-sports.io/football/leagues/3.png',
    priority: 7,
  },
  {
    espnSlug: 'uefa.europa.conf',
    competitionId: 'league-848',
    name: 'UEFA Europa Conference League',
    type: 'Cup',
    logo: 'https://media.api-sports.io/football/leagues/848.png',
    priority: 8,
  },
  {
    espnSlug: 'por.1',
    competitionId: 'league-94',
    name: 'Primeira Liga',
    type: 'League',
    logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/14.png',
    priority: 9,
  },
  {
    espnSlug: 'ned.1',
    competitionId: 'league-88',
    name: 'Eredivisie',
    type: 'League',
    logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/11.png',
    priority: 10,
  },
  {
    espnSlug: 'tur.1',
    competitionId: 'league-203',
    name: 'Süper Lig',
    type: 'League',
    logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/18.png',
    priority: 11,
  },
  {
    espnSlug: 'esp.2',
    competitionId: 'league-141',
    name: 'LaLiga 2',
    type: 'League',
    logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/107.png',
    priority: 12,
  },
  {
    espnSlug: 'ksa.1',
    competitionId: 'league-307',
    name: 'Saudi Pro League',
    type: 'League',
    logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/2488.png',
    priority: 13,
  },
];

const LEAGUE_BY_COMP = new Map(ESPN_LEAGUES.map((l) => [l.competitionId, l]));
const CLIENT_MEMORY_KEY = 'fiea_expert_memory_v1';

interface EspnCompetitorRaw {
  homeAway?: 'home' | 'away';
  score?: string;
  team?: {
    id?: string;
    displayName?: string;
    shortDisplayName?: string;
    logo?: string;
  };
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

interface EspnSummaryRaw {
  lastFiveGames?: Array<{
    team?: { id?: string };
    events?: Array<{
      id?: string;
      gameDate?: string;
      homeTeamId?: string;
      awayTeamId?: string;
      homeTeamScore?: string;
      awayTeamScore?: string;
      opponent?: { displayName?: string };
    }>;
  }>;
  seasonseries?: Array<{
    events?: Array<{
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
        stats?: Array<{ name?: string; value?: number }>;
      }>;
    };
  }>;
}

const dateCache = new Map<string, { exp: number; list: Fixture[] }>();
const standingCache = new Map<
  string,
  { exp: number; map: Map<number, { team: Team; stats: SeasonTeamStatsInput }> }
>();
const engineCache = new Map<string, { exp: number; out: EngineOutput }>();
const fixtureIndex = new Map<string, { fixture: Fixture; espnSlug: string }>();

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function parseIntSafe(val: string | undefined): number | null {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n) : null;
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

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const d = new Date(`${dateKey}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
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

function mapStatus(ev: EspnEventRaw): {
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
    const clock = parseInt(ev.status?.displayClock ?? '', 10);
    return {
      statusShort: name.includes('HALFTIME') ? 'HT' : 'LIVE',
      statusLong: type?.shortDetail ?? 'En direct',
      elapsed: Number.isFinite(clock) ? clock : null,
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

async function fetchJson<T>(url: string): Promise<T> {
  // Simple CORS GET with no custom headers to avoid OPTIONS preflight (ESPN returns 403 on OPTIONS)
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

function readClientMemory(): Record<string, LearningRecord> {
  try {
    const raw = localStorage.getItem(CLIENT_MEMORY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, LearningRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeClientMemory(records: Record<string, LearningRecord>): void {
  try {
    localStorage.setItem(CLIENT_MEMORY_KEY, JSON.stringify(records));
  } catch {
    // Storage quota or private mode
  }
}

function evalVerdict(shortLabel: string, gh: number, ga: number): 'VALIDÉE' | 'ÉCHOUÉE' {
  const total = gh + ga;
  switch (shortLabel) {
    case '1X':
    case 'DNB 1':
      return gh >= ga ? 'VALIDÉE' : 'ÉCHOUÉE';
    case 'X2':
    case 'DNB 2':
      return ga >= gh ? 'VALIDÉE' : 'ÉCHOUÉE';
    case '12':
      return gh !== ga ? 'VALIDÉE' : 'ÉCHOUÉE';
    case '+1,5 buts':
      return total >= 2 ? 'VALIDÉE' : 'ÉCHOUÉE';
    case '-3,5 buts':
      return total <= 3 ? 'VALIDÉE' : 'ÉCHOUÉE';
    case 'Dom +0,5':
      return gh >= 1 ? 'VALIDÉE' : 'ÉCHOUÉE';
    case 'Ext +0,5':
      return ga >= 1 ? 'VALIDÉE' : 'ÉCHOUÉE';
    default:
      return gh >= ga ? 'VALIDÉE' : 'ÉCHOUÉE';
  }
}

function recordClientPrediction(fixture: Fixture, pred: Prediction): void {
  if (
    pred.status !== 'published' ||
    pred.predicted1X2 === 'INSUFFICIENT' ||
    !pred.expertVerdict ||
    fixture.stateCategory === 'finished'
  ) {
    return;
  }
  const records = readClientMemory();
  if (records[fixture.id]) return;

  records[fixture.id] = {
    fixtureId: fixture.id,
    slug: fixture.slug,
    competitionId: fixture.competitionId,
    competitionName: fixture.competitionName,
    homeTeamName: fixture.homeTeamName,
    awayTeamName: fixture.awayTeamName,
    dateKey: fixture.dateKey,
    kickoffIso: fixture.kickoffIso,
    predicted1X2: pred.predicted1X2,
    probHome: pred.probHome,
    probDraw: pred.probDraw,
    probAway: pred.probAway,
    expectedGoalsHome: pred.expectedGoalsHome,
    expectedGoalsAway: pred.expectedGoalsAway,
    indicativeScore: pred.indicativeScore ?? '1-1',
    over25Prob: pred.overUnder?.over25 ?? 50,
    verdictSelection: pred.expertVerdict.selection,
    verdictShortLabel: pred.expertVerdict.shortLabel,
    verdictMarket: pred.expertVerdict.market,
    verdictProbability: pred.expertVerdict.probability,
    verdictRiskLevel: pred.expertVerdict.riskLevel,
    verdictCombinable: pred.expertVerdict.combinable,
    recordedAt: new Date().toISOString(),
    status: 'PENDING',
  };
  writeClientMemory(records);
}

function verifyClientPredictions(fixtures: Fixture[]): void {
  const records = readClientMemory();
  let changed = false;
  for (const f of fixtures) {
    if (
      f.stateCategory !== 'finished' ||
      f.goalsHome === null ||
      f.goalsHome === undefined ||
      f.goalsAway === null ||
      f.goalsAway === undefined
    ) {
      continue;
    }
    const rec = records[f.id];
    if (!rec || rec.status === 'VERIFIED') continue;

    const gh = f.goalsHome;
    const ga = f.goalsAway;
    const actual1X2: '1' | 'X' | '2' = gh > ga ? '1' : gh === ga ? 'X' : '2';
    const oH = actual1X2 === '1' ? 1 : 0;
    const oD = actual1X2 === 'X' ? 1 : 0;
    const oA = actual1X2 === '2' ? 1 : 0;
    const brier = round3(
      Math.pow(rec.probHome / 100 - oH, 2) +
        Math.pow(rec.probDraw / 100 - oD, 2) +
        Math.pow(rec.probAway / 100 - oA, 2)
    );
    const out1X2 = rec.predicted1X2 === actual1X2 ? 'VALIDÉE' : 'ÉCHOUÉE';
    const outV = evalVerdict(rec.verdictShortLabel, gh, ga);
    rec.status = 'VERIFIED';
    rec.actualGoalsHome = gh;
    rec.actualGoalsAway = ga;
    rec.actualScore = `${gh}-${ga}`;
    rec.outcome1X2 = out1X2;
    rec.outcomeVerdict = outV;
    rec.brierScore = brier;
    rec.lessonNote =
      outV === 'VALIDÉE'
        ? `Verdict ${rec.verdictShortLabel} validé sur score réel ${gh}-${ga}.`
        : `Auto-critique : verdict ${rec.verdictShortLabel} manqué (${gh}-${ga} vs ${rec.indicativeScore} indicatif).`;
    rec.verifiedAt = new Date().toISOString();
    changed = true;
  }
  if (changed) writeClientMemory(records);
}

export function getClientLearningSnapshot(): ExpertMemorySnapshot {
  const all = Object.values(readClientMemory());
  const verified = all
    .filter((r) => r.status === 'VERIFIED')
    .sort((a, b) =>
      (b.verifiedAt ?? b.kickoffIso).localeCompare(a.verifiedAt ?? a.kickoffIso)
    );
  const pending = all
    .filter((r) => r.status === 'PENDING')
    .sort((a, b) => a.kickoffIso.localeCompare(b.kickoffIso));

  const hit1X2 = verified.filter((r) => r.outcome1X2 === 'VALIDÉE').length;
  const hitVerdict = verified.filter((r) => r.outcomeVerdict === 'VALIDÉE').length;
  const comb = verified.filter((r) => r.verdictCombinable);
  const hitComb = comb.filter((r) => r.outcomeVerdict === 'VALIDÉE').length;
  const briers = verified
    .map((r) => r.brierScore)
    .filter((v): v is number => typeof v === 'number');

  const leagueStats: LeagueLearningStat[] = [];
  const lMap = new Map<string, LearningRecord[]>();
  for (const r of verified) {
    const arr = lMap.get(r.competitionId) ?? [];
    arr.push(r);
    lMap.set(r.competitionId, arr);
  }
  for (const [id, list] of lMap.entries()) {
    const h1 = list.filter((r) => r.outcome1X2 === 'VALIDÉE').length;
    const hv = list.filter((r) => r.outcomeVerdict === 'VALIDÉE').length;
    const bs = list
      .map((r) => r.brierScore)
      .filter((v): v is number => typeof v === 'number');
    const hb =
      list.reduce((a, r) => a + ((r.actualGoalsHome ?? 0) - r.expectedGoalsHome), 0) /
      list.length;
    const ab =
      list.reduce((a, r) => a + ((r.actualGoalsAway ?? 0) - r.expectedGoalsAway), 0) /
      list.length;
    leagueStats.push({
      competitionId: id,
      competitionName: list[0].competitionName,
      evaluated: list.length,
      hit1X2: h1,
      hitRate1X2: round2((h1 / list.length) * 100),
      hitVerdict: hv,
      hitRateVerdict: round2((hv / list.length) * 100),
      avgBrier: bs.length ? round3(bs.reduce((a, b) => a + b, 0) / bs.length) : 0,
      homeGoalBias: round2(hb),
      awayGoalBias: round2(ab),
      totalGoalBias: round2(hb + ab),
    });
  }

  const teamBiases: TeamBiasStat[] = [];
  const activeLessons = verified
    .filter((r) => r.lessonNote)
    .slice(0, 6)
    .map((r) => r.lessonNote!);

  if (activeLessons.length === 0 && pending.length > 0) {
    activeLessons.push(
      `${pending.length} prédiction(s) d'avant-match enregistrée(s) localement. Les scores officiels seront vérifiés automatiquement dès la fin des rencontres.`
    );
  }

  return {
    updatedAt: new Date().toISOString(),
    lastScanAt: new Date().toISOString(),
    totalTracked: all.length,
    totalPending: pending.length,
    totalVerified: verified.length,
    hit1X2,
    hitRate1X2: verified.length ? round2((hit1X2 / verified.length) * 100) : null,
    hitVerdict,
    hitRateVerdict: verified.length
      ? round2((hitVerdict / verified.length) * 100)
      : null,
    hitCombinable: hitComb,
    totalCombinableVerified: comb.length,
    hitRateCombinable: comb.length ? round2((hitComb / comb.length) * 100) : null,
    avgBrierScore: briers.length
      ? round3(briers.reduce((a, b) => a + b, 0) / briers.length)
      : null,
    leagueStats,
    teamBiases,
    activeLessons,
    recentVerified: verified.slice(0, 40),
    recentPending: pending.slice(0, 40),
  };
}

async function fetchLeagueDate(
  league: EspnLeagueMeta,
  dateKey: string
): Promise<Fixture[]> {
  const compact = dateKey.replace(/-/g, '');
  const raw = await fetchJson<{ events?: EspnEventRaw[] }>(
    `https://site.web.api.espn.com/apis/site/v2/sports/soccer/${league.espnSlug}/scoreboard?dates=${compact}`
  );
  const nowIso = new Date().toISOString();
  const list: Fixture[] = [];

  for (const ev of raw.events ?? []) {
    const comp = ev.competitions?.[0];
    const competitors = comp?.competitors ?? [];
    const home =
      competitors.find((c) => c.homeAway === 'home') ?? competitors[0];
    const away =
      competitors.find((c) => c.homeAway === 'away') ?? competitors[1];
    if (!home?.team || !away?.team) continue;

    const homeId = Number(home.team.id) || 0;
    const awayId = Number(away.team.id) || 0;
    const homeName =
      home.team.displayName ?? home.team.shortDisplayName ?? 'Domicile';
    const awayName =
      away.team.displayName ?? away.team.shortDisplayName ?? 'Extérieur';
    const st = mapStatus(ev);
    const hasStarted =
      st.stateCategory === 'live' || st.stateCategory === 'finished';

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
      statusShort: st.statusShort,
      statusLong: st.statusLong,
      elapsed: st.elapsed,
      stateCategory: st.stateCategory,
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

    fixtureIndex.set(fixture.id, { fixture, espnSlug: league.espnSlug });
    fixtureIndex.set(fixture.slug, { fixture, espnSlug: league.espnSlug });
    list.push(fixture);
  }
  return list;
}

async function fetchDateFixtures(dateKey: string): Promise<Fixture[]> {
  const hit = dateCache.get(dateKey);
  if (hit && hit.exp > Date.now()) return hit.list;

  const settled = await Promise.allSettled(
    ESPN_LEAGUES.map((l) => fetchLeagueDate(l, dateKey))
  );
  const combined: Fixture[] = [];
  for (const r of settled) {
    if (r.status === 'fulfilled') combined.push(...r.value);
  }
  combined.sort((a, b) => {
    const pA = LEAGUE_BY_COMP.get(a.competitionId)?.priority ?? 99;
    const pB = LEAGUE_BY_COMP.get(b.competitionId)?.priority ?? 99;
    if (pA !== pB) return pA - pB;
    return a.kickoffIso.localeCompare(b.kickoffIso);
  });

  dateCache.set(dateKey, { exp: Date.now() + 2 * 60 * 1000, list: combined });
  verifyClientPredictions(combined);
  return combined;
}

async function fetchStandingsMap(
  league: EspnLeagueMeta
): Promise<Map<number, { team: Team; stats: SeasonTeamStatsInput }>> {
  const hit = standingCache.get(league.espnSlug);
  if (hit && hit.exp > Date.now()) return hit.map;

  const map = new Map<number, { team: Team; stats: SeasonTeamStatsInput }>();
  try {
    const raw = await fetchJson<EspnStandingsRaw>(
      `https://site.web.api.espn.com/apis/v2/sports/soccer/${league.espnSlug}/standings`
    );
    const nowIso = new Date().toISOString();
    for (const entry of raw.children?.[0]?.standings?.entries ?? []) {
      const apiTeamId = Number(entry.team?.id);
      if (!apiTeamId) continue;
      const g = (name: string) =>
        entry.stats?.find((s) => s.name === name)?.value ?? 0;
      const played = g('gamesPlayed');
      const goalsFor = g('pointsFor');
      const goalsAgainst = g('pointsAgainst');
      const rank = g('rank');
      const team: Team = {
        id: `${league.competitionId}-espn-${apiTeamId}`,
        apiTeamId,
        name: entry.team?.displayName ?? 'Club',
        code: entry.team?.abbreviation ?? '',
        logo: entry.team?.logos?.[0]?.href ?? '',
        competitionId: league.competitionId,
        leagueRank: rank > 0 ? rank : undefined,
        points: g('points'),
        played,
        wins: g('wins'),
        draws: g('ties'),
        losses: g('losses'),
        goalsFor,
        goalsAgainst,
        goalDiff: g('pointDifferential'),
        isPublic: true,
        updatedAt: nowIso,
      };
      map.set(apiTeamId, {
        team,
        stats: {
          played,
          homePlayed: Math.ceil(played / 2),
          awayPlayed: Math.floor(played / 2),
          goalsFor,
          homeGoalsFor: Math.round(goalsFor * 0.55),
          awayGoalsFor: Math.round(goalsFor * 0.45),
          goalsAgainst,
          homeGoalsAgainst: Math.round(goalsAgainst * 0.45),
          awayGoalsAgainst: Math.round(goalsAgainst * 0.55),
        },
      });
    }
  } catch {
    // Optional for cups
  }
  standingCache.set(league.espnSlug, {
    exp: Date.now() + 15 * 60 * 1000,
    map,
  });
  return map;
}

function parseLastFive(
  summary: EspnSummaryRaw,
  targetId: number,
  targetName: string
): RawTeamMatch[] {
  const block = (summary.lastFiveGames ?? []).find(
    (b) => Number(b.team?.id) === targetId
  );
  if (!block?.events) return [];
  return block.events
    .map((ev): RawTeamMatch | null => {
      const hId = Number(ev.homeTeamId);
      const aId = Number(ev.awayTeamId);
      const gh = parseIntSafe(ev.homeTeamScore);
      const ga = parseIntSafe(ev.awayTeamScore);
      if (!hId || !aId || gh === null || ga === null) return null;
      const opp = ev.opponent?.displayName ?? 'Adversaire';
      return {
        fixtureId: Number(ev.id) || 0,
        dateIso: ev.gameDate ?? new Date().toISOString(),
        homeTeamId: hId,
        awayTeamId: aId,
        homeTeamName: hId === targetId ? targetName : opp,
        awayTeamName: aId === targetId ? targetName : opp,
        goalsHome: gh,
        goalsAway: ga,
        statusShort: 'FT',
      };
    })
    .filter((m): m is RawTeamMatch => m !== null);
}

function parseH2H(summary: EspnSummaryRaw): RawH2HMatch[] {
  const list: RawH2HMatch[] = [];
  for (const ev of summary.seasonseries?.[0]?.events ?? []) {
    if (!ev.statusType?.completed) continue;
    const h = ev.competitors?.find((c) => c.homeAway === 'home');
    const a = ev.competitors?.find((c) => c.homeAway === 'away');
    if (!h || !a) continue;
    const gh = parseIntSafe(h.score);
    const ga = parseIntSafe(a.score);
    if (gh === null || ga === null) continue;
    list.push({
      dateIso: ev.date ?? new Date().toISOString(),
      homeTeamId: Number(h.team?.id) || 0,
      awayTeamId: Number(a.team?.id) || 0,
      homeTeamName: h.team?.displayName ?? 'Domicile',
      awayTeamName: a.team?.displayName ?? 'Extérieur',
      goalsHome: gh,
      goalsAway: ga,
      statusShort: 'FT',
    });
  }
  return list;
}

async function computeEngineClient(
  fixture: Fixture,
  espnSlug: string
): Promise<EngineOutput> {
  const hit = engineCache.get(fixture.id);
  if (hit && hit.exp > Date.now()) return hit.out;

  const meta = LEAGUE_BY_COMP.get(fixture.competitionId);
  const homeApiId = Number(fixture.homeTeamId.match(/(\d+)$/)?.[1]) || 0;
  const awayApiId = Number(fixture.awayTeamId.match(/(\d+)$/)?.[1]) || 0;

  const [summary, standings] = await Promise.all([
    fetchJson<EspnSummaryRaw>(
      `https://site.web.api.espn.com/apis/site/v2/sports/soccer/${espnSlug}/summary?event=${fixture.apiFixtureId}`
    ),
    meta ? fetchStandingsMap(meta) : Promise.resolve(new Map()),
  ]);

  const hs = standings.get(homeApiId);
  const as = standings.get(awayApiId);
  const out = computeMatchPrediction({
    fixtureId: fixture.id,
    competitionId: fixture.competitionId,
    competitionName: fixture.competitionName,
    competitionType: meta?.type ?? 'League',
    kickoffIso: fixture.kickoffIso,
    homeTeamId: fixture.homeTeamId,
    homeApiTeamId: homeApiId,
    homeTeamName: fixture.homeTeamName,
    awayTeamId: fixture.awayTeamId,
    awayApiTeamId: awayApiId,
    awayTeamName: fixture.awayTeamName,
    homeRecentMatches: parseLastFive(summary, homeApiId, fixture.homeTeamName),
    awayRecentMatches: parseLastFive(summary, awayApiId, fixture.awayTeamName),
    h2hMatches: parseH2H(summary),
    homeSeasonStats: hs?.stats,
    awaySeasonStats: as?.stats,
    homeRank: hs?.team.leagueRank,
    awayRank: as?.team.leagueRank,
    homePoints: hs?.team.points,
    awayPoints: as?.team.points,
    playedMatches: hs?.team.played,
    totalTeamsInLeague: standings.size || undefined,
    createdByUid: 'client-expert-engine',
  });

  const todayParis = getParisDateKey();
  if (isMatchReleasedForDay(fixture.dateKey, todayParis, fixture.stateCategory)) {
    recordClientPrediction(fixture, out.prediction);
  }
  engineCache.set(fixture.id, { exp: Date.now() + 10 * 60 * 1000, out });
  return out;
}

function buildClientResearchDossier(
  fixture: Fixture,
  summary?: EspnSummaryRaw
): PrematchResearchDossier {
  const nowIso = new Date().toISOString();
  const nextIso = new Date(Date.now() + 20 * 60 * 1000).toISOString();
  const news = (summary?.news?.articles ?? [])
    .slice(0, 4)
    .map((a) => [a.headline, a.description].filter(Boolean).join(' — '))
    .filter(Boolean);
  const odds = (summary?.pickcenter ?? [])
    .slice(0, 3)
    .map((p) => {
      const parts: string[] = [];
      if (p.provider?.name) parts.push(p.provider.name);
      if (p.details) parts.push(`Ligne: ${p.details}`);
      if (typeof p.overUnder === 'number') parts.push(`O/U: ${p.overUnder}`);
      return parts.join(' | ');
    })
    .filter(Boolean);

  const movements: PrematchResearchDossier['movements'] = [];
  for (const h of news.slice(0, 2)) {
    movements.push({
      timestamp: nowIso,
      headline: h.slice(0, 220),
      category: 'actualité',
      sourceTitle: 'Flux officiel ESPN',
    });
  }
  for (const o of odds.slice(0, 2)) {
    movements.push({
      timestamp: nowIso,
      headline: `Ligne marché relevée : ${o}`,
      category: 'marché',
      sourceTitle: 'Flux officiel ESPN',
    });
  }
  if (movements.length === 0) {
    movements.push({
      timestamp: nowIso,
      headline:
        "Veille active avant le jour J : aucun verdict ni probabilité n'est publié avant le jour du match.",
      category: 'veille',
    });
  }

  return {
    fixtureId: fixture.id,
    dateKey: fixture.dateKey,
    homeTeamName: fixture.homeTeamName,
    awayTeamName: fixture.awayTeamName,
    competitionName: fixture.competitionName,
    status: news.length > 0 || odds.length > 0 ? 'actualisé' : 'surveillance',
    scanCount: news.length > 0 || odds.length > 0 ? 1 : 0,
    lastRefreshedAt: nowIso,
    nextRefreshAt: nextIso,
    sourcesCheckedCount: news.length > 0 || odds.length > 0 ? 1 : 0,
    sources: [],
    clubNewsSummary:
      news.length > 0
        ? news.join(' · ')
        : "Aucune annonce de dernière minute publiée sur le flux ESPN pour le moment. La veille continue jusqu'au jour J.",
    injuriesAndAbsences:
      "Surveillance des blessures et groupes convoqués en cours jusqu'au jour J.",
    controversiesWatch: 'Aucune polémique confirmée détectée à ce stade.',
    publicConsensusSummary:
      odds.length > 0
        ? `Repères marché observés sur ESPN : ${odds.join(' ; ')}. Aucun verdict final avant le jour J.`
        : "Le verdict final et les tendances publiques consolidées sont verrouillés jusqu'au jour J.",
    marketMovementLines: odds,
    movements,
    modelUsed: 'veille-espn',
  };
}

export async function fetchEspnClientCalendar(dateKey: string): Promise<{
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
  const results = await Promise.all(
    stripDates.map(async (dk) => ({
      dk,
      list: await fetchDateFixtures(dk).catch(() => [] as Fixture[]),
    }))
  );

  const dayCounts: Record<string, number> = {};
  let activeFixtures: Fixture[] = [];
  for (const r of results) {
    dayCounts[r.dk] = r.list.length;
    if (r.dk === dateKey) activeFixtures = r.list;
  }

  const predictions: Prediction[] = [];
  const researchByFixture: Record<string, PrematchResearchDossier> = {};
  const enriched = [...activeFixtures];
  const releasedIndices: number[] = [];

  activeFixtures.forEach((f, i) => {
    if (isMatchReleasedForDay(f.dateKey, todayParis, f.stateCategory)) {
      releasedIndices.push(i);
    } else {
      researchByFixture[f.id] = buildClientResearchDossier(f);
      enriched[i] = { ...f, hasPrediction: false, hasAnalysis: false };
    }
  });

  // Compute Poisson predictions strictly for D-day / past / live / finished matches
  const limit = 5;
  let pos = 0;
  const worker = async () => {
    while (pos < releasedIndices.length) {
      const i = releasedIndices[pos++];
      const f = activeFixtures[i];
      const meta = LEAGUE_BY_COMP.get(f.competitionId);
      if (!meta) continue;
      try {
        const out = await computeEngineClient(f, meta.espnSlug);
        predictions.push(out.prediction);
        enriched[i] = {
          ...f,
          hasPrediction: out.prediction.status === 'published',
        };
      } catch {
        // Keep fixture visible even if summary unavailable
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, releasedIndices.length) }, () => worker())
  );

  const tomorrowKey = shiftDateKey(todayParis, 1);
  const tomorrowList = results.find((r) => r.dk === tomorrowKey)?.list ?? [];
  const activeByDate: Record<string, number> = {};
  for (const r of results) {
    if (r.dk > todayParis && r.list.length > 0) {
      activeByDate[r.dk] = r.list.length;
    }
  }
  const researchSummary: PrematchResearchSummary = {
    updatedAt: new Date().toISOString(),
    lastCycleAt: new Date().toISOString(),
    upcomingTrackedCount:
      Object.values(activeByDate).reduce((a, b) => a + b, 0) || tomorrowList.length,
    totalScansCompleted: 0,
    totalSourcesIndexed: 0,
    totalMovementsLogged: 0,
    activeByDate,
    recentMovements: [],
  };

  return {
    dateKey,
    todayParis,
    isFutureDay: dateKey > todayParis,
    fixtures: enriched,
    predictions,
    dayCounts,
    researchByFixture,
    researchSummary,
  };
}

export async function fetchEspnClientMatchDetail(idOrSlug: string) {
  let entry = fixtureIndex.get(idOrSlug);
  const todayParis = getParisDateKey();
  if (!entry) {
    for (const delta of [0, 1, -1, 2, 3, 4]) {
      await fetchDateFixtures(shiftDateKey(todayParis, delta));
      entry = fixtureIndex.get(idOrSlug);
      if (entry) break;
    }
  }
  if (!entry) return null;

  const { fixture, espnSlug } = entry;
  const meta = LEAGUE_BY_COMP.get(fixture.competitionId);
  const homeApiId = Number(fixture.homeTeamId.match(/(\d+)$/)?.[1]) || 0;
  const awayApiId = Number(fixture.awayTeamId.match(/(\d+)$/)?.[1]) || 0;
  const released = isMatchReleasedForDay(
    fixture.dateKey,
    todayParis,
    fixture.stateCategory
  );

  // STRICT D-DAY EMBARGO: Never expose prediction or probabilities for future matches!
  if (!released) {
    const [standings, summary] = await Promise.all([
      meta ? fetchStandingsMap(meta) : Promise.resolve(new Map()),
      fetchJson<EspnSummaryRaw>(
        `https://site.web.api.espn.com/apis/site/v2/sports/soccer/${espnSlug}/summary?event=${fixture.apiFixtureId}`
      ).catch(() => undefined),
    ]);
    return {
      embargoed: true,
      todayParis,
      releaseDateKey: fixture.dateKey,
      fixture: {
        ...fixture,
        hasPrediction: false,
        hasAnalysis: false,
      },
      homeTeam: standings.get(homeApiId)?.team ?? null,
      awayTeam: standings.get(awayApiId)?.team ?? null,
      homeForm: null,
      awayForm: null,
      h2h: null,
      matchStats: null,
      prediction: null,
      aiAnalysis: null,
      prematchResearch: buildClientResearchDossier(fixture, summary),
      result: null,
      audit: null,
    };
  }

  const [engine, standings] = await Promise.all([
    computeEngineClient(fixture, espnSlug),
    meta ? fetchStandingsMap(meta) : Promise.resolve(new Map()),
  ]);

  return {
    embargoed: false,
    todayParis,
    releaseDateKey: fixture.dateKey,
    fixture: {
      ...fixture,
      hasPrediction: engine.prediction.status === 'published',
    },
    homeTeam: standings.get(homeApiId)?.team ?? null,
    awayTeam: standings.get(awayApiId)?.team ?? null,
    homeForm: engine.homeForm,
    awayForm: engine.awayForm,
    h2h: engine.h2h,
    matchStats: engine.matchStats,
    prediction: engine.prediction,
    aiAnalysis: null,
    prematchResearch: null,
    result: null,
    audit: null,
  };
}
