import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMatchPrediction,
  INSUFFICIENT_DATA_MESSAGE,
  normalizeThreeProbabilities,
  type RawTeamMatch,
} from './poisson';
import {
  computePerformanceMetrics,
  evaluateFixturePrediction,
} from './verification';
import type { Fixture } from '../types/football';

function makeMatches(
  teamId: number,
  teamName: string,
  scores: [number, number][]
): RawTeamMatch[] {
  return scores.map(([gf, ga], idx) => ({
    fixtureId: 9000 + idx,
    dateIso: `2026-12-${String(15 - idx * 3).padStart(2, '0')}T18:00:00Z`,
    homeTeamId: idx % 2 === 0 ? teamId : 999 + idx,
    awayTeamId: idx % 2 === 0 ? 999 + idx : teamId,
    homeTeamName: idx % 2 === 0 ? teamName : `Opp ${idx}`,
    awayTeamName: idx % 2 === 0 ? `Opp ${idx}` : teamName,
    goalsHome: idx % 2 === 0 ? gf : ga,
    goalsAway: idx % 2 === 0 ? ga : gf,
    statusShort: 'FT',
  }));
}

test('normalizeThreeProbabilities always sums to 100.0', () => {
  const [a, b, c] = normalizeThreeProbabilities(0.4123, 0.2719, 0.3158);
  assert.equal(Math.round((a + b + c) * 10) / 10, 100);
});

test('returns INSUFFICIENT_DATA when fewer than 3 recent matches exist', () => {
  const result = computeMatchPrediction({
    fixtureId: 'fix-100',
    competitionId: 'league-39',
    competitionName: 'Premier League',
    competitionType: 'League',
    kickoffIso: '2026-12-20T15:00:00Z',
    homeTeamId: 'team-1',
    homeApiTeamId: 1,
    homeTeamName: 'Team A',
    awayTeamId: 'team-2',
    awayApiTeamId: 2,
    awayTeamName: 'Team B',
    homeRecentMatches: makeMatches(1, 'Team A', [
      [2, 0],
      [1, 1],
    ]),
    awayRecentMatches: makeMatches(2, 'Team B', [
      [1, 0],
      [0, 1],
      [2, 2],
    ]),
    h2hMatches: [],
    createdByUid: 'admin-1',
  });

  assert.equal(result.prediction.status, 'insufficient_data');
  assert.equal(result.prediction.predicted1X2, 'INSUFFICIENT');
  assert.equal(result.prediction.insufficientReason, INSUFFICIENT_DATA_MESSAGE);
  assert.equal(result.matchStats.dataReliability, 'INSUFFICIENT');
});

test('Poisson model produces coherent probabilities summing to 100%', () => {
  const result = computeMatchPrediction({
    fixtureId: 'fix-200',
    competitionId: 'league-61',
    competitionName: 'Ligue 1',
    competitionType: 'League',
    kickoffIso: '2026-12-20T20:00:00Z',
    homeTeamId: 'team-85',
    homeApiTeamId: 85,
    homeTeamName: 'Paris SG',
    awayTeamId: 'team-81',
    awayApiTeamId: 81,
    awayTeamName: 'Marseille',
    homeRecentMatches: makeMatches(85, 'Paris SG', [
      [3, 1],
      [2, 0],
      [2, 1],
      [4, 1],
      [1, 1],
    ]),
    awayRecentMatches: makeMatches(81, 'Marseille', [
      [1, 1],
      [0, 2],
      [2, 2],
      [1, 0],
      [0, 1],
    ]),
    h2hMatches: [],
    createdByUid: 'admin-1',
  });

  const p = result.prediction;
  assert.equal(p.status, 'published');
  assert.equal(
    Math.round((p.probHome + p.probDraw + p.probAway) * 10) / 10,
    100
  );
  assert.ok(p.probHome > p.probAway);
  assert.equal(
    Math.round(((p.overUnder?.over25 ?? 0) + (p.overUnder?.under25 ?? 0)) * 10) / 10,
    100
  );
  assert.equal(
    Math.round(((p.btts?.yes ?? 0) + (p.btts?.no ?? 0)) * 10) / 10,
    100
  );
  assert.deepEqual(result.homeForm.last5Codes, ['V', 'V', 'V', 'V', 'N']);
});

test('Verification never marks postponed or interrupted matches as failed and computes Brier score accurately', () => {
  const engine = computeMatchPrediction({
    fixtureId: 'fix-300',
    competitionId: 'league-39',
    competitionName: 'Premier League',
    competitionType: 'League',
    kickoffIso: '2026-12-18T19:00:00Z',
    homeTeamId: 'team-42',
    homeApiTeamId: 42,
    homeTeamName: 'Arsenal',
    awayTeamId: 'team-49',
    awayApiTeamId: 49,
    awayTeamName: 'Chelsea',
    homeRecentMatches: makeMatches(42, 'Arsenal', [
      [2, 0],
      [3, 1],
      [1, 0],
      [2, 1],
      [2, 0],
    ]),
    awayRecentMatches: makeMatches(49, 'Chelsea', [
      [1, 1],
      [0, 2],
      [1, 2],
      [0, 0],
      [1, 1],
    ]),
    h2hMatches: [],
    createdByUid: 'admin-1',
  });

  const baseFixture: Fixture = {
    id: 'fix-300',
    apiFixtureId: 300,
    slug: 'arsenal-vs-chelsea',
    competitionId: 'league-39',
    competitionName: 'Premier League',
    kickoffIso: '2026-12-18T19:00:00Z',
    dateKey: '2026-12-18',
    statusShort: 'PST',
    stateCategory: 'postponed',
    homeTeamId: 'team-42',
    homeTeamName: 'Arsenal',
    awayTeamId: 'team-49',
    awayTeamName: 'Chelsea',
    hasPrediction: true,
    hasAnalysis: true,
    isPublic: true,
    updatedAt: '2026-12-18T20:00:00Z',
  };

  const postponedAudit = evaluateFixturePrediction(baseFixture, engine.prediction);
  assert.equal(postponedAudit.overallStatus, 'EN ATTENTE');

  const cancelledAudit = evaluateFixturePrediction(
    { ...baseFixture, statusShort: 'CANC', stateCategory: 'cancelled' },
    engine.prediction
  );
  assert.equal(cancelledAudit.overallStatus, 'ANNULÉE');

  const finishedAudit = evaluateFixturePrediction(
    {
      ...baseFixture,
      statusShort: 'FT',
      stateCategory: 'finished',
      goalsHome: 2,
      goalsAway: 0,
      halftimeHome: 1,
      halftimeAway: 0,
    },
    engine.prediction
  );
  assert.equal(finishedAudit.overallStatus, 'VALIDÉE');
  assert.ok(
    typeof finishedAudit.brierScore1X2 === 'number' &&
      finishedAudit.brierScore1X2 >= 0 &&
      finishedAudit.brierScore1X2 < 1
  );

  const metrics = computePerformanceMetrics([
    postponedAudit,
    cancelledAudit,
    finishedAudit,
  ]);
  assert.equal(metrics.totalEvaluated, 1);
  assert.equal(metrics.validated, 1);
  assert.equal(metrics.pending, 1);
  assert.equal(metrics.cancelled, 1);
  assert.equal(metrics.successRate, 100);
});

test('Expert verdict picks a low-risk combinable market with DNB, team totals and stake intensity', () => {
  const highStake = computeMatchPrediction({
    fixtureId: 'fix-400',
    competitionId: 'league-140',
    competitionName: 'La Liga',
    competitionType: 'League',
    kickoffIso: '2026-12-20T21:00:00Z',
    homeTeamId: 'team-541',
    homeApiTeamId: 541,
    homeTeamName: 'Real Madrid',
    awayTeamId: 'team-529',
    awayApiTeamId: 529,
    awayTeamName: 'Barcelona',
    homeRecentMatches: makeMatches(541, 'Real Madrid', [
      [3, 0],
      [2, 1],
      [3, 1],
      [2, 0],
      [4, 1],
    ]),
    awayRecentMatches: makeMatches(529, 'Barcelona', [
      [1, 2],
      [0, 1],
      [1, 1],
      [1, 0],
      [0, 2],
    ]),
    h2hMatches: [],
    homeRank: 1,
    awayRank: 2,
    homePoints: 45,
    awayPoints: 43,
    playedMatches: 26,
    totalTeamsInLeague: 20,
    homeSeasonStats: { played: 26, goalsFor: 58, goalsAgainst: 18 },
    awaySeasonStats: { played: 26, goalsFor: 44, goalsAgainst: 28 },
    createdByUid: 'expert-engine',
  });

  const p = highStake.prediction;
  assert.ok(p.drawNoBet);
  assert.equal(
    Math.round((p.drawNoBet.home + p.drawNoBet.away) * 10) / 10,
    100
  );
  assert.ok(p.teamTotals);
  assert.ok(p.teamTotals.homeOver05 > 70);
  assert.ok(p.expertVerdict);
  assert.ok(p.expertVerdict.probability >= 70);
  assert.equal(p.expertVerdict.stakeLabel, 'TRÈS ÉLEVÉ');
  assert.ok(p.expertVerdict.stakeIntensity >= 85);
  assert.ok(['TRÈS FAIBLE', 'FAIBLE'].includes(p.expertVerdict.riskLevel));
  assert.equal(p.expertVerdict.combinable, true);
});

test('Self-learning calibration factors are strictly clamped to [0.90, 1.10]', () => {
  const base = computeMatchPrediction({
    fixtureId: 'fix-500',
    competitionId: 'league-39',
    competitionName: 'Premier League',
    competitionType: 'League',
    kickoffIso: '2026-12-20T16:00:00Z',
    homeTeamId: 'team-1',
    homeApiTeamId: 1,
    homeTeamName: 'Club A',
    awayTeamId: 'team-2',
    awayApiTeamId: 2,
    awayTeamName: 'Club B',
    homeRecentMatches: makeMatches(1, 'Club A', [
      [2, 1],
      [1, 0],
      [2, 0],
      [1, 1],
      [2, 1],
    ]),
    awayRecentMatches: makeMatches(2, 'Club B', [
      [1, 1],
      [0, 1],
      [1, 2],
      [2, 2],
      [0, 0],
    ]),
    h2hMatches: [],
    createdByUid: 'expert-engine',
  });

  const calibrated = computeMatchPrediction({
    fixtureId: 'fix-500',
    competitionId: 'league-39',
    competitionName: 'Premier League',
    competitionType: 'League',
    kickoffIso: '2026-12-20T16:00:00Z',
    homeTeamId: 'team-1',
    homeApiTeamId: 1,
    homeTeamName: 'Club A',
    awayTeamId: 'team-2',
    awayApiTeamId: 2,
    awayTeamName: 'Club B',
    homeRecentMatches: makeMatches(1, 'Club A', [
      [2, 1],
      [1, 0],
      [2, 0],
      [1, 1],
      [2, 1],
    ]),
    awayRecentMatches: makeMatches(2, 'Club B', [
      [1, 1],
      [0, 1],
      [1, 2],
      [2, 2],
      [0, 0],
    ]),
    h2hMatches: [],
    calibration: { homeGoalFactor: 2.5, awayGoalFactor: 0.2, note: 'Test clamp' },
    createdByUid: 'expert-engine',
  });

  assert.equal(calibrated.prediction.calibrationApplied?.homeGoalFactor, 1.1);
  assert.equal(calibrated.prediction.calibrationApplied?.awayGoalFactor, 0.9);
  assert.ok(
    calibrated.prediction.expectedGoalsHome > base.prediction.expectedGoalsHome
  );
  assert.ok(
    calibrated.prediction.expectedGoalsAway < base.prediction.expectedGoalsAway
  );
});
