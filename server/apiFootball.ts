import fs from 'node:fs';
import path from 'node:path';
import type {
  Competition,
  Fixture,
  FixtureStateCategory,
  Team,
} from '../src/types/football';
import type {
  RawH2HMatch,
  RawTeamMatch,
  SeasonTeamStatsInput,
} from '../src/engine/poisson';

const SECRETS_PATH = path.resolve(process.cwd(), '.server-secrets.json');
const ALLOWED_HOSTS = new Set([
  'v3.football.api-sports.io',
  'api-football-v1.p.rapidapi.com',
]);

export interface ServerProviderConfig {
  providerName: string;
  apiBaseUrl: string;
  apiKey: string;
  autoSyncEnabled: boolean;
  syncIntervalMinutes: number;
  lastSyncAt: string | null;
  quotaRemaining: number | null;
  quotaLimit: number | null;
}

function readSecretsFile(): Partial<ServerProviderConfig> {
  try {
    if (!fs.existsSync(SECRETS_PATH)) return {};
    const raw = fs.readFileSync(SECRETS_PATH, 'utf8');
    return JSON.parse(raw) as Partial<ServerProviderConfig>;
  } catch {
    return {};
  }
}

function writeSecretsFile(data: Partial<ServerProviderConfig>): void {
  fs.writeFileSync(SECRETS_PATH, JSON.stringify(data, null, 2), {
    mode: 0o600,
  });
}

export function validateApiBaseUrl(urlStr: string): string {
  const parsed = new URL(urlStr.trim());
  if (parsed.protocol !== 'https:' || !ALLOWED_HOSTS.has(parsed.hostname)) {
    throw new Error(
      'URL de fournisseur non autorisée. Utilisez https://v3.football.api-sports.io ou https://api-football-v1.p.rapidapi.com/v3.'
    );
  }
  return urlStr.trim().replace(/\/+$/, '');
}

export function getProviderConfig(): ServerProviderConfig {
  const fileData = readSecretsFile();
  const envKey = process.env.API_FOOTBALL_KEY?.trim() || '';
  const apiKey = fileData.apiKey?.trim() || envKey;
  const apiBaseUrl =
    fileData.apiBaseUrl && ALLOWED_HOSTS.has(new URL(fileData.apiBaseUrl).hostname)
      ? fileData.apiBaseUrl
      : 'https://v3.football.api-sports.io';

  return {
    providerName: fileData.providerName || 'API-Football v3',
    apiBaseUrl,
    apiKey,
    autoSyncEnabled: fileData.autoSyncEnabled ?? true,
    syncIntervalMinutes: fileData.syncIntervalMinutes ?? 30,
    lastSyncAt: fileData.lastSyncAt ?? null,
    quotaRemaining: fileData.quotaRemaining ?? null,
    quotaLimit: fileData.quotaLimit ?? null,
  };
}

export function saveProviderConfig(
  update: Partial<ServerProviderConfig>
): ServerProviderConfig {
  const current = readSecretsFile();
  const merged: Partial<ServerProviderConfig> = {
    ...current,
    ...update,
  };
  if (update.apiBaseUrl) {
    merged.apiBaseUrl = validateApiBaseUrl(update.apiBaseUrl);
  }
  writeSecretsFile(merged);
  return getProviderConfig();
}

export function maskApiKey(key: string): string {
  if (!key) return '';
  if (key.length <= 8) return '••••••••';
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}

export function getPublicProviderSummary() {
  const cfg = getProviderConfig();
  return {
    providerName: cfg.providerName,
    apiBaseUrl: cfg.apiBaseUrl,
    apiConfigured: Boolean(cfg.apiKey),
    maskedApiKey: maskApiKey(cfg.apiKey),
    autoSyncEnabled: cfg.autoSyncEnabled,
    syncIntervalMinutes: cfg.syncIntervalMinutes,
    lastSyncAt: cfg.lastSyncAt,
    quotaRemaining: cfg.quotaRemaining,
    quotaLimit: cfg.quotaLimit,
  };
}

interface ApiFootballEnvelope<T> {
  response: T;
  errors?: Record<string, string> | string[];
  results?: number;
}

async function callApiFootball<T>(
  endpointPath: string,
  params: Record<string, string | number> = {}
): Promise<T> {
  const cfg = getProviderConfig();
  if (!cfg.apiKey) {
    throw new Error(
      'Clé API-Football non configurée. Configurez API_FOOTBALL_KEY dans l’espace administrateur ou les variables serveur.'
    );
  }

  const baseUrl = validateApiBaseUrl(cfg.apiBaseUrl);
  const url = new URL(`${baseUrl}${endpointPath}`);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, String(v));
  }

  const isRapid = url.hostname.includes('rapidapi.com');
  const headers: Record<string, string> = isRapid
    ? {
        'x-rapidapi-key': cfg.apiKey,
        'x-rapidapi-host': 'api-football-v1.p.rapidapi.com',
      }
    : {
        'x-apisports-key': cfg.apiKey,
      };

  const res = await fetch(url.toString(), {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(15000),
  });

  const remHeader = res.headers.get('x-ratelimit-requests-remaining');
  const limitHeader = res.headers.get('x-ratelimit-requests-limit');
  if (remHeader !== null || limitHeader !== null) {
    saveProviderConfig({
      quotaRemaining: remHeader ? Number(remHeader) : cfg.quotaRemaining,
      quotaLimit: limitHeader ? Number(limitHeader) : cfg.quotaLimit,
    });
  }

  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    throw new Error(
      `Erreur HTTP API-Football (${res.status}): ${bodyText.slice(0, 220)}`
    );
  }

  const payload = (await res.json()) as ApiFootballEnvelope<T>;
  const errEntries = Array.isArray(payload.errors)
    ? payload.errors
    : Object.values(payload.errors ?? {});
  if (errEntries.length > 0) {
    throw new Error(`Erreur API-Football : ${errEntries.join(' | ')}`);
  }

  return payload.response;
}

export async function testApiFootballConnection() {
  const statusData = await callApiFootball<{
    account?: { firstname?: string; lastname?: string; email?: string };
    subscription?: { plan?: string; active?: boolean; end?: string };
    requests?: { current?: number; limit_day?: number };
  }>('/status');

  const current = statusData?.requests?.current ?? null;
  const limitDay = statusData?.requests?.limit_day ?? null;
  const remaining =
    current !== null && limitDay !== null ? Math.max(0, limitDay - current) : null;

  saveProviderConfig({
    quotaRemaining: remaining,
    quotaLimit: limitDay,
  });

  return {
    connected: true,
    plan: statusData?.subscription?.plan ?? 'Standard',
    active: statusData?.subscription?.active ?? true,
    requestsUsedToday: current,
    requestsLimitDay: limitDay,
    quotaRemaining: remaining,
  };
}

export function mapStatusToCategory(statusShort: string): FixtureStateCategory {
  if (['FT', 'AET', 'PEN'].includes(statusShort)) return 'finished';
  if (['1H', 'HT', '2H', 'ET', 'BT', 'P', 'LIVE'].includes(statusShort))
    return 'live';
  if (['PST', 'SUSP', 'INT', 'ABD'].includes(statusShort)) return 'postponed';
  if (['CANC', 'AWD', 'WO'].includes(statusShort)) return 'cancelled';
  return 'scheduled';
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

interface ApiFixtureNode {
  fixture: {
    id: number;
    date: string;
    venue?: { name?: string | null };
    status: { short: string; long: string; elapsed: number | null };
  };
  league: {
    id: number;
    name: string;
    logo?: string;
    season: number;
    round?: string;
  };
  teams: {
    home: { id: number; name: string; logo?: string };
    away: { id: number; name: string; logo?: string };
  };
  goals: { home: number | null; away: number | null };
  score?: {
    halftime?: { home: number | null; away: number | null };
  };
}

export function normalizeApiFixture(node: ApiFixtureNode): Fixture {
  const kickoffIso = node.fixture.date;
  const dateKey = kickoffIso.slice(0, 10);
  const compId = `league-${node.league.id}`;
  const slug = toSlug(
    `${node.teams.home.name}-vs-${node.teams.away.name}-${node.fixture.id}`
  );
  return {
    id: `fix-${node.fixture.id}`,
    apiFixtureId: node.fixture.id,
    slug,
    competitionId: compId,
    competitionName: node.league.name,
    competitionLogo: node.league.logo ?? '',
    season: node.league.season,
    round: node.league.round ?? '',
    kickoffIso,
    dateKey,
    statusShort: node.fixture.status.short,
    statusLong: node.fixture.status.long,
    elapsed: node.fixture.status.elapsed,
    stateCategory: mapStatusToCategory(node.fixture.status.short),
    homeTeamId: `team-${node.teams.home.id}`,
    homeTeamName: node.teams.home.name,
    homeTeamLogo: node.teams.home.logo ?? '',
    awayTeamId: `team-${node.teams.away.id}`,
    awayTeamName: node.teams.away.name,
    awayTeamLogo: node.teams.away.logo ?? '',
    venue: node.fixture.venue?.name ?? '',
    goalsHome: node.goals.home,
    goalsAway: node.goals.away,
    halftimeHome: node.score?.halftime?.home ?? null,
    halftimeAway: node.score?.halftime?.away ?? null,
    hasPrediction: false,
    hasAnalysis: false,
    isPublic: true,
    updatedAt: new Date().toISOString(),
  };
}

export async function fetchFixturesByDate(
  dateKey: string,
  enabledLeagueIds: number[]
): Promise<Fixture[]> {
  const rawList = await callApiFootball<ApiFixtureNode[]>('/fixtures', {
    date: dateKey,
    timezone: 'Europe/Paris',
  });

  const allowedSet = new Set(enabledLeagueIds);
  const seen = new Set<number>();
  const normalized: Fixture[] = [];

  for (const node of rawList) {
    if (allowedSet.size > 0 && !allowedSet.has(node.league.id)) continue;
    if (seen.has(node.fixture.id)) continue;
    seen.add(node.fixture.id);
    normalized.push(normalizeApiFixture(node));
  }

  return normalized;
}

export async function fetchFixturesByIds(
  apiFixtureIds: number[]
): Promise<Fixture[]> {
  if (apiFixtureIds.length === 0) return [];
  const results: Fixture[] = [];
  for (let i = 0; i < apiFixtureIds.length; i += 20) {
    const chunk = apiFixtureIds.slice(i, i + 20);
    const rawList = await callApiFootball<ApiFixtureNode[]>('/fixtures', {
      ids: chunk.join('-'),
    });
    for (const node of rawList) {
      results.push(normalizeApiFixture(node));
    }
  }
  return results;
}

export async function fetchUpcomingCompetitionFixtures(
  comp: Competition,
  nextCount = 15
): Promise<Fixture[]> {
  const rawList = await callApiFootball<ApiFixtureNode[]>('/fixtures', {
    league: comp.apiLeagueId,
    season: comp.season,
    next: nextCount,
    timezone: 'Europe/Paris',
  });
  return rawList.map(normalizeApiFixture);
}

interface ApiTeamNode {
  team: {
    id: number;
    name: string;
    code?: string | null;
    country?: string | null;
    logo?: string | null;
  };
  venue?: {
    name?: string | null;
  };
}

export async function fetchCompetitionTeams(
  comp: Competition
): Promise<Team[]> {
  const data = await callApiFootball<ApiTeamNode[]>('/teams', {
    league: comp.apiLeagueId,
    season: comp.season,
  });

  const nowIso = new Date().toISOString();
  const seen = new Set<number>();
  const teams: Team[] = [];

  for (const item of data) {
    if (!item.team?.id || seen.has(item.team.id)) continue;
    seen.add(item.team.id);
    teams.push({
      id: `${comp.id}-team-${item.team.id}`,
      apiTeamId: item.team.id,
      name: item.team.name,
      code: item.team.code ?? '',
      country: item.team.country ?? '',
      logo: item.team.logo ?? '',
      venueName: item.venue?.name ?? '',
      competitionId: comp.id,
      isPublic: true,
      updatedAt: nowIso,
    });
  }

  return teams;
}

interface ApiStandingsResponse {
  league: {
    id: number;
    name: string;
    season: number;
    logo?: string;
    standings?: Array<
      Array<{
        rank: number;
        team: { id: number; name: string; logo?: string };
        points: number;
        form?: string;
        all: {
          played: number;
          win: number;
          draw: number;
          lose: number;
          goals: { for: number; against: number };
        };
        goalsDiff: number;
      }>
    >;
  };
}

export async function fetchCompetitionStandings(
  comp: Competition
): Promise<{ teams: Team[]; standingsCount: number }> {
  const data = await callApiFootball<ApiStandingsResponse[]>('/standings', {
    league: comp.apiLeagueId,
    season: comp.season,
  });

  const nowIso = new Date().toISOString();
  const leagueNode = data[0]?.league;
  const groups = leagueNode?.standings ?? [];
  const seenTeams = new Set<number>();
  const teams: Team[] = [];

  for (const group of groups) {
    for (const row of group) {
      if (seenTeams.has(row.team.id)) continue;
      seenTeams.add(row.team.id);
      teams.push({
        id: `${comp.id}-team-${row.team.id}`,
        apiTeamId: row.team.id,
        name: row.team.name,
        logo: row.team.logo ?? '',
        competitionId: comp.id,
        leagueRank: row.rank,
        points: row.points,
        played: row.all.played,
        wins: row.all.win,
        draws: row.all.draw,
        losses: row.all.lose,
        goalsFor: row.all.goals.for,
        goalsAgainst: row.all.goals.against,
        goalDiff: row.goalsDiff,
        form: row.form ?? '',
        isPublic: true,
        updatedAt: nowIso,
      });
    }
  }

  return { teams, standingsCount: teams.length };
}

export async function fetchCompetitionTeamsWithStandings(
  comp: Competition
): Promise<{ teams: Team[]; standingsCount: number }> {
  const [teamsRes, standingsRes] = await Promise.allSettled([
    fetchCompetitionTeams(comp),
    fetchCompetitionStandings(comp),
  ]);

  const baseTeams = teamsRes.status === 'fulfilled' ? teamsRes.value : [];
  const standingTeams =
    standingsRes.status === 'fulfilled' ? standingsRes.value.teams : [];

  if (baseTeams.length === 0 && standingTeams.length === 0) {
    if (standingsRes.status === 'rejected') {
      throw standingsRes.reason;
    }
    if (teamsRes.status === 'rejected') {
      throw teamsRes.reason;
    }
    return { teams: [], standingsCount: 0 };
  }

  const mergedByApiId = new Map<number, Team>();
  for (const t of baseTeams) {
    mergedByApiId.set(t.apiTeamId, t);
  }
  for (const st of standingTeams) {
    const existing = mergedByApiId.get(st.apiTeamId);
    if (existing) {
      mergedByApiId.set(st.apiTeamId, {
        ...existing,
        ...st,
        code: existing.code || st.code || '',
        country: existing.country || st.country || '',
        venueName: existing.venueName || st.venueName || '',
      });
    } else {
      mergedByApiId.set(st.apiTeamId, st);
    }
  }

  const merged = Array.from(mergedByApiId.values()).sort(
    (a, b) => (a.leagueRank ?? 999) - (b.leagueRank ?? 999) || a.name.localeCompare(b.name)
  );
  return { teams: merged, standingsCount: merged.length };
}

export async function fetchTeamLastMatches(
  apiTeamId: number
): Promise<RawTeamMatch[]> {
  const rawList = await callApiFootball<ApiFixtureNode[]>('/fixtures', {
    team: apiTeamId,
    last: 5,
    status: 'FT-AET-PEN',
  });
  return rawList.map((n) => ({
    fixtureId: n.fixture.id,
    dateIso: n.fixture.date,
    homeTeamId: n.teams.home.id,
    awayTeamId: n.teams.away.id,
    homeTeamName: n.teams.home.name,
    awayTeamName: n.teams.away.name,
    goalsHome: n.goals.home,
    goalsAway: n.goals.away,
    statusShort: n.fixture.status.short,
  }));
}

export async function fetchHeadToHeadMatches(
  homeApiTeamId: number,
  awayApiTeamId: number
): Promise<RawH2HMatch[]> {
  const rawList = await callApiFootball<ApiFixtureNode[]>(
    '/fixtures/headtohead',
    {
      h2h: `${homeApiTeamId}-${awayApiTeamId}`,
      last: 10,
    }
  );
  return rawList.map((n) => ({
    dateIso: n.fixture.date,
    homeTeamId: n.teams.home.id,
    awayTeamId: n.teams.away.id,
    homeTeamName: n.teams.home.name,
    awayTeamName: n.teams.away.name,
    goalsHome: n.goals.home,
    goalsAway: n.goals.away,
    statusShort: n.fixture.status.short,
  }));
}

export async function fetchTeamSeasonStats(
  leagueId: number,
  season: number,
  teamId: number
): Promise<SeasonTeamStatsInput | undefined> {
  try {
    const res = await callApiFootball<{
      fixtures?: {
        played?: { total?: number; home?: number; away?: number };
      };
      goals?: {
        for?: { total?: { total?: number; home?: number; away?: number } };
        against?: { total?: { total?: number; home?: number; away?: number } };
      };
    }>('/teams/statistics', {
      league: leagueId,
      season,
      team: teamId,
    });

    return {
      played: res.fixtures?.played?.total ?? 0,
      homePlayed: res.fixtures?.played?.home ?? 0,
      awayPlayed: res.fixtures?.played?.away ?? 0,
      goalsFor: res.goals?.for?.total?.total ?? 0,
      homeGoalsFor: res.goals?.for?.total?.home ?? 0,
      awayGoalsFor: res.goals?.for?.total?.away ?? 0,
      goalsAgainst: res.goals?.against?.total?.total ?? 0,
      homeGoalsAgainst: res.goals?.against?.total?.home ?? 0,
      awayGoalsAgainst: res.goals?.against?.total?.away ?? 0,
    };
  } catch {
    return undefined;
  }
}

export async function fetchFixtureInjuries(apiFixtureId: number): Promise<{
  injuriesHome: string[];
  injuriesAway: string[];
  known: boolean;
  homeTeamId?: number;
}> {
  try {
    const raw = await callApiFootball<
      Array<{
        player?: { name?: string; reason?: string; type?: string };
        team?: { id?: number };
      }>
    >('/injuries', { fixture: apiFixtureId });
    return {
      injuriesHome: [],
      injuriesAway: [],
      known: true,
      // Caller maps by team id if needed; helper keeps structured labels
      ...raw.reduce(
        (acc, item) => {
          const label = [item.player?.name, item.player?.reason || item.player?.type]
            .filter(Boolean)
            .join(' — ');
          if (label && acc.items.length < 30) {
            acc.items.push({ teamId: item.team?.id ?? 0, label });
          }
          return acc;
        },
        { items: [] as { teamId: number; label: string }[] }
      ),
    };
  } catch {
    return { injuriesHome: [], injuriesAway: [], known: false };
  }
}

export async function fetchFixtureInjuriesByTeam(
  apiFixtureId: number,
  homeApiTeamId: number,
  awayApiTeamId: number
): Promise<{
  injuriesHome: string[];
  injuriesAway: string[];
  injuriesKnown: boolean;
}> {
  try {
    const raw = await callApiFootball<
      Array<{
        player?: { name?: string; reason?: string; type?: string };
        team?: { id?: number };
      }>
    >('/injuries', { fixture: apiFixtureId });

    const injuriesHome: string[] = [];
    const injuriesAway: string[] = [];
    for (const item of raw) {
      const label = [item.player?.name, item.player?.reason || item.player?.type]
        .filter(Boolean)
        .join(' — ');
      if (!label) continue;
      if (item.team?.id === homeApiTeamId && injuriesHome.length < 20) {
        injuriesHome.push(label);
      } else if (item.team?.id === awayApiTeamId && injuriesAway.length < 20) {
        injuriesAway.push(label);
      }
    }
    return { injuriesHome, injuriesAway, injuriesKnown: true };
  } catch {
    return { injuriesHome: [], injuriesAway: [], injuriesKnown: false };
  }
}
