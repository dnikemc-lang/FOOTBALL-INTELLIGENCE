import fs from 'node:fs';
import path from 'node:path';
import type { CalibrationFactors } from '../src/engine/poisson';
import type {
  ExpertMemorySnapshot,
  Fixture,
  LeagueLearningStat,
  LearningRecord,
  Prediction,
  TeamBiasStat,
} from '../src/types/football';

const MEMORY_FILE = path.resolve(process.cwd(), '.server-expert-memory.json');
const MAX_RECORDS = 1500;

interface MemoryStore {
  version: number;
  updatedAt: string;
  lastScanAt: string | null;
  records: Record<string, LearningRecord>;
}

let storeCache: MemoryStore | null = null;

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function round3(val: number): number {
  return Math.round(val * 1000) / 1000;
}

function loadStore(): MemoryStore {
  if (storeCache) return storeCache;
  try {
    if (fs.existsSync(MEMORY_FILE)) {
      const parsed = JSON.parse(
        fs.readFileSync(MEMORY_FILE, 'utf8')
      ) as Partial<MemoryStore>;
      if (parsed && typeof parsed === 'object' && parsed.records) {
        storeCache = {
          version: 1,
          updatedAt: parsed.updatedAt ?? new Date().toISOString(),
          lastScanAt: parsed.lastScanAt ?? null,
          records: parsed.records,
        };
        return storeCache;
      }
    }
  } catch {
    // Recreate empty store if corrupted
  }
  storeCache = {
    version: 1,
    updatedAt: new Date().toISOString(),
    lastScanAt: null,
    records: {},
  };
  return storeCache;
}

function persistStore(store: MemoryStore): void {
  try {
    // Prune oldest verified records if file grows beyond limit
    const keys = Object.keys(store.records);
    if (keys.length > MAX_RECORDS) {
      const sorted = keys
        .map((k) => store.records[k])
        .sort((a, b) => a.kickoffIso.localeCompare(b.kickoffIso));
      const toRemove = sorted.length - MAX_RECORDS;
      for (let i = 0; i < toRemove; i++) {
        delete store.records[sorted[i].fixtureId];
      }
    }
    store.updatedAt = new Date().toISOString();
    fs.writeFileSync(MEMORY_FILE, JSON.stringify(store, null, 2), 'utf8');
  } catch {
    // Non-fatal in read-only edge cases
  }
}

export function markLearningScanCompleted(): void {
  const store = loadStore();
  store.lastScanAt = new Date().toISOString();
  persistStore(store);
}

function evaluateVerdictSelection(
  shortLabel: string,
  goalsHome: number,
  goalsAway: number
): 'VALIDÉE' | 'ÉCHOUÉE' {
  const total = goalsHome + goalsAway;
  switch (shortLabel) {
    case '1X':
      return goalsHome >= goalsAway ? 'VALIDÉE' : 'ÉCHOUÉE';
    case 'X2':
      return goalsAway >= goalsHome ? 'VALIDÉE' : 'ÉCHOUÉE';
    case '12':
      return goalsHome !== goalsAway ? 'VALIDÉE' : 'ÉCHOUÉE';
    case '+1,5 buts':
      return total >= 2 ? 'VALIDÉE' : 'ÉCHOUÉE';
    case '-3,5 buts':
      return total <= 3 ? 'VALIDÉE' : 'ÉCHOUÉE';
    case 'DNB 1':
      return goalsHome >= goalsAway ? 'VALIDÉE' : 'ÉCHOUÉE';
    case 'DNB 2':
      return goalsAway >= goalsHome ? 'VALIDÉE' : 'ÉCHOUÉE';
    case 'Dom +0,5':
      return goalsHome >= 1 ? 'VALIDÉE' : 'ÉCHOUÉE';
    case 'Ext +0,5':
      return goalsAway >= 1 ? 'VALIDÉE' : 'ÉCHOUÉE';
    default:
      return goalsHome >= goalsAway ? 'VALIDÉE' : 'ÉCHOUÉE';
  }
}

function buildLessonNote(
  rec: LearningRecord,
  gh: number,
  ga: number,
  outcome1X2: 'VALIDÉE' | 'ÉCHOUÉE',
  outcomeVerdict: 'VALIDÉE' | 'ÉCHOUÉE'
): string {
  const totalActual = gh + ga;
  const totalExpected = round2(rec.expectedGoalsHome + rec.expectedGoalsAway);
  const diffTotal = round2(totalActual - totalExpected);

  if (outcomeVerdict === 'VALIDÉE' && outcome1X2 === 'VALIDÉE') {
    return `Modèle précis : verdict ${rec.verdictShortLabel} et issue 1X2 confirmés (${gh}-${ga}, xG attendu ${totalExpected}).`;
  }
  if (outcomeVerdict === 'VALIDÉE' && outcome1X2 === 'ÉCHOUÉE') {
    return `La couverture faible risque (${rec.verdictShortLabel}) a protégé la sélection malgré une issue 1X2 différente (${gh}-${ga} vs préd. ${rec.predicted1X2}).`;
  }
  if (Math.abs(diffTotal) >= 1.8) {
    const dir =
      diffTotal > 0 ? 'sous-estimé le volume de buts' : 'surestimé le volume de buts';
    return `Auto-critique : le modèle a ${dir} (${gh}-${ga} réel vs ${totalExpected} xG prévu). Pondération offensive réajustée.`;
  }
  if (gh === ga && rec.predicted1X2 !== 'X') {
    return `Auto-critique : match nul imprévu (${gh}-${ga}) alors que ${rec.predicted1X2} dominait. Renforcer la prudence double chance sur ce duel.`;
  }
  return `Auto-critique : surprise sur ${rec.homeTeamName} vs ${rec.awayTeamName} (${gh}-${ga} vs score indicatif ${rec.indicativeScore}). Verdict ${rec.verdictShortLabel} manqué.`;
}

export function recordExpertPrediction(
  fixture: Fixture,
  prediction: Prediction
): void {
  if (prediction.status !== 'published' || prediction.predicted1X2 === 'INSUFFICIENT') {
    return;
  }
  if (!prediction.expertVerdict) return;

  const store = loadStore();
  const existing = store.records[fixture.id];
  // Never overwrite a verified record (immutability of audit history)
  if (existing && existing.status === 'VERIFIED') {
    return;
  }

  // Only lock pre-match or keep existing pending prediction locked before kickoff
  if (existing && existing.status === 'PENDING') {
    return;
  }

  // Do not invent pre-match prediction for already-finished matches
  if (fixture.stateCategory === 'finished') {
    return;
  }

  store.records[fixture.id] = {
    fixtureId: fixture.id,
    slug: fixture.slug,
    competitionId: fixture.competitionId,
    competitionName: fixture.competitionName,
    homeTeamName: fixture.homeTeamName,
    awayTeamName: fixture.awayTeamName,
    dateKey: fixture.dateKey,
    kickoffIso: fixture.kickoffIso,
    predicted1X2: prediction.predicted1X2,
    probHome: prediction.probHome,
    probDraw: prediction.probDraw,
    probAway: prediction.probAway,
    expectedGoalsHome: prediction.expectedGoalsHome,
    expectedGoalsAway: prediction.expectedGoalsAway,
    indicativeScore: prediction.indicativeScore ?? '1-1',
    over25Prob: prediction.overUnder?.over25 ?? 50,
    verdictSelection: prediction.expertVerdict.selection,
    verdictShortLabel: prediction.expertVerdict.shortLabel,
    verdictMarket: prediction.expertVerdict.market,
    verdictProbability: prediction.expertVerdict.probability,
    verdictRiskLevel: prediction.expertVerdict.riskLevel,
    verdictCombinable: prediction.expertVerdict.combinable,
    recordedAt: new Date().toISOString(),
    status: 'PENDING',
  };

  persistStore(store);
}

export function verifyPendingWithFixtures(fixtures: Fixture[]): number {
  const store = loadStore();
  let newlyVerified = 0;

  for (const f of fixtures) {
    if (f.stateCategory !== 'finished') continue;
    if (
      f.goalsHome === null ||
      f.goalsHome === undefined ||
      f.goalsAway === null ||
      f.goalsAway === undefined
    ) {
      continue;
    }

    const rec = store.records[f.id];
    if (!rec || rec.status === 'VERIFIED') continue;

    const gh = f.goalsHome;
    const ga = f.goalsAway;
    const actual1X2: '1' | 'X' | '2' =
      gh > ga ? '1' : gh === ga ? 'X' : '2';

    const outcome1X2: 'VALIDÉE' | 'ÉCHOUÉE' =
      rec.predicted1X2 === actual1X2 ? 'VALIDÉE' : 'ÉCHOUÉE';
    const outcomeVerdict = evaluateVerdictSelection(
      rec.verdictShortLabel,
      gh,
      ga
    );
    const total = gh + ga;
    const predictedOver25 = rec.over25Prob >= 50;
    const outcomeOver25: 'VALIDÉE' | 'ÉCHOUÉE' =
      (predictedOver25 && total >= 3) || (!predictedOver25 && total <= 2)
        ? 'VALIDÉE'
        : 'ÉCHOUÉE';
    const outcomeExactScore: 'VALIDÉE' | 'ÉCHOUÉE' =
      rec.indicativeScore === `${gh}-${ga}` ? 'VALIDÉE' : 'ÉCHOUÉE';

    const pH = rec.probHome / 100;
    const pD = rec.probDraw / 100;
    const pA = rec.probAway / 100;
    const oH = actual1X2 === '1' ? 1 : 0;
    const oD = actual1X2 === 'X' ? 1 : 0;
    const oA = actual1X2 === '2' ? 1 : 0;
    const brier = round3(
      Math.pow(pH - oH, 2) + Math.pow(pD - oD, 2) + Math.pow(pA - oA, 2)
    );

    rec.status = 'VERIFIED';
    rec.actualGoalsHome = gh;
    rec.actualGoalsAway = ga;
    rec.actualScore = `${gh}-${ga}`;
    rec.outcome1X2 = outcome1X2;
    rec.outcomeVerdict = outcomeVerdict;
    rec.outcomeOver25 = outcomeOver25;
    rec.outcomeExactScore = outcomeExactScore;
    rec.brierScore = brier;
    rec.lessonNote = buildLessonNote(rec, gh, ga, outcome1X2, outcomeVerdict);
    rec.verifiedAt = new Date().toISOString();
    newlyVerified += 1;
  }

  if (newlyVerified > 0) {
    persistStore(store);
  }
  return newlyVerified;
}

export function getCalibrationForMatch(
  competitionId: string,
  homeTeamName: string,
  awayTeamName: string
): CalibrationFactors | undefined {
  const store = loadStore();
  const verified = Object.values(store.records).filter(
    (r) =>
      r.status === 'VERIFIED' &&
      r.actualGoalsHome !== null &&
      r.actualGoalsHome !== undefined &&
      r.actualGoalsAway !== null &&
      r.actualGoalsAway !== undefined
  );
  if (verified.length < 3) return undefined;

  const leagueMatches = verified.filter((r) => r.competitionId === competitionId);
  let homeDeltaSum = 0;
  let awayDeltaSum = 0;
  let weightSum = 0;
  const notes: string[] = [];

  if (leagueMatches.length >= 3) {
    const lHomeBias =
      leagueMatches.reduce(
        (acc, r) => acc + ((r.actualGoalsHome ?? 0) - r.expectedGoalsHome),
        0
      ) / leagueMatches.length;
    const lAwayBias =
      leagueMatches.reduce(
        (acc, r) => acc + ((r.actualGoalsAway ?? 0) - r.expectedGoalsAway),
        0
      ) / leagueMatches.length;
    homeDeltaSum += lHomeBias * 0.55;
    awayDeltaSum += lAwayBias * 0.55;
    weightSum += 1;
    if (Math.abs(lHomeBias + lAwayBias) >= 0.25) {
      notes.push(
        `Ajustement ligue (${leagueMatches.length} matchs vérifiés) : biais buts ${lHomeBias + lAwayBias > 0 ? '+' : ''}${round2(lHomeBias + lAwayBias)}.`
      );
    }
  }

  const homeTeamHistory = verified.filter(
    (r) => r.homeTeamName === homeTeamName || r.awayTeamName === homeTeamName
  );
  if (homeTeamHistory.length >= 2) {
    const bias =
      homeTeamHistory.reduce((acc, r) => {
        const actual =
          r.homeTeamName === homeTeamName
            ? (r.actualGoalsHome ?? 0)
            : (r.actualGoalsAway ?? 0);
        const exp =
          r.homeTeamName === homeTeamName
            ? r.expectedGoalsHome
            : r.expectedGoalsAway;
        return acc + (actual - exp);
      }, 0) / homeTeamHistory.length;
    homeDeltaSum += bias * 0.4;
    weightSum += 0.8;
    if (Math.abs(bias) >= 0.3) {
      notes.push(
        `Calibration ${homeTeamName} : ${bias > 0 ? '+' : ''}${round2(bias)} but/match.`
      );
    }
  }

  const awayTeamHistory = verified.filter(
    (r) => r.homeTeamName === awayTeamName || r.awayTeamName === awayTeamName
  );
  if (awayTeamHistory.length >= 2) {
    const bias =
      awayTeamHistory.reduce((acc, r) => {
        const actual =
          r.homeTeamName === awayTeamName
            ? (r.actualGoalsHome ?? 0)
            : (r.actualGoalsAway ?? 0);
        const exp =
          r.homeTeamName === awayTeamName
            ? r.expectedGoalsHome
            : r.expectedGoalsAway;
        return acc + (actual - exp);
      }, 0) / awayTeamHistory.length;
    awayDeltaSum += bias * 0.4;
    weightSum += 0.8;
    if (Math.abs(bias) >= 0.3) {
      notes.push(
        `Calibration ${awayTeamName} : ${bias > 0 ? '+' : ''}${round2(bias)} but/match.`
      );
    }
  }

  if (weightSum === 0) return undefined;

  const homeGoalFactor = round3(
    clamp(1 + (homeDeltaSum / weightSum) * 0.08, 0.9, 1.1)
  );
  const awayGoalFactor = round3(
    clamp(1 + (awayDeltaSum / weightSum) * 0.08, 0.9, 1.1)
  );

  if (Math.abs(homeGoalFactor - 1) < 0.005 && Math.abs(awayGoalFactor - 1) < 0.005) {
    return undefined;
  }

  return {
    homeGoalFactor,
    awayGoalFactor,
    note: notes.join(' ') || 'Auto-calibration active basée sur les matchs vérifiés.',
  };
}

export function getLessonsForTeamsAndLeague(
  competitionId: string,
  homeTeamName: string,
  awayTeamName: string
): string[] {
  const store = loadStore();
  const verified = Object.values(store.records)
    .filter((r) => r.status === 'VERIFIED')
    .sort((a, b) => (b.verifiedAt ?? '').localeCompare(a.verifiedAt ?? ''));

  const lessons: string[] = [];
  const teamMatches = verified.filter(
    (r) =>
      r.homeTeamName === homeTeamName ||
      r.awayTeamName === homeTeamName ||
      r.homeTeamName === awayTeamName ||
      r.awayTeamName === awayTeamName
  );
  for (const r of teamMatches.slice(0, 4)) {
    if (r.lessonNote) {
      lessons.push(
        `[${r.homeTeamName} ${r.actualScore} ${r.awayTeamName}] ${r.lessonNote}`
      );
    }
  }

  const leagueMissed = verified.filter(
    (r) =>
      r.competitionId === competitionId &&
      r.outcomeVerdict === 'ÉCHOUÉE' &&
      !teamMatches.some((tm) => tm.fixtureId === r.fixtureId)
  );
  for (const r of leagueMissed.slice(0, 2)) {
    if (r.lessonNote) {
      lessons.push(
        `[${r.competitionName} - ${r.homeTeamName} ${r.actualScore} ${r.awayTeamName}] ${r.lessonNote}`
      );
    }
  }

  if (lessons.length === 0) {
    lessons.push(
      "Aucune erreur passée enregistrée sur ces deux équipes pour l'instant : le système enregistre automatiquement chaque pronostic d'avant-match pour s'auto-évaluer après le coup de sifflet final."
    );
  }
  return lessons;
}

export function getPublicLearningSnapshot(): ExpertMemorySnapshot {
  const store = loadStore();
  const all = Object.values(store.records);
  const verified = all
    .filter((r) => r.status === 'VERIFIED')
    .sort((a, b) => (b.verifiedAt ?? b.kickoffIso).localeCompare(a.verifiedAt ?? a.kickoffIso));
  const pending = all
    .filter((r) => r.status === 'PENDING')
    .sort((a, b) => a.kickoffIso.localeCompare(b.kickoffIso));

  const hit1X2 = verified.filter((r) => r.outcome1X2 === 'VALIDÉE').length;
  const hitVerdict = verified.filter((r) => r.outcomeVerdict === 'VALIDÉE').length;
  const combVerified = verified.filter((r) => r.verdictCombinable);
  const hitCombinable = combVerified.filter(
    (r) => r.outcomeVerdict === 'VALIDÉE'
  ).length;
  const briers = verified
    .map((r) => r.brierScore)
    .filter((v): v is number => typeof v === 'number');

  // League stats
  const leagueMap = new Map<string, LearningRecord[]>();
  for (const r of verified) {
    const arr = leagueMap.get(r.competitionId) ?? [];
    arr.push(r);
    leagueMap.set(r.competitionId, arr);
  }
  const leagueStats: LeagueLearningStat[] = Array.from(leagueMap.entries())
    .map(([compId, list]) => {
      const h1 = list.filter((r) => r.outcome1X2 === 'VALIDÉE').length;
      const hv = list.filter((r) => r.outcomeVerdict === 'VALIDÉE').length;
      const bs = list
        .map((r) => r.brierScore)
        .filter((v): v is number => typeof v === 'number');
      const hBias =
        list.reduce(
          (acc, r) => acc + ((r.actualGoalsHome ?? 0) - r.expectedGoalsHome),
          0
        ) / list.length;
      const aBias =
        list.reduce(
          (acc, r) => acc + ((r.actualGoalsAway ?? 0) - r.expectedGoalsAway),
          0
        ) / list.length;
      return {
        competitionId: compId,
        competitionName: list[0].competitionName,
        evaluated: list.length,
        hit1X2: h1,
        hitRate1X2: round2((h1 / list.length) * 100),
        hitVerdict: hv,
        hitRateVerdict: round2((hv / list.length) * 100),
        avgBrier: bs.length
          ? round3(bs.reduce((a, b) => a + b, 0) / bs.length)
          : 0,
        homeGoalBias: round2(hBias),
        awayGoalBias: round2(aBias),
        totalGoalBias: round2(hBias + aBias),
      };
    })
    .sort((a, b) => b.evaluated - a.evaluated);

  // Team bias stats (top tracked clubs)
  const teamMap = new Map<
    string,
    { comp: string; evaluated: number; hitVerdict: number; biasFor: number; biasAgainst: number }
  >();
  for (const r of verified) {
    const updateTeam = (name: string, actualF: number, expF: number, actualA: number, expA: number) => {
      const cur = teamMap.get(name) ?? {
        comp: r.competitionName,
        evaluated: 0,
        hitVerdict: 0,
        biasFor: 0,
        biasAgainst: 0,
      };
      cur.evaluated += 1;
      if (r.outcomeVerdict === 'VALIDÉE') cur.hitVerdict += 1;
      cur.biasFor += actualF - expF;
      cur.biasAgainst += actualA - expA;
      teamMap.set(name, cur);
    };
    updateTeam(
      r.homeTeamName,
      r.actualGoalsHome ?? 0,
      r.expectedGoalsHome,
      r.actualGoalsAway ?? 0,
      r.expectedGoalsAway
    );
    updateTeam(
      r.awayTeamName,
      r.actualGoalsAway ?? 0,
      r.expectedGoalsAway,
      r.actualGoalsHome ?? 0,
      r.expectedGoalsHome
    );
  }

  const teamBiases: TeamBiasStat[] = Array.from(teamMap.entries())
    .map(([teamName, st]) => {
      const avgFor = round2(st.biasFor / st.evaluated);
      const avgAgainst = round2(st.biasAgainst / st.evaluated);
      let note = 'Comportement conforme au modèle Poisson.';
      if (avgFor >= 0.45) note = 'Attaque plus efficace que prévu par les xG récents.';
      else if (avgFor <= -0.45) note = 'Sous-efficacité offensive détectée.';
      else if (avgAgainst >= 0.45) note = 'Défense plus perméable que prévu.';
      else if (avgAgainst <= -0.45) note = 'Solidité défensive supérieure aux attentes.';
      return {
        teamName,
        competitionName: st.comp,
        evaluated: st.evaluated,
        hitVerdict: st.hitVerdict,
        goalBiasFor: avgFor,
        goalBiasAgainst: avgAgainst,
        note,
      };
    })
    .sort((a, b) => b.evaluated - a.evaluated)
    .slice(0, 12);

  const activeLessons: string[] = [];
  for (const ls of leagueStats.slice(0, 4)) {
    if (ls.evaluated >= 2 && Math.abs(ls.totalGoalBias) >= 0.3) {
      activeLessons.push(
        `${ls.competitionName} : le modèle ${ls.totalGoalBias > 0 ? 'sous-estime' : 'surestime'} les buts totaux de ${Math.abs(ls.totalGoalBias)} but/match (${ls.evaluated} matchs vérifiés).`
      );
    }
  }
  for (const r of verified.filter((v) => v.outcomeVerdict === 'ÉCHOUÉE').slice(0, 4)) {
    if (r.lessonNote) activeLessons.push(`${r.homeTeamName} vs ${r.awayTeamName} (${r.actualScore}) : ${r.lessonNote}`);
  }
  if (activeLessons.length === 0 && verified.length > 0) {
    activeLessons.push(
      `Calibration stable sur ${verified.length} rencontre(s) vérifiée(s) : taux de réussite verdict Expert ${round2((hitVerdict / verified.length) * 100)}%.`
    );
  }
  if (activeLessons.length === 0 && pending.length > 0) {
    activeLessons.push(
      `${pending.length} prédiction(s) d'avant-match verrouillée(s) en mémoire. Le moteur d'auto-apprentissage vérifiera automatiquement les scores dès la fin des rencontres.`
    );
  }

  return {
    updatedAt: store.updatedAt,
    lastScanAt: store.lastScanAt,
    totalTracked: all.length,
    totalPending: pending.length,
    totalVerified: verified.length,
    hit1X2,
    hitRate1X2: verified.length ? round2((hit1X2 / verified.length) * 100) : null,
    hitVerdict,
    hitRateVerdict: verified.length ? round2((hitVerdict / verified.length) * 100) : null,
    hitCombinable,
    totalCombinableVerified: combVerified.length,
    hitRateCombinable: combVerified.length
      ? round2((hitCombinable / combVerified.length) * 100)
      : null,
    avgBrierScore: briers.length
      ? round3(briers.reduce((a, b) => a + b, 0) / briers.length)
      : null,
    leagueStats,
    teamBiases,
    activeLessons: activeLessons.slice(0, 8),
    recentVerified: verified.slice(0, 40),
    recentPending: pending.slice(0, 40),
  };
}
