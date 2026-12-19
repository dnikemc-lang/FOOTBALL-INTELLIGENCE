import type {
  DrawNoBet,
  ExpertRiskLevel,
  ExpertVerdict,
  H2HMeeting,
  HeadToHead,
  MatchStatistics,
  Prediction,
  RecentMatchItem,
  ScoreProbItem,
  TeamForm,
  TeamTotals,
} from '../types/football';

export const MODEL_VERSION = 'expert-poisson-v3.0';
export const INSUFFICIENT_DATA_MESSAGE =
  'DONNÉES INSUFFISANTES POUR UNE ANALYSE FIABLE';

export interface RawTeamMatch {
  fixtureId: number;
  dateIso: string;
  homeTeamId: number;
  awayTeamId: number;
  homeTeamName: string;
  awayTeamName: string;
  goalsHome: number | null;
  goalsAway: number | null;
  statusShort: string;
}

export interface RawH2HMatch {
  dateIso: string;
  homeTeamId: number;
  awayTeamId: number;
  homeTeamName: string;
  awayTeamName: string;
  goalsHome: number | null;
  goalsAway: number | null;
  statusShort: string;
}

export interface SeasonTeamStatsInput {
  played?: number;
  goalsFor?: number;
  goalsAgainst?: number;
  homePlayed?: number;
  homeGoalsFor?: number;
  homeGoalsAgainst?: number;
  awayPlayed?: number;
  awayGoalsFor?: number;
  awayGoalsAgainst?: number;
}

export interface CalibrationFactors {
  homeGoalFactor?: number;
  awayGoalFactor?: number;
  note?: string;
}

export interface PredictionEngineInput {
  fixtureId: string;
  competitionId: string;
  competitionName: string;
  competitionType: 'League' | 'Cup';
  kickoffIso: string;
  homeTeamId: string;
  homeApiTeamId: number;
  homeTeamName: string;
  awayTeamId: string;
  awayApiTeamId: number;
  awayTeamName: string;
  homeRecentMatches: RawTeamMatch[];
  awayRecentMatches: RawTeamMatch[];
  h2hMatches: RawH2HMatch[];
  homeSeasonStats?: SeasonTeamStatsInput;
  awaySeasonStats?: SeasonTeamStatsInput;
  homeRank?: number;
  awayRank?: number;
  homePoints?: number;
  awayPoints?: number;
  playedMatches?: number;
  totalTeamsInLeague?: number;
  calibration?: CalibrationFactors;
  injuriesHome?: string[];
  injuriesAway?: string[];
  injuriesKnown?: boolean;
  leagueAvgGoalsPerTeam?: number;
  createdByUid: string;
}

export interface EngineOutput {
  homeForm: TeamForm;
  awayForm: TeamForm;
  h2h: HeadToHead;
  matchStats: MatchStatistics;
  prediction: Prediction;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function round3(val: number): number {
  return Math.round(val * 1000) / 1000;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function normalizeThreeProbabilities(
  p1: number,
  px: number,
  p2: number
): [number, number, number] {
  const sum = p1 + px + p2;
  if (sum <= 0) return [33.4, 33.3, 33.3];
  const r1 = Math.round((p1 / sum) * 1000);
  const rx = Math.round((px / sum) * 1000);
  const r2 = 1000 - r1 - rx;
  return [r1 / 10, rx / 10, r2 / 10];
}

export function normalizeTwoProbabilities(a: number, b: number): [number, number] {
  const sum = a + b;
  if (sum <= 0) return [50, 50];
  const ra = Math.round((a / sum) * 1000);
  const rb = 1000 - ra;
  return [ra / 10, rb / 10];
}

export function poissonPmf(k: number, lambda: number): number {
  if (lambda <= 0) return k === 0 ? 1 : 0;
  let fact = 1;
  for (let i = 2; i <= k; i++) fact *= i;
  return (Math.exp(-lambda) * Math.pow(lambda, k)) / fact;
}

export function analyzeRecentForm(
  matches: RawTeamMatch[],
  apiTeamId: number,
  teamDocId: string,
  fixtureDocId: string,
  side: 'home' | 'away'
): { form: TeamForm; consistency: number; lastMatchDateIso: string | null } {
  const nowIso = new Date().toISOString();
  const completed = matches
    .filter(
      (m) =>
        ['FT', 'AET', 'PEN'].includes(m.statusShort) &&
        m.goalsHome !== null &&
        m.goalsAway !== null
    )
    .sort((a, b) => new Date(b.dateIso).getTime() - new Date(a.dateIso).getTime())
    .slice(0, 5);

  let wins = 0;
  let draws = 0;
  let losses = 0;
  let goalsFor = 0;
  let goalsAgainst = 0;
  let homeWins = 0;
  let homeDraws = 0;
  let homeLosses = 0;
  let awayWins = 0;
  let awayDraws = 0;
  let awayLosses = 0;

  const last5Codes: ('V' | 'N' | 'D')[] = [];
  const recentMatches: RecentMatchItem[] = [];
  const goalDiffs: number[] = [];

  for (const m of completed) {
    const isHome = m.homeTeamId === apiTeamId;
    const gf = isHome ? (m.goalsHome ?? 0) : (m.goalsAway ?? 0);
    const ga = isHome ? (m.goalsAway ?? 0) : (m.goalsHome ?? 0);
    const opponent = isHome ? m.awayTeamName : m.homeTeamName;

    goalsFor += gf;
    goalsAgainst += ga;
    goalDiffs.push(gf - ga);

    let code: 'V' | 'N' | 'D' = 'N';
    if (gf > ga) {
      code = 'V';
      wins += 1;
      if (isHome) homeWins += 1;
      else awayWins += 1;
    } else if (gf < ga) {
      code = 'D';
      losses += 1;
      if (isHome) homeLosses += 1;
      else awayLosses += 1;
    } else {
      code = 'N';
      draws += 1;
      if (isHome) homeDraws += 1;
      else awayDraws += 1;
    }

    last5Codes.push(code);
    recentMatches.push({
      fixtureId: m.fixtureId,
      date: m.dateIso.slice(0, 10),
      opponent,
      isHome,
      goalsFor: gf,
      goalsAgainst: ga,
      resultCode: code,
    });
  }

  const sampleSize = completed.length;
  const avgGoalsFor = sampleSize > 0 ? round2(goalsFor / sampleSize) : 0;
  const avgGoalsAgainst = sampleSize > 0 ? round2(goalsAgainst / sampleSize) : 0;

  let consistency = 0;
  if (goalDiffs.length > 1) {
    const mean = goalDiffs.reduce((acc, v) => acc + v, 0) / goalDiffs.length;
    const variance =
      goalDiffs.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) /
      goalDiffs.length;
    consistency = round2(Math.max(0, 1 - Math.sqrt(variance) / 4));
  }

  return {
    form: {
      id: `${fixtureDocId}-${side}`,
      teamId: teamDocId,
      fixtureId: fixtureDocId,
      side,
      sampleSize,
      wins,
      draws,
      losses,
      goalsFor,
      goalsAgainst,
      avgGoalsFor,
      avgGoalsAgainst,
      homeWins,
      homeDraws,
      homeLosses,
      awayWins,
      awayDraws,
      awayLosses,
      last5Codes,
      recentMatches,
      isPublic: true,
      updatedAt: nowIso,
    },
    consistency,
    lastMatchDateIso: completed[0]?.dateIso ?? null,
  };
}

export function analyzeHeadToHead(
  h2hMatches: RawH2HMatch[],
  homeApiTeamId: number,
  awayApiTeamId: number,
  fixtureDocId: string
): HeadToHead {
  const nowIso = new Date().toISOString();
  const valid = h2hMatches
    .filter(
      (m) =>
        ['FT', 'AET', 'PEN'].includes(m.statusShort) &&
        m.goalsHome !== null &&
        m.goalsAway !== null
    )
    .sort((a, b) => new Date(b.dateIso).getTime() - new Date(a.dateIso).getTime())
    .slice(0, 10);

  let homeWins = 0;
  let awayWins = 0;
  let draws = 0;
  let totalGoals = 0;
  const recentScores: H2HMeeting[] = [];

  for (const m of valid) {
    const gh = m.goalsHome ?? 0;
    const ga = m.goalsAway ?? 0;
    totalGoals += gh + ga;

    const homeWon =
      (m.homeTeamId === homeApiTeamId && gh > ga) ||
      (m.awayTeamId === homeApiTeamId && ga > gh);
    const awayWon =
      (m.homeTeamId === awayApiTeamId && gh > ga) ||
      (m.awayTeamId === awayApiTeamId && ga > gh);

    if (homeWon) homeWins += 1;
    else if (awayWon) awayWins += 1;
    else draws += 1;

    recentScores.push({
      date: m.dateIso.slice(0, 10),
      homeTeam: m.homeTeamName,
      awayTeam: m.awayTeamName,
      goalsHome: gh,
      goalsAway: ga,
    });
  }

  const totalMatches = valid.length;
  const avgGoals = totalMatches > 0 ? round2(totalGoals / totalMatches) : 0;

  let trendSummary = 'Aucune confrontation directe récente disponible.';
  if (totalMatches > 0) {
    if (homeWins > awayWins) {
      trendSummary = `Avantage historique à l'équipe à domicile (${homeWins}V, ${draws}N, ${awayWins}D sur ${totalMatches} confrontations, ${avgGoals} buts/match).`;
    } else if (awayWins > homeWins) {
      trendSummary = `Avantage historique à l'équipe à l'extérieur (${awayWins}V, ${draws}N, ${homeWins}D sur ${totalMatches} confrontations, ${avgGoals} buts/match).`;
    } else {
      trendSummary = `Équilibre historique parfait (${homeWins}V chacun, ${draws}N sur ${totalMatches} confrontations, ${avgGoals} buts/match).`;
    }
  }

  return {
    id: fixtureDocId,
    fixtureId: fixtureDocId,
    totalMatches,
    homeWins,
    awayWins,
    draws,
    avgGoals,
    recentScores: recentScores.slice(0, 8),
    trendSummary,
    recencyCaution:
      'Pondération limitée (≤8%) : les confrontations anciennes ne reflètent pas automatiquement les effectifs et dynamiques actuels.',
    isPublic: true,
    updatedAt: nowIso,
  };
}

function daysBetween(laterIso: string, earlierIso: string | null): number | null {
  if (!earlierIso) return null;
  const diffMs = new Date(laterIso).getTime() - new Date(earlierIso).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return null;
  return round1(diffMs / (1000 * 60 * 60 * 24));
}

export function computeMatchPrediction(input: PredictionEngineInput): EngineOutput {
  const nowIso = new Date().toISOString();
  const homeAnalyzed = analyzeRecentForm(
    input.homeRecentMatches,
    input.homeApiTeamId,
    input.homeTeamId,
    input.fixtureId,
    'home'
  );
  const awayAnalyzed = analyzeRecentForm(
    input.awayRecentMatches,
    input.awayApiTeamId,
    input.awayTeamId,
    input.fixtureId,
    'away'
  );
  const h2h = analyzeHeadToHead(
    input.h2hMatches,
    input.homeApiTeamId,
    input.awayApiTeamId,
    input.fixtureId
  );

  const restDaysHome = daysBetween(input.kickoffIso, homeAnalyzed.lastMatchDateIso);
  const restDaysAway = daysBetween(input.kickoffIso, awayAnalyzed.lastMatchDateIso);
  const injuriesHome = input.injuriesHome ?? [];
  const injuriesAway = input.injuriesAway ?? [];
  const competitionWeight = input.competitionType === 'Cup' ? 1.15 : 1.0;

  const hasEnoughSamples =
    homeAnalyzed.form.sampleSize >= 3 && awayAnalyzed.form.sampleSize >= 3;

  if (!hasEnoughSamples) {
    return {
      homeForm: homeAnalyzed.form,
      awayForm: awayAnalyzed.form,
      h2h,
      matchStats: {
        id: input.fixtureId,
        fixtureId: input.fixtureId,
        dataReliability: 'INSUFFICIENT',
        reliabilityReason: `${INSUFFICIENT_DATA_MESSAGE} (échantillon récent : ${homeAnalyzed.form.sampleSize} matchs domicile, ${awayAnalyzed.form.sampleSize} matchs extérieur ; minimum requis : 3 chacun).`,
        homeAttackIndex: 0,
        homeDefenseIndex: 0,
        awayAttackIndex: 0,
        awayDefenseIndex: 0,
        homeConsistency: homeAnalyzed.consistency,
        awayConsistency: awayAnalyzed.consistency,
        injuriesHome,
        injuriesAway,
        injuriesCountHome: injuriesHome.length,
        injuriesCountAway: injuriesAway.length,
        restDaysHome,
        restDaysAway,
        competitionWeight,
        isPublic: true,
        updatedAt: nowIso,
      },
      prediction: {
        id: input.fixtureId,
        fixtureId: input.fixtureId,
        competitionId: input.competitionId,
        competitionName: input.competitionName,
        homeTeamName: input.homeTeamName,
        awayTeamName: input.awayTeamName,
        modelVersion: MODEL_VERSION,
        status: 'insufficient_data',
        insufficientReason: INSUFFICIENT_DATA_MESSAGE,
        expectedGoalsHome: 0,
        expectedGoalsAway: 0,
        probHome: 0,
        probDraw: 0,
        probAway: 0,
        predicted1X2: 'INSUFFICIENT',
        dataSummary: {
          homeSampleSize: homeAnalyzed.form.sampleSize,
          awaySampleSize: awayAnalyzed.form.sampleSize,
          h2hCount: h2h.totalMatches,
          injuriesKnown: Boolean(input.injuriesKnown),
        },
        publishedAt: nowIso,
        kickoffIso: input.kickoffIso,
        isPublic: true,
        createdByUid: input.createdByUid,
      },
    };
  }

  const leagueBaseline = clamp(input.leagueAvgGoalsPerTeam ?? 1.38, 0.9, 2.2);

  // Blend recent 5-match form (60%) with season home/away averages when available (40%)
  const homeRecentGF = homeAnalyzed.form.avgGoalsFor ?? leagueBaseline;
  const homeRecentGA = homeAnalyzed.form.avgGoalsAgainst ?? leagueBaseline;
  const awayRecentGF = awayAnalyzed.form.avgGoalsFor ?? leagueBaseline;
  const awayRecentGA = awayAnalyzed.form.avgGoalsAgainst ?? leagueBaseline;

  const homeSeasonGF =
    input.homeSeasonStats?.homePlayed && input.homeSeasonStats.homePlayed >= 3
      ? (input.homeSeasonStats.homeGoalsFor ?? 0) / input.homeSeasonStats.homePlayed
      : input.homeSeasonStats?.played && input.homeSeasonStats.played >= 3
        ? (input.homeSeasonStats.goalsFor ?? 0) / input.homeSeasonStats.played
        : homeRecentGF;

  const homeSeasonGA =
    input.homeSeasonStats?.homePlayed && input.homeSeasonStats.homePlayed >= 3
      ? (input.homeSeasonStats.homeGoalsAgainst ?? 0) / input.homeSeasonStats.homePlayed
      : input.homeSeasonStats?.played && input.homeSeasonStats.played >= 3
        ? (input.homeSeasonStats.goalsAgainst ?? 0) / input.homeSeasonStats.played
        : homeRecentGA;

  const awaySeasonGF =
    input.awaySeasonStats?.awayPlayed && input.awaySeasonStats.awayPlayed >= 3
      ? (input.awaySeasonStats.awayGoalsFor ?? 0) / input.awaySeasonStats.awayPlayed
      : input.awaySeasonStats?.played && input.awaySeasonStats.played >= 3
        ? (input.awaySeasonStats.goalsFor ?? 0) / input.awaySeasonStats.played
        : awayRecentGF;

  const awaySeasonGA =
    input.awaySeasonStats?.awayPlayed && input.awaySeasonStats.awayPlayed >= 3
      ? (input.awaySeasonStats.awayGoalsAgainst ?? 0) / input.awaySeasonStats.awayPlayed
      : input.awaySeasonStats?.played && input.awaySeasonStats.played >= 3
        ? (input.awaySeasonStats.goalsAgainst ?? 0) / input.awaySeasonStats.played
        : awayRecentGA;

  const rawHomeEffGF = 0.6 * homeRecentGF + 0.4 * homeSeasonGF;
  const rawHomeEffGA = 0.6 * homeRecentGA + 0.4 * homeSeasonGA;
  const rawAwayEffGF = 0.6 * awayRecentGF + 0.4 * awaySeasonGF;
  const rawAwayEffGA = 0.6 * awayRecentGA + 0.4 * awaySeasonGA;

  // Mild empirical-Bayes shrinkage (18%) toward league mean to curb small-sample extremes
  const homeEffGF = 0.82 * rawHomeEffGF + 0.18 * leagueBaseline;
  const homeEffGA = 0.82 * rawHomeEffGA + 0.18 * leagueBaseline;
  const awayEffGF = 0.82 * rawAwayEffGF + 0.18 * leagueBaseline;
  const awayEffGA = 0.82 * rawAwayEffGA + 0.18 * leagueBaseline;

  const homeAttackIndex = round2(clamp(homeEffGF / leagueBaseline, 0.55, 1.95));
  const homeDefenseIndex = round2(clamp(homeEffGA / leagueBaseline, 0.55, 1.95));
  const awayAttackIndex = round2(clamp(awayEffGF / leagueBaseline, 0.55, 1.95));
  const awayDefenseIndex = round2(clamp(awayEffGA / leagueBaseline, 0.55, 1.95));

  // Home advantage factor (~1.10 in leagues, ~1.06 in cups)
  const homeAdvantage = input.competitionType === 'Cup' ? 1.06 : 1.1;

  let lambdaHome =
    leagueBaseline * homeAttackIndex * awayDefenseIndex * homeAdvantage;
  let lambdaAway = leagueBaseline * awayAttackIndex * homeDefenseIndex * 0.94;

  // Mild H2H adjustment capped at +/- 6% when >= 3 H2H encounters exist
  if (h2h.totalMatches >= 3) {
    const h2hEdge = (h2h.homeWins - h2h.awayWins) / h2h.totalMatches;
    lambdaHome *= 1 + clamp(h2hEdge * 0.06, -0.06, 0.06);
    lambdaAway *= 1 - clamp(h2hEdge * 0.06, -0.06, 0.06);
  }

  // Real fatigue adjustment from rest days (only when restDays known)
  if (restDaysHome !== null && restDaysHome < 3.5) {
    lambdaHome *= 0.96;
  }
  if (restDaysAway !== null && restDaysAway < 3.5) {
    lambdaAway *= 0.96;
  }

  // Real absences adjustment (only when provided by provider)
  if (input.injuriesKnown) {
    if (injuriesHome.length >= 3) lambdaHome *= 0.95;
    if (injuriesAway.length >= 3) lambdaAway *= 0.95;
  }

  // Bounded self-learning calibration from verified historical errors ([0.90, 1.10])
  const homeGoalFactor = round3(
    clamp(input.calibration?.homeGoalFactor ?? 1.0, 0.9, 1.1)
  );
  const awayGoalFactor = round3(
    clamp(input.calibration?.awayGoalFactor ?? 1.0, 0.9, 1.1)
  );
  lambdaHome *= homeGoalFactor;
  lambdaAway *= awayGoalFactor;

  lambdaHome = round2(clamp(lambdaHome, 0.35, 3.15));
  lambdaAway = round2(clamp(lambdaAway, 0.3, 2.75));

  // Build 8x8 bivariate-independent Poisson matrix (0..7 goals)
  const maxGoals = 7;
  const matrix: number[][] = [];
  let gridTotal = 0;

  for (let i = 0; i <= maxGoals; i++) {
    const row: number[] = [];
    const pHomeI = poissonPmf(i, lambdaHome);
    for (let j = 0; j <= maxGoals; j++) {
      const p = pHomeI * poissonPmf(j, lambdaAway);
      row.push(p);
      gridTotal += p;
    }
    matrix.push(row);
  }

  let rawHome = 0;
  let rawDraw = 0;
  let rawAway = 0;
  let rawOver15 = 0;
  let rawOver25 = 0;
  let rawOver35 = 0;
  let rawBttsYes = 0;
  const scoreList: ScoreProbItem[] = [];

  for (let i = 0; i <= maxGoals; i++) {
    for (let j = 0; j <= maxGoals; j++) {
      const p = matrix[i][j] / gridTotal;
      if (i > j) rawHome += p;
      else if (i === j) rawDraw += p;
      else rawAway += p;

      const total = i + j;
      if (total >= 2) rawOver15 += p;
      if (total >= 3) rawOver25 += p;
      if (total >= 4) rawOver35 += p;
      if (i >= 1 && j >= 1) rawBttsYes += p;

      scoreList.push({
        score: `${i}-${j}`,
        probability: round1(p * 100),
      });
    }
  }

  scoreList.sort((a, b) => b.probability - a.probability);
  const topScores = scoreList.slice(0, 5);

  const [probHome, probDraw, probAway] = normalizeThreeProbabilities(
    rawHome,
    rawDraw,
    rawAway
  );

  let predicted1X2: '1' | 'X' | '2' = '1';
  if (probDraw >= probHome && probDraw >= probAway) predicted1X2 = 'X';
  else if (probAway >= probHome && probAway >= probDraw) predicted1X2 = '2';

  const dc1X = round1(probHome + probDraw);
  const dcX2 = round1(probDraw + probAway);
  const dc12 = round1(probHome + probAway);
  const dcRecommended: '1X' | 'X2' | '12' =
    dc1X >= dcX2 && dc1X >= dc12 ? '1X' : dcX2 >= dc12 ? 'X2' : '12';

  const [over15, under15] = normalizeTwoProbabilities(rawOver15, 1 - rawOver15);
  const [over25, under25] = normalizeTwoProbabilities(rawOver25, 1 - rawOver25);
  const [over35, under35] = normalizeTwoProbabilities(rawOver35, 1 - rawOver35);
  const [bttsYes, bttsNo] = normalizeTwoProbabilities(rawBttsYes, 1 - rawBttsYes);

  // Half-time Poisson probabilities (~44% of full-time goal intensity)
  const htLambdaH = lambdaHome * 0.44;
  const htLambdaA = lambdaAway * 0.44;
  let htHome = 0;
  let htDraw = 0;
  let htAway = 0;
  for (let i = 0; i <= 5; i++) {
    for (let j = 0; j <= 5; j++) {
      const p = poissonPmf(i, htLambdaH) * poissonPmf(j, htLambdaA);
      if (i > j) htHome += p;
      else if (i === j) htDraw += p;
      else htAway += p;
    }
  }
  const [htProbHome, htProbDraw, htProbAway] = normalizeThreeProbabilities(
    htHome,
    htDraw,
    htAway
  );
  const htRecommended: '1' | 'X' | '2' =
    htProbDraw >= htProbHome && htProbDraw >= htProbAway
      ? 'X'
      : htProbHome >= htProbAway
        ? '1'
        : '2';

  const dataReliability: 'HIGH' | 'MEDIUM' =
    homeAnalyzed.form.sampleSize >= 5 &&
    awayAnalyzed.form.sampleSize >= 5 &&
    (input.homeSeasonStats?.played ?? 0) >= 5
      ? 'HIGH'
      : 'MEDIUM';

  // Draw No Bet probabilities (normalized conditional on non-draw)
  const [dnbHome, dnbAway] = normalizeTwoProbabilities(rawHome, rawAway);
  const drawNoBet: DrawNoBet = {
    home: dnbHome,
    away: dnbAway,
    recommended: dnbHome >= dnbAway ? '1' : '2',
  };

  // Team total goals probabilities from Poisson PMF
  const pHome0 = poissonPmf(0, lambdaHome);
  const pHome1 = poissonPmf(1, lambdaHome);
  const pAway0 = poissonPmf(0, lambdaAway);
  const pAway1 = poissonPmf(1, lambdaAway);
  const teamTotals: TeamTotals = {
    homeOver05: round1(clamp((1 - pHome0) * 100, 0, 100)),
    homeOver15: round1(clamp((1 - pHome0 - pHome1) * 100, 0, 100)),
    awayOver05: round1(clamp((1 - pAway0) * 100, 0, 100)),
    awayOver15: round1(clamp((1 - pAway0 - pAway1) * 100, 0, 100)),
  };

  // Stake & Match Intensity (Enjeu & Intensité) based on standings & competition type
  let stakeIntensity = input.competitionType === 'Cup' ? 84 : 62;
  const stakeReasons: string[] = [];
  if (input.competitionType === 'Cup') {
    stakeReasons.push('Match à fort enjeu européen / coupe');
  }
  const totalTeams = input.totalTeamsInLeague && input.totalTeamsInLeague >= 12
    ? input.totalTeamsInLeague
    : 20;
  const hRank = input.homeRank;
  const aRank = input.awayRank;
  const hPts = input.homePoints;
  const aPts = input.awayPoints;
  const played = input.playedMatches ?? input.homeSeasonStats?.played ?? 0;

  if (hRank && aRank) {
    const rankGap = Math.abs(hRank - aRank);
    if (hRank <= 4 && aRank <= 4) {
      stakeIntensity += 22;
      stakeReasons.push(`Choc direct du Top 4 (${hRank}e vs ${aRank}e)`);
    } else if (hRank <= 6 && aRank <= 6) {
      stakeIntensity += 15;
      stakeReasons.push(`Duel direct pour l'Europe (${hRank}e vs ${aRank}e)`);
    } else if (hRank >= totalTeams - 3 && aRank >= totalTeams - 3) {
      stakeIntensity += 20;
      stakeReasons.push(`Match crucial pour le maintien (${hRank}e vs ${aRank}e)`);
    } else if (rankGap <= 2) {
      stakeIntensity += 10;
      stakeReasons.push(`Concurrents directs au classement (${hRank}e vs ${aRank}e)`);
    } else if (hRank <= 3 || aRank <= 3) {
      stakeIntensity += 8;
      stakeReasons.push('Enjeu course au titre / podium');
    } else if (hRank >= totalTeams - 2 || aRank >= totalTeams - 2) {
      stakeIntensity += 12;
      stakeReasons.push('Pression relégation sur un club');
    }
  }
  if (typeof hPts === 'number' && typeof aPts === 'number' && Math.abs(hPts - aPts) <= 3 && hRank && aRank) {
    stakeIntensity += 6;
    stakeReasons.push(`Écart serré (${Math.abs(hPts - aPts)} pts)`);
  }
  if (played >= 24) {
    stakeIntensity += 10;
    stakeReasons.push(`Sprint final de championnat (J${played})`);
  } else if (played >= 18) {
    stakeIntensity += 5;
  }
  stakeIntensity = Math.round(clamp(stakeIntensity, 40, 100));
  const stakeLabel =
    stakeIntensity >= 85
      ? 'TRÈS ÉLEVÉ'
      : stakeIntensity >= 70
        ? 'ÉLEVÉ'
        : stakeIntensity >= 55
          ? 'MOYEN'
          : 'MODÉRÉ';

  // Bookmaker Expert Low-Risk Combiné Verdict Selection
  const candidates: Array<{
    market: string;
    selection: string;
    shortLabel: string;
    probability: number;
    scorePenalty: number;
    reason: string;
  }> = [
    {
      market: 'Double Chance',
      selection: `${input.homeTeamName} ou Nul (1X)`,
      shortLabel: '1X',
      probability: dc1X,
      scorePenalty: dc1X >= 76 ? 0 : 3,
      reason: `Couvre la victoire à domicile et le nul avec avantage terrain (${lambdaHome.toFixed(2)} xG).`,
    },
    {
      market: 'Double Chance',
      selection: `Nul ou ${input.awayTeamName} (X2)`,
      shortLabel: 'X2',
      probability: dcX2,
      scorePenalty: dcX2 >= 76 ? 0 : 3,
      reason: `Couvre le nul et la victoire de ${input.awayTeamName} à l'extérieur (${lambdaAway.toFixed(2)} xG).`,
    },
    {
      market: 'Total de Buts',
      selection: 'Plus de 1,5 buts',
      shortLabel: '+1,5 buts',
      probability: over15,
      scorePenalty: over15 >= 78 ? 0 : 4,
      reason: `Volume offensif combiné attendu de ${(lambdaHome + lambdaAway).toFixed(2)} buts.`,
    },
    {
      market: 'Total de Buts',
      selection: 'Moins de 3,5 buts',
      shortLabel: '-3,5 buts',
      probability: under35,
      scorePenalty: under35 >= 78 ? 0 : 4,
      reason: `Rencontre attendue maîtrisée (${(lambdaHome + lambdaAway).toFixed(2)} xG cumulés).`,
    },
    {
      market: 'Remboursé si Nul',
      selection: `${input.homeTeamName} DNB`,
      shortLabel: 'DNB 1',
      probability: dnbHome,
      scorePenalty: dnbHome >= 72 ? 2 : 7,
      reason: `Protection complète en cas de match nul pour ${input.homeTeamName}.`,
    },
    {
      market: 'Remboursé si Nul',
      selection: `${input.awayTeamName} DNB`,
      shortLabel: 'DNB 2',
      probability: dnbAway,
      scorePenalty: dnbAway >= 72 ? 2 : 7,
      reason: `Protection complète en cas de match nul pour ${input.awayTeamName}.`,
    },
    {
      market: 'Buts Équipe',
      selection: `${input.homeTeamName} +0,5 but`,
      shortLabel: 'Dom +0,5',
      probability: teamTotals.homeOver05,
      scorePenalty: teamTotals.homeOver05 >= 88 ? 4 : 9,
      reason: `${input.homeTeamName} présente une forte probabilité d'inscrire au moins un but (λ ${lambdaHome.toFixed(2)}).`,
    },
    {
      market: 'Buts Équipe',
      selection: `${input.awayTeamName} +0,5 but`,
      shortLabel: 'Ext +0,5',
      probability: teamTotals.awayOver05,
      scorePenalty: teamTotals.awayOver05 >= 88 ? 4 : 9,
      reason: `${input.awayTeamName} présente une forte probabilité de marquer (λ ${lambdaAway.toFixed(2)}).`,
    },
  ];

  // Filter out overly fragile picks when safer markets exist, score by probability minus penalty
  candidates.sort(
    (a, b) => b.probability - b.scorePenalty - (a.probability - a.scorePenalty)
  );
  const best = candidates[0];

  const reliabilityBonus = dataReliability === 'HIGH' ? 3 : -2;
  const consistencyAvg = (homeAnalyzed.consistency + awayAnalyzed.consistency) / 2;
  const stabilityBonus = Math.round(clamp((consistencyAvg - 0.45) * 8, -3, 4));
  const confidenceScore = Math.round(
    clamp(best.probability * 0.92 + reliabilityBonus + stabilityBonus + 4, 42, 94)
  );

  let riskLevel: ExpertRiskLevel = 'MODÉRÉ';
  if (best.probability >= 82 && dataReliability === 'HIGH') {
    riskLevel = 'TRÈS FAIBLE';
  } else if (best.probability >= 75) {
    riskLevel = 'FAIBLE';
  } else if (best.probability >= 64) {
    riskLevel = 'MODÉRÉ';
  } else {
    riskLevel = 'ÉLEVÉ';
  }

  const combinable = riskLevel === 'TRÈS FAIBLE' || riskLevel === 'FAIBLE';
  const stakeSuffix =
    stakeReasons.length > 0 ? ` Contexte : ${stakeReasons[0]}.` : '';
  const avoidTip =
    probDraw >= 26
      ? `Éviter le 1X2 sec (risque de match nul élevé à ${probDraw}%).`
      : Math.max(probHome, probAway) < 55
        ? 'Rencontre ouverte : privilégier la couverture double chance ou le total de buts plutôt qu’un vainqueur sec.'
        : undefined;

  const expertVerdict: ExpertVerdict = {
    market: best.market,
    selection: best.selection,
    shortLabel: best.shortLabel,
    probability: round1(best.probability),
    confidenceScore,
    riskLevel,
    combinable,
    stakeIntensity,
    stakeLabel,
    justification: `${best.reason}${stakeSuffix}`,
    avoidTip,
  };

  return {
    homeForm: homeAnalyzed.form,
    awayForm: awayAnalyzed.form,
    h2h,
    matchStats: {
      id: input.fixtureId,
      fixtureId: input.fixtureId,
      dataReliability,
      reliabilityReason:
        dataReliability === 'HIGH'
          ? 'Échantillon complet (5 derniers matchs par équipe et statistiques de saison disponibles).'
          : 'Échantillon partiel mais exploitable (au moins 3 matchs récents par équipe).',
      homeAttackIndex,
      homeDefenseIndex,
      awayAttackIndex,
      awayDefenseIndex,
      homeConsistency: homeAnalyzed.consistency,
      awayConsistency: awayAnalyzed.consistency,
      injuriesHome,
      injuriesAway,
      injuriesCountHome: injuriesHome.length,
      injuriesCountAway: injuriesAway.length,
      restDaysHome,
      restDaysAway,
      competitionWeight,
      isPublic: true,
      updatedAt: nowIso,
    },
    prediction: {
      id: input.fixtureId,
      fixtureId: input.fixtureId,
      competitionId: input.competitionId,
      competitionName: input.competitionName,
      homeTeamName: input.homeTeamName,
      awayTeamName: input.awayTeamName,
      modelVersion: MODEL_VERSION,
      status: 'published',
      expectedGoalsHome: lambdaHome,
      expectedGoalsAway: lambdaAway,
      probHome,
      probDraw,
      probAway,
      doubleChance: {
        '1X': dc1X,
        X2: dcX2,
        '12': dc12,
        recommended: dcRecommended,
      },
      drawNoBet,
      teamTotals,
      overUnder: {
        over15,
        under15,
        over25,
        under25,
        over35,
        under35,
      },
      btts: {
        yes: bttsYes,
        no: bttsNo,
        recommended: bttsYes >= bttsNo ? 'OUI' : 'NON',
      },
      indicativeScore: topScores[0]?.score ?? '1-1',
      topScores,
      halftime1X2: {
        probHome: htProbHome,
        probDraw: htProbDraw,
        probAway: htProbAway,
        recommended: htRecommended,
      },
      expertVerdict,
      calibrationApplied:
        homeGoalFactor !== 1 || awayGoalFactor !== 1 || input.calibration?.note
          ? {
              homeGoalFactor,
              awayGoalFactor,
              note: input.calibration?.note,
            }
          : undefined,
      dataSummary: {
        homeSampleSize: homeAnalyzed.form.sampleSize,
        awaySampleSize: awayAnalyzed.form.sampleSize,
        h2hCount: h2h.totalMatches,
        injuriesKnown: Boolean(input.injuriesKnown),
      },
      predicted1X2,
      publishedAt: nowIso,
      kickoffIso: input.kickoffIso,
      isPublic: true,
      createdByUid: input.createdByUid,
    },
  };
}
