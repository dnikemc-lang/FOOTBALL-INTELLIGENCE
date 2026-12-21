import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { DEFAULT_COMPETITIONS_CATALOG } from '../data/competitionsCatalog';
import { DEFAULT_TEAMS_BY_COMPETITION } from '../data/teamsCatalog';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { EngineOutput } from '../engine/poisson';
import {
  fetchEspnClientCalendar,
  fetchEspnClientMatchDetail,
  getClientLearningSnapshot,
} from './espnClientFallback';
import {
  getParisDateKey,
  isMatchReleasedForDay,
} from '../engine/releasePolicy';
import type {
  AdminUser,
  AiAnalysis,
  Competition,
  ExpertMemorySnapshot,
  Fixture,
  HeadToHead,
  MatchResult,
  MatchStatistics,
  Prediction,
  PredictionAudit,
  PrematchResearchDossier,
  PrematchResearchSummary,
  SynchronizationLog,
  SystemSettings,
  Team,
  TeamForm,
} from '../types/football';

export interface PublicCalendarResponse {
  dateKey: string;
  todayParis?: string;
  isFutureDay?: boolean;
  fixtures: Fixture[];
  predictions: Prediction[];
  dayCounts: Record<string, number>;
  researchByFixture?: Record<string, PrematchResearchDossier>;
  researchSummary?: PrematchResearchSummary;
}

const PUBLIC_API_BASE = (
  import.meta.env.VITE_PUBLIC_API_BASE as string | undefined
)
  ?.trim()
  .replace(/\/+$/, '') ?? '';

let relativeApiUnavailable =
  typeof window !== 'undefined' &&
  !PUBLIC_API_BASE &&
  window.location.hostname.endsWith('.github.io');

export function resolvePublicApiUrl(path: string): string {
  return PUBLIC_API_BASE ? `${PUBLIC_API_BASE}${path}` : path;
}

export function isStaticApiUnavailable(): boolean {
  return relativeApiUnavailable;
}

function isJsonResponse(res: Response): boolean {
  const ct = res.headers.get('content-type') ?? '';
  return ct.includes('application/json');
}

function markApiUnavailableIfMissing(res: Response): void {
  if (!PUBLIC_API_BASE && (res.status === 404 || !isJsonResponse(res))) {
    relativeApiUnavailable = true;
  }
}

export async function fetchProviderHealth<T>(): Promise<T | null> {
  if (relativeApiUnavailable) return null;
  try {
    const res = await fetch(resolvePublicApiUrl('/api/health'));
    if (res.ok && isJsonResponse(res)) {
      return (await res.json()) as T;
    }
    markApiUnavailableIfMissing(res);
  } catch {
    if (!PUBLIC_API_BASE) relativeApiUnavailable = true;
  }
  return null;
}

export async function fetchPublicCalendarFromApi(
  dateKey: string
): Promise<PublicCalendarResponse> {
  if (!relativeApiUnavailable) {
    try {
      const res = await fetch(
        resolvePublicApiUrl(
          `/api/public/calendar?date=${encodeURIComponent(dateKey)}`
        )
      );
      if (res.ok && isJsonResponse(res)) {
        return (await res.json()) as PublicCalendarResponse;
      }
      markApiUnavailableIfMissing(res);
    } catch {
      if (!PUBLIC_API_BASE) relativeApiUnavailable = true;
    }
  }
  return fetchEspnClientCalendar(dateKey);
}

export async function fetchExpertMemory(): Promise<ExpertMemorySnapshot> {
  if (!relativeApiUnavailable) {
    try {
      const res = await fetch(resolvePublicApiUrl('/api/public/memory'));
      if (res.ok && isJsonResponse(res)) {
        return (await res.json()) as ExpertMemorySnapshot;
      }
      markApiUnavailableIfMissing(res);
    } catch {
      if (!PUBLIC_API_BASE) relativeApiUnavailable = true;
    }
  }
  return getClientLearningSnapshot();
}

export async function fetchResearchSummary(): Promise<PrematchResearchSummary | null> {
  if (relativeApiUnavailable) return null;
  try {
    const res = await fetch(resolvePublicApiUrl('/api/public/research-summary'));
    if (res.ok && isJsonResponse(res)) {
      return (await res.json()) as PrematchResearchSummary;
    }
    markApiUnavailableIfMissing(res);
  } catch {
    if (!PUBLIC_API_BASE) relativeApiUnavailable = true;
  }
  return null;
}

export async function refreshMatchResearchApi(
  fixtureId: string
): Promise<PrematchResearchDossier> {
  if (relativeApiUnavailable) {
    throw new Error(
      "L'actualisation web en direct multi-sources nécessite le serveur actif. La veille ESPN reste disponible automatiquement."
    );
  }
  const res = await fetch(resolvePublicApiUrl('/api/public/research'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fixtureId }),
  });
  if (!isJsonResponse(res)) {
    throw new Error(
      "L'actualisation web en direct nécessite le serveur actif."
    );
  }
  const data = (await res.json()) as {
    dossier?: PrematchResearchDossier;
    error?: string;
  };
  if (!res.ok || !data.dossier) {
    throw new Error(
      data.error || "Impossible d'actualiser la veille en direct."
    );
  }
  return data.dossier;
}

export interface PublicDashboardBundle {
  competitions: Competition[];
  fixtures: Fixture[];
  predictions: Prediction[];
  audits: PredictionAudit[];
  results: MatchResult[];
}

export async function fetchPublicDashboardData(): Promise<PublicDashboardBundle> {
  const nowIso = new Date().toISOString();
  const fallbackComps: Competition[] = DEFAULT_COMPETITIONS_CATALOG.map(
    (c) => ({ ...c, updatedAt: nowIso })
  );

  let competitions: Competition[] = fallbackComps;
  try {
    const compQ = query(
      collection(db, 'competitions'),
      where('isPublic', '==', true),
      limit(50)
    );
    const compSnap = await getDocs(compQ);
    if (!compSnap.empty) {
      const byId = new Map(fallbackComps.map((c) => [c.id, c]));
      for (const d of compSnap.docs) {
        const remote = d.data() as Competition;
        byId.set(remote.id, remote);
      }
      competitions = Array.from(byId.values()).sort(
        (a, b) => (a.priority ?? 99) - (b.priority ?? 99)
      );
    }
  } catch {
    // Keep bundled catalog if Firestore is unavailable on external static host
  }

  let fixtures: Fixture[] = [];
  try {
    const fixQ = query(
      collection(db, 'fixtures'),
      where('isPublic', '==', true),
      limit(150)
    );
    const fixSnap = await getDocs(fixQ);
    fixtures = fixSnap.docs
      .map((d) => d.data() as Fixture)
      .sort((a, b) => a.kickoffIso.localeCompare(b.kickoffIso));
  } catch {
    // Live ESPN feed populates fixtures seamlessly
  }

  let predictions: Prediction[] = [];
  try {
    const predQ = query(
      collection(db, 'predictions'),
      where('isPublic', '==', true),
      limit(150)
    );
    const predSnap = await getDocs(predQ);
    predictions = predSnap.docs
      .map((d) => d.data() as Prediction)
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  } catch {
    // Live Poisson predictions populate seamlessly
  }

  let audits: PredictionAudit[] = [];
  try {
    const auditQ = query(
      collection(db, 'prediction_audit'),
      where('isPublic', '==', true),
      limit(200)
    );
    const auditSnap = await getDocs(auditQ);
    audits = auditSnap.docs
      .map((d) => d.data() as PredictionAudit)
      .sort((a, b) => b.evaluatedAt.localeCompare(a.evaluatedAt));
  } catch {
    // Memory snapshot provides audit history on static hosts
  }

  let results: MatchResult[] = [];
  try {
    const resQ = query(
      collection(db, 'results'),
      where('isPublic', '==', true),
      limit(100)
    );
    const resSnap = await getDocs(resQ);
    results = resSnap.docs
      .map((d) => d.data() as MatchResult)
      .sort((a, b) => b.verifiedAt.localeCompare(a.verifiedAt));
  } catch {
    // Live ESPN feed supplies current scores
  }

  return { competitions, fixtures, predictions, audits, results };
}

export async function fetchCompetitionTeams(
  competitionId: string
): Promise<Team[]> {
  const nowIso = new Date().toISOString();
  const catalogTeams = (DEFAULT_TEAMS_BY_COMPETITION[competitionId] ?? []).map(
    (t) => ({ ...t, updatedAt: nowIso })
  );

  let firestoreTeams: Team[] = [];
  try {
    const q = query(
      collection(db, 'teams'),
      where('isPublic', '==', true),
      where('competitionId', '==', competitionId),
      limit(60)
    );
    const snap = await getDocs(q);
    firestoreTeams = snap.docs.map((d) => d.data() as Team);
  } catch {
    // Keep bundled teams catalog if Firestore is unavailable on external static host
  }

  const byApiTeamId = new Map<number, Team>();
  for (const t of catalogTeams) {
    byApiTeamId.set(t.apiTeamId, t);
  }
  for (const t of firestoreTeams) {
    const existing = byApiTeamId.get(t.apiTeamId);
    byApiTeamId.set(t.apiTeamId, existing ? { ...existing, ...t } : t);
  }

  return Array.from(byApiTeamId.values()).sort(
    (a, b) =>
      (a.leagueRank ?? 999) - (b.leagueRank ?? 999) ||
      a.name.localeCompare(b.name)
  );
}

export interface MatchDetailBundle {
  embargoed?: boolean;
  todayParis?: string;
  releaseDateKey?: string;
  fixture: Fixture | null;
  homeTeam: Team | null;
  awayTeam: Team | null;
  homeForm: TeamForm | null;
  awayForm: TeamForm | null;
  h2h: HeadToHead | null;
  matchStats: MatchStatistics | null;
  prediction: Prediction | null;
  aiAnalysis: AiAnalysis | null;
  prematchResearch?: PrematchResearchDossier | null;
  result: MatchResult | null;
  audit: PredictionAudit | null;
}

export async function fetchMatchDetailBundle(
  idOrSlug: string
): Promise<MatchDetailBundle> {
  let fixture: Fixture | null = null;
  try {
    const idQ = query(
      collection(db, 'fixtures'),
      where('isPublic', '==', true),
      where('id', '==', idOrSlug),
      limit(1)
    );
    const idSnap = await getDocs(idQ);
    if (!idSnap.empty) {
      fixture = idSnap.docs[0].data() as Fixture;
    } else {
      const slugQ = query(
        collection(db, 'fixtures'),
        where('isPublic', '==', true),
        where('slug', '==', idOrSlug),
        limit(1)
      );
      const slugSnap = await getDocs(slugQ);
      if (!slugSnap.empty) {
        fixture = slugSnap.docs[0].data() as Fixture;
      }
    }
  } catch {
    // Fall back to public live match endpoint if Firestore lookup is unavailable
  }

  if (!fixture) {
    if (!relativeApiUnavailable) {
      try {
        const res = await fetch(
          resolvePublicApiUrl(
            `/api/public/match/${encodeURIComponent(idOrSlug)}`
          )
        );
        if (res.ok && isJsonResponse(res)) {
          return (await res.json()) as MatchDetailBundle;
        }
        markApiUnavailableIfMissing(res);
      } catch {
        if (!PUBLIC_API_BASE) relativeApiUnavailable = true;
      }
    }
    try {
      const fallback = await fetchEspnClientMatchDetail(idOrSlug);
      if (fallback) return fallback;
    } catch {
      // Return empty bundle below if not found anywhere
    }
    return {
      fixture: null,
      homeTeam: null,
      awayTeam: null,
      homeForm: null,
      awayForm: null,
      h2h: null,
      matchStats: null,
      prediction: null,
      aiAnalysis: null,
      result: null,
      audit: null,
    };
  }

  const fId = fixture.id;
  const safeGet = async <T>(col: string, docId: string): Promise<T | null> => {
    try {
      const s = await getDoc(doc(db, col, docId));
      return s.exists() ? (s.data() as T) : null;
    } catch {
      return null;
    }
  };

  const [
    homeTeamScoped,
    homeTeamLegacy,
    awayTeamScoped,
    awayTeamLegacy,
    homeForm,
    awayForm,
    h2h,
    matchStats,
    prediction,
    aiAnalysis,
    result,
    audit,
  ] = await Promise.all([
    safeGet<Team>('teams', `${fixture.competitionId}-${fixture.homeTeamId}`),
    safeGet<Team>('teams', fixture.homeTeamId),
    safeGet<Team>('teams', `${fixture.competitionId}-${fixture.awayTeamId}`),
    safeGet<Team>('teams', fixture.awayTeamId),
    safeGet<TeamForm>('team_form', `${fId}-home`),
    safeGet<TeamForm>('team_form', `${fId}-away`),
    safeGet<HeadToHead>('head_to_head', fId),
    safeGet<MatchStatistics>('match_statistics', fId),
    safeGet<Prediction>('predictions', fId),
    safeGet<AiAnalysis>('ai_analyses', fId),
    safeGet<MatchResult>('results', fId),
    safeGet<PredictionAudit>('prediction_audit', fId),
  ]);
  const homeTeam = homeTeamScoped ?? homeTeamLegacy;
  const awayTeam = awayTeamScoped ?? awayTeamLegacy;

  const todayParis = getParisDateKey();
  if (!isMatchReleasedForDay(fixture.dateKey, todayParis, fixture.stateCategory)) {
    return {
      embargoed: true,
      todayParis,
      releaseDateKey: fixture.dateKey,
      fixture: { ...fixture, hasPrediction: false, hasAnalysis: false },
      homeTeam,
      awayTeam,
      homeForm: null,
      awayForm: null,
      h2h: null,
      matchStats: null,
      prediction: null,
      aiAnalysis: null,
      prematchResearch: null,
      result: null,
      audit: null,
    };
  }

  return {
    embargoed: false,
    todayParis,
    releaseDateKey: fixture.dateKey,
    fixture,
    homeTeam,
    awayTeam,
    homeForm,
    awayForm,
    h2h,
    matchStats,
    prediction,
    aiAnalysis,
    prematchResearch: null,
    result,
    audit,
  };
}

export async function saveCompetitionsToFirestore(
  comps: Competition[]
): Promise<void> {
  try {
    const batch = writeBatch(db);
    for (const comp of comps) {
      batch.set(doc(db, 'competitions', comp.id), comp, { merge: true });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'competitions');
  }
}

export async function saveTeamsToFirestore(teams: Team[]): Promise<void> {
  if (teams.length === 0) return;
  try {
    for (let i = 0; i < teams.length; i += 400) {
      const batch = writeBatch(db);
      for (const team of teams.slice(i, i + 400)) {
        batch.set(doc(db, 'teams', team.id), team, { merge: true });
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'teams');
  }
}

export async function saveSyncedFixturesAndTeams(
  fixtures: Fixture[],
  teams: Team[],
  updatedCompCounts: Record<string, number>,
  existingComps: Competition[]
): Promise<void> {
  try {
    const nowIso = new Date().toISOString();
    // Preserve existing hasPrediction / hasAnalysis flags so re-syncing never wipes analysis state
    const existingFlags = new Map<
      string,
      { hasPrediction: boolean; hasAnalysis: boolean }
    >();
    for (const f of fixtures) {
      const snap = await getDoc(doc(db, 'fixtures', f.id));
      if (snap.exists()) {
        const d = snap.data() as Fixture;
        existingFlags.set(f.id, {
          hasPrediction: Boolean(d.hasPrediction),
          hasAnalysis: Boolean(d.hasAnalysis),
        });
      }
    }

    const items: Array<{ col: string; id: string; data: Record<string, unknown> }> = [];
    for (const f of fixtures) {
      const flags = existingFlags.get(f.id);
      items.push({
        col: 'fixtures',
        id: f.id,
        data: {
          ...f,
          hasPrediction: flags?.hasPrediction ?? f.hasPrediction,
          hasAnalysis: flags?.hasAnalysis ?? f.hasAnalysis,
          updatedAt: nowIso,
        },
      });
    }
    for (const t of teams) {
      items.push({
        col: 'teams',
        id: t.id,
        data: { ...t, updatedAt: nowIso },
      });
    }
    for (const comp of existingComps) {
      if (updatedCompCounts[comp.id] !== undefined) {
        items.push({
          col: 'competitions',
          id: comp.id,
          data: {
            ...comp,
            standingsCount: updatedCompCounts[comp.id],
            updatedAt: nowIso,
          },
        });
      }
    }

    // Commit in chunks of 400 to respect Firestore 500-op batch cap
    for (let i = 0; i < items.length; i += 400) {
      const batch = writeBatch(db);
      for (const item of items.slice(i, i + 400)) {
        if (item.col === 'teams' || item.col === 'competitions') {
          batch.set(doc(db, item.col, item.id), item.data, { merge: true });
        } else {
          batch.set(doc(db, item.col, item.id), item.data);
        }
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'fixtures/teams');
  }
}

export async function saveAnalysisBundleToFirestore(
  fixture: Fixture,
  engine: EngineOutput,
  aiAnalysis: AiAnalysis | null
): Promise<{ predictionSaved: boolean; alreadyImmutable: boolean }> {
  try {
    const existingPred = await getDoc(doc(db, 'predictions', fixture.id));
    if (existingPred.exists()) {
      return { predictionSaved: false, alreadyImmutable: true };
    }

    const batch = writeBatch(db);
    batch.set(doc(db, 'team_form', engine.homeForm.id), engine.homeForm);
    batch.set(doc(db, 'team_form', engine.awayForm.id), engine.awayForm);
    batch.set(doc(db, 'head_to_head', engine.h2h.id), engine.h2h);
    batch.set(doc(db, 'match_statistics', engine.matchStats.id), engine.matchStats);
    batch.set(doc(db, 'predictions', engine.prediction.id), engine.prediction);

    if (aiAnalysis) {
      batch.set(doc(db, 'ai_analyses', aiAnalysis.id), aiAnalysis);
    }

    const initialAudit: PredictionAudit = {
      id: engine.prediction.id,
      fixtureId: fixture.id,
      predictionId: engine.prediction.id,
      competitionId: fixture.competitionId,
      competitionName: fixture.competitionName,
      homeTeamName: fixture.homeTeamName,
      awayTeamName: fixture.awayTeamName,
      dateKey: fixture.dateKey,
      kickoffIso: fixture.kickoffIso,
      officialScore:
        fixture.goalsHome !== null &&
        fixture.goalsHome !== undefined &&
        fixture.goalsAway !== null &&
        fixture.goalsAway !== undefined
          ? `${fixture.goalsHome}-${fixture.goalsAway}`
          : null,
      predicted1X2: engine.prediction.predicted1X2,
      probHome: engine.prediction.probHome,
      probDraw: engine.prediction.probDraw,
      probAway: engine.prediction.probAway,
      overallStatus:
        engine.prediction.status === 'insufficient_data'
          ? 'NON ÉVALUABLE'
          : 'EN ATTENTE',
      brierScore1X2: null,
      evaluatedAt: new Date().toISOString(),
      isPublic: true,
    };
    batch.set(doc(db, 'prediction_audit', initialAudit.id), initialAudit);

    const updatedFixture: Fixture = {
      ...fixture,
      hasPrediction: engine.prediction.status === 'published',
      hasAnalysis: Boolean(aiAnalysis),
      updatedAt: new Date().toISOString(),
    };
    batch.set(doc(db, 'fixtures', fixture.id), updatedFixture);

    await batch.commit();
    return { predictionSaved: true, alreadyImmutable: false };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `predictions/${fixture.id}`);
  }
}

export async function saveVerificationResultsToFirestore(
  items: Array<{
    fixture: Fixture;
    result: MatchResult;
    audit: PredictionAudit;
  }>
): Promise<void> {
  if (items.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const item of items) {
      batch.set(doc(db, 'fixtures', item.fixture.id), item.fixture);
      batch.set(doc(db, 'results', item.result.id), item.result);
      batch.set(doc(db, 'prediction_audit', item.audit.id), item.audit);
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'prediction_audit');
  }
}

export async function fetchAdminConsoleData(): Promise<{
  settings: SystemSettings | null;
  logs: SynchronizationLog[];
  admins: AdminUser[];
}> {
  let settings: SystemSettings | null = null;
  try {
    const snap = await getDoc(doc(db, 'system_settings', 'main'));
    if (snap.exists()) settings = snap.data() as SystemSettings;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'system_settings/main');
  }

  let logs: SynchronizationLog[] = [];
  try {
    const q = query(
      collection(db, 'synchronization_logs'),
      orderBy('createdAt', 'desc'),
      limit(40)
    );
    const snap = await getDocs(q);
    logs = snap.docs.map((d) => d.data() as SynchronizationLog);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'synchronization_logs');
  }

  let admins: AdminUser[] = [];
  try {
    const q = query(collection(db, 'admins'), limit(30));
    const snap = await getDocs(q);
    admins = snap.docs.map((d) => d.data() as AdminUser);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admins');
  }

  return { settings, logs, admins };
}

export async function saveSystemSettingsMetadata(
  settings: SystemSettings
): Promise<void> {
  try {
    await setDoc(doc(db, 'system_settings', 'main'), settings);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'system_settings/main');
  }
}

export async function appendSyncLog(log: SynchronizationLog): Promise<void> {
  try {
    await setDoc(doc(db, 'synchronization_logs', log.id), log);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `synchronization_logs/${log.id}`);
  }
}

export async function saveAdminUserRecord(admin: AdminUser): Promise<void> {
  try {
    await setDoc(doc(db, 'admins', admin.uid), admin);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `admins/${admin.uid}`);
  }
}
