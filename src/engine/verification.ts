import type {
  Fixture,
  MarketOutcome,
  Prediction,
  PredictionAudit,
  VerificationStatus,
} from '../types/football';

const FINISHED_STATUSES = new Set(['FT', 'AET', 'PEN']);
const CANCELLED_STATUSES = new Set(['CANC', 'AWD', 'WO']);
const PENDING_STATUSES = new Set([
  'TBD',
  'NS',
  '1H',
  'HT',
  '2H',
  'ET',
  'BT',
  'P',
  'LIVE',
  'PST',
  'SUSP',
  'INT',
  'ABD',
]);

function round4(val: number): number {
  return Math.round(val * 10000) / 10000;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function evaluateFixturePrediction(
  fixture: Fixture,
  prediction: Prediction
): PredictionAudit {
  const nowIso = new Date().toISOString();
  const base: PredictionAudit = {
    id: prediction.id,
    fixtureId: fixture.id,
    predictionId: prediction.id,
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
    predicted1X2: prediction.predicted1X2,
    probHome: prediction.probHome,
    probDraw: prediction.probDraw,
    probAway: prediction.probAway,
    overallStatus: 'EN ATTENTE',
    brierScore1X2: null,
    evaluatedAt: nowIso,
    isPublic: true,
  };

  if (prediction.status === 'insufficient_data' || prediction.predicted1X2 === 'INSUFFICIENT') {
    return {
      ...base,
      overallStatus: 'NON ÉVALUABLE',
    };
  }

  if (CANCELLED_STATUSES.has(fixture.statusShort)) {
    return {
      ...base,
      overallStatus: 'ANNULÉE',
    };
  }

  // Postponed (PST), Interrupted (INT), Suspended (SUSP), Abandoned (ABD), or ongoing -> NEVER marked failed
  if (
    PENDING_STATUSES.has(fixture.statusShort) ||
    !FINISHED_STATUSES.has(fixture.statusShort)
  ) {
    return {
      ...base,
      overallStatus: 'EN ATTENTE',
    };
  }

  const gh = fixture.goalsHome;
  const ga = fixture.goalsAway;

  if (gh === null || gh === undefined || ga === null || ga === undefined) {
    return {
      ...base,
      overallStatus: 'NON ÉVALUABLE',
    };
  }

  const actual1X2: '1' | 'X' | '2' = gh > ga ? '1' : gh < ga ? '2' : 'X';
  const totalGoals = gh + ga;
  const actualBtts = gh > 0 && ga > 0 ? 'OUI' : 'NON';

  const marketResults: Record<string, MarketOutcome> = {};

  marketResults['1X2'] = {
    predicted: prediction.predicted1X2,
    actual: actual1X2,
    status: prediction.predicted1X2 === actual1X2 ? 'VALIDÉE' : 'ÉCHOUÉE',
  };

  if (prediction.doubleChance) {
    const rec = prediction.doubleChance.recommended;
    const hit =
      (rec === '1X' && (actual1X2 === '1' || actual1X2 === 'X')) ||
      (rec === 'X2' && (actual1X2 === 'X' || actual1X2 === '2')) ||
      (rec === '12' && (actual1X2 === '1' || actual1X2 === '2'));
    marketResults['doubleChance'] = {
      predicted: rec,
      actual: actual1X2,
      status: hit ? 'VALIDÉE' : 'ÉCHOUÉE',
    };
  }

  if (prediction.overUnder) {
    const pred15 = prediction.overUnder.over15 >= 50 ? '+1.5' : '-1.5';
    const act15 = totalGoals >= 2 ? '+1.5' : '-1.5';
    marketResults['overUnder15'] = {
      predicted: pred15,
      actual: act15,
      status: pred15 === act15 ? 'VALIDÉE' : 'ÉCHOUÉE',
    };

    const pred25 = prediction.overUnder.over25 >= 50 ? '+2.5' : '-2.5';
    const act25 = totalGoals >= 3 ? '+2.5' : '-2.5';
    marketResults['overUnder25'] = {
      predicted: pred25,
      actual: act25,
      status: pred25 === act25 ? 'VALIDÉE' : 'ÉCHOUÉE',
    };

    const pred35 = prediction.overUnder.over35 >= 50 ? '+3.5' : '-3.5';
    const act35 = totalGoals >= 4 ? '+3.5' : '-3.5';
    marketResults['overUnder35'] = {
      predicted: pred35,
      actual: act35,
      status: pred35 === act35 ? 'VALIDÉE' : 'ÉCHOUÉE',
    };
  }

  if (prediction.btts) {
    marketResults['btts'] = {
      predicted: prediction.btts.recommended,
      actual: actualBtts,
      status: prediction.btts.recommended === actualBtts ? 'VALIDÉE' : 'ÉCHOUÉE',
    };
  }

  if (prediction.indicativeScore) {
    const actualScore = `${gh}-${ga}`;
    marketResults['indicativeScore'] = {
      predicted: prediction.indicativeScore,
      actual: actualScore,
      status: prediction.indicativeScore === actualScore ? 'VALIDÉE' : 'ÉCHOUÉE',
    };
  }

  if (
    prediction.halftime1X2 &&
    fixture.halftimeHome !== null &&
    fixture.halftimeHome !== undefined &&
    fixture.halftimeAway !== null &&
    fixture.halftimeAway !== undefined
  ) {
    const htActual: '1' | 'X' | '2' =
      fixture.halftimeHome > fixture.halftimeAway
        ? '1'
        : fixture.halftimeHome < fixture.halftimeAway
          ? '2'
          : 'X';
    marketResults['halftime1X2'] = {
      predicted: prediction.halftime1X2.recommended,
      actual: htActual,
      status:
        prediction.halftime1X2.recommended === htActual ? 'VALIDÉE' : 'ÉCHOUÉE',
    };
  }

  // Multi-class Brier Score on 1X2: sum((p_k - o_k)^2), range [0, 2]
  const p1 = prediction.probHome / 100;
  const px = prediction.probDraw / 100;
  const p2 = prediction.probAway / 100;
  const o1 = actual1X2 === '1' ? 1 : 0;
  const ox = actual1X2 === 'X' ? 1 : 0;
  const o2 = actual1X2 === '2' ? 1 : 0;
  const brierScore1X2 = round4(
    Math.pow(p1 - o1, 2) + Math.pow(px - ox, 2) + Math.pow(p2 - o2, 2)
  );

  return {
    ...base,
    officialScore: `${gh}-${ga}`,
    overallStatus: marketResults['1X2'].status,
    marketResults,
    brierScore1X2,
  };
}

export interface AggregatedPerformance {
  totalEvaluated: number;
  validated: number;
  failed: number;
  pending: number;
  cancelled: number;
  nonEvaluable: number;
  successRate: number | null;
  avgBrierScore: number | null;
  byLeague: {
    competitionId: string;
    competitionName: string;
    evaluated: number;
    validated: number;
    failed: number;
    successRate: number;
    avgBrierScore: number | null;
  }[];
  byCategory: {
    category: string;
    label: string;
    evaluated: number;
    validated: number;
    successRate: number;
  }[];
  dailySeries: { period: string; evaluated: number; validated: number; successRate: number; brierScore: number | null }[];
  weeklySeries: { period: string; evaluated: number; validated: number; successRate: number; brierScore: number | null }[];
  monthlySeries: { period: string; evaluated: number; validated: number; successRate: number; brierScore: number | null }[];
}

function getIsoWeekKey(dateKey: string): string {
  const date = new Date(`${dateKey}T12:00:00Z`);
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(
    ((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7
  );
  return `${date.getUTCFullYear()}-S${String(weekNo).padStart(2, '0')}`;
}

export function computePerformanceMetrics(
  audits: PredictionAudit[]
): AggregatedPerformance {
  let validated = 0;
  let failed = 0;
  let pending = 0;
  let cancelled = 0;
  let nonEvaluable = 0;
  let brierSum = 0;
  let brierCount = 0;

  const leagueMap = new Map<
    string,
    {
      competitionName: string;
      evaluated: number;
      validated: number;
      failed: number;
      brierSum: number;
      brierCount: number;
    }
  >();

  const categoryLabels: Record<string, string> = {
    '1X2': 'Résultat 1X2',
    doubleChance: 'Double Chance',
    overUnder15: 'Plus/Moins 1,5 buts',
    overUnder25: 'Plus/Moins 2,5 buts',
    overUnder35: 'Plus/Moins 3,5 buts',
    btts: 'Les deux équipes marquent',
    halftime1X2: 'Résultat Mi-temps',
    indicativeScore: 'Score exact indicatif',
  };

  const catMap = new Map<string, { evaluated: number; validated: number }>();
  const dailyMap = new Map<
    string,
    { evaluated: number; validated: number; brierSum: number; brierCount: number }
  >();
  const weeklyMap = new Map<
    string,
    { evaluated: number; validated: number; brierSum: number; brierCount: number }
  >();
  const monthlyMap = new Map<
    string,
    { evaluated: number; validated: number; brierSum: number; brierCount: number }
  >();

  for (const a of audits) {
    if (a.overallStatus === 'EN ATTENTE') {
      pending += 1;
      continue;
    }
    if (a.overallStatus === 'ANNULÉE') {
      cancelled += 1;
      continue;
    }
    if (a.overallStatus === 'NON ÉVALUABLE') {
      nonEvaluable += 1;
      continue;
    }

    const isWin = a.overallStatus === 'VALIDÉE';
    if (isWin) validated += 1;
    else failed += 1;

    if (typeof a.brierScore1X2 === 'number') {
      brierSum += a.brierScore1X2;
      brierCount += 1;
    }

    // League aggregation
    const lEntry = leagueMap.get(a.competitionId) ?? {
      competitionName: a.competitionName ?? a.competitionId,
      evaluated: 0,
      validated: 0,
      failed: 0,
      brierSum: 0,
      brierCount: 0,
    };
    lEntry.evaluated += 1;
    if (isWin) lEntry.validated += 1;
    else lEntry.failed += 1;
    if (typeof a.brierScore1X2 === 'number') {
      lEntry.brierSum += a.brierScore1X2;
      lEntry.brierCount += 1;
    }
    leagueMap.set(a.competitionId, lEntry);

    // Market category aggregation
    if (a.marketResults) {
      for (const [key, res] of Object.entries(a.marketResults)) {
        if (res.status !== 'VALIDÉE' && res.status !== 'ÉCHOUÉE') continue;
        const cEntry = catMap.get(key) ?? { evaluated: 0, validated: 0 };
        cEntry.evaluated += 1;
        if (res.status === 'VALIDÉE') cEntry.validated += 1;
        catMap.set(key, cEntry);
      }
    }

    // Period aggregations
    const dayKey = a.dateKey;
    const weekKey = getIsoWeekKey(a.dateKey);
    const monthKey = a.dateKey.slice(0, 7);

    for (const [map, key] of [
      [dailyMap, dayKey],
      [weeklyMap, weekKey],
      [monthlyMap, monthKey],
    ] as const) {
      const pEntry = map.get(key) ?? {
        evaluated: 0,
        validated: 0,
        brierSum: 0,
        brierCount: 0,
      };
      pEntry.evaluated += 1;
      if (isWin) pEntry.validated += 1;
      if (typeof a.brierScore1X2 === 'number') {
        pEntry.brierSum += a.brierScore1X2;
        pEntry.brierCount += 1;
      }
      map.set(key, pEntry);
    }
  }

  const totalEvaluated = validated + failed;
  const successRate =
    totalEvaluated > 0 ? round1((validated / totalEvaluated) * 100) : null;
  const avgBrierScore =
    brierCount > 0 ? round4(brierSum / brierCount) : null;

  const toSeries = (
    map: Map<
      string,
      { evaluated: number; validated: number; brierSum: number; brierCount: number }
    >
  ) =>
    Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([period, v]) => ({
        period,
        evaluated: v.evaluated,
        validated: v.validated,
        successRate: round1((v.validated / v.evaluated) * 100),
        brierScore: v.brierCount > 0 ? round4(v.brierSum / v.brierCount) : null,
      }));

  return {
    totalEvaluated,
    validated,
    failed,
    pending,
    cancelled,
    nonEvaluable,
    successRate,
    avgBrierScore,
    byLeague: Array.from(leagueMap.entries())
      .map(([competitionId, v]) => ({
        competitionId,
        competitionName: v.competitionName,
        evaluated: v.evaluated,
        validated: v.validated,
        failed: v.failed,
        successRate: round1((v.validated / v.evaluated) * 100),
        avgBrierScore:
          v.brierCount > 0 ? round4(v.brierSum / v.brierCount) : null,
      }))
      .sort((a, b) => b.evaluated - a.evaluated),
    byCategory: Array.from(catMap.entries()).map(([category, v]) => ({
      category,
      label: categoryLabels[category] ?? category,
      evaluated: v.evaluated,
      validated: v.validated,
      successRate: round1((v.validated / v.evaluated) * 100),
    })),
    dailySeries: toSeries(dailyMap),
    weeklySeries: toSeries(weeklyMap),
    monthlySeries: toSeries(monthlyMap),
  };
}
