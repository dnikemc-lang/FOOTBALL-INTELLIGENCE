export type CompetitionType = 'League' | 'Cup';

export type FixtureStateCategory =
  | 'scheduled'
  | 'live'
  | 'finished'
  | 'postponed'
  | 'cancelled';

export type VerificationStatus =
  | 'VALIDÉE'
  | 'ÉCHOUÉE'
  | 'EN ATTENTE'
  | 'ANNULÉE'
  | 'NON ÉVALUABLE';

export interface Competition {
  id: string;
  apiLeagueId: number;
  name: string;
  slug: string;
  country: string;
  type: CompetitionType;
  season: number;
  logo?: string;
  enabled: boolean;
  isPublic: boolean;
  priority?: number;
  standingsCount?: number;
  updatedAt: string;
}

export interface Team {
  id: string;
  apiTeamId: number;
  name: string;
  code?: string;
  country?: string;
  logo?: string;
  venueName?: string;
  competitionId: string;
  leagueRank?: number;
  points?: number;
  played?: number;
  wins?: number;
  draws?: number;
  losses?: number;
  goalsFor?: number;
  goalsAgainst?: number;
  goalDiff?: number;
  form?: string;
  isPublic: boolean;
  updatedAt: string;
}

export interface Fixture {
  id: string;
  apiFixtureId: number;
  slug: string;
  competitionId: string;
  competitionName: string;
  competitionLogo?: string;
  season?: number;
  round?: string;
  kickoffIso: string;
  dateKey: string;
  statusShort: string;
  statusLong?: string;
  elapsed?: number | null;
  stateCategory: FixtureStateCategory;
  homeTeamId: string;
  homeTeamName: string;
  homeTeamLogo?: string;
  awayTeamId: string;
  awayTeamName: string;
  awayTeamLogo?: string;
  venue?: string;
  goalsHome?: number | null;
  goalsAway?: number | null;
  halftimeHome?: number | null;
  halftimeAway?: number | null;
  hasPrediction: boolean;
  hasAnalysis: boolean;
  isPublic: boolean;
  updatedAt: string;
}

export interface RecentMatchItem {
  fixtureId: number;
  date: string;
  opponent: string;
  isHome: boolean;
  goalsFor: number;
  goalsAgainst: number;
  resultCode: 'V' | 'N' | 'D';
}

export interface TeamForm {
  id: string;
  teamId: string;
  fixtureId: string;
  side?: 'home' | 'away';
  sampleSize: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  avgGoalsFor?: number;
  avgGoalsAgainst?: number;
  homeWins?: number;
  homeDraws?: number;
  homeLosses?: number;
  awayWins?: number;
  awayDraws?: number;
  awayLosses?: number;
  last5Codes?: ('V' | 'N' | 'D')[];
  recentMatches?: RecentMatchItem[];
  isPublic: boolean;
  updatedAt: string;
}

export interface H2HMeeting {
  date: string;
  homeTeam: string;
  awayTeam: string;
  goalsHome: number;
  goalsAway: number;
}

export interface HeadToHead {
  id: string;
  fixtureId: string;
  totalMatches: number;
  homeWins: number;
  awayWins: number;
  draws: number;
  avgGoals: number;
  recentScores?: H2HMeeting[];
  trendSummary?: string;
  recencyCaution?: string;
  isPublic: boolean;
  updatedAt: string;
}

export interface MatchStatistics {
  id: string;
  fixtureId: string;
  dataReliability: 'HIGH' | 'MEDIUM' | 'INSUFFICIENT';
  reliabilityReason?: string;
  homeAttackIndex?: number;
  homeDefenseIndex?: number;
  awayAttackIndex?: number;
  awayDefenseIndex?: number;
  homeConsistency?: number;
  awayConsistency?: number;
  injuriesHome?: string[];
  injuriesAway?: string[];
  injuriesCountHome?: number;
  injuriesCountAway?: number;
  restDaysHome?: number | null;
  restDaysAway?: number | null;
  competitionWeight?: number;
  isPublic: boolean;
  updatedAt: string;
}

export interface ScoreProbItem {
  score: string;
  probability: number;
}

export type ExpertRiskLevel = 'TRÈS FAIBLE' | 'FAIBLE' | 'MODÉRÉ' | 'ÉLEVÉ';

export interface ExpertVerdict {
  market: string;
  selection: string;
  shortLabel: string;
  probability: number;
  confidenceScore: number;
  riskLevel: ExpertRiskLevel;
  combinable: boolean;
  stakeIntensity: number;
  stakeLabel: string;
  justification: string;
  avoidTip?: string;
}

export interface DrawNoBet {
  home: number;
  away: number;
  recommended: '1' | '2';
}

export interface TeamTotals {
  homeOver05: number;
  homeOver15: number;
  awayOver05: number;
  awayOver15: number;
}

export interface AiGroundingSource {
  url: string;
  title?: string;
}

export interface LearningRecord {
  fixtureId: string;
  slug?: string;
  competitionId: string;
  competitionName: string;
  homeTeamName: string;
  awayTeamName: string;
  dateKey: string;
  kickoffIso: string;
  predicted1X2: '1' | 'X' | '2';
  probHome: number;
  probDraw: number;
  probAway: number;
  expectedGoalsHome: number;
  expectedGoalsAway: number;
  indicativeScore: string;
  over25Prob: number;
  verdictSelection: string;
  verdictShortLabel: string;
  verdictMarket: string;
  verdictProbability: number;
  verdictRiskLevel: ExpertRiskLevel;
  verdictCombinable: boolean;
  recordedAt: string;
  status: 'PENDING' | 'VERIFIED';
  actualGoalsHome?: number | null;
  actualGoalsAway?: number | null;
  actualScore?: string | null;
  outcome1X2?: 'VALIDÉE' | 'ÉCHOUÉE';
  outcomeVerdict?: 'VALIDÉE' | 'ÉCHOUÉE';
  outcomeOver25?: 'VALIDÉE' | 'ÉCHOUÉE';
  outcomeExactScore?: 'VALIDÉE' | 'ÉCHOUÉE';
  brierScore?: number | null;
  lessonNote?: string;
  verifiedAt?: string;
}

export interface LeagueLearningStat {
  competitionId: string;
  competitionName: string;
  evaluated: number;
  hit1X2: number;
  hitRate1X2: number;
  hitVerdict: number;
  hitRateVerdict: number;
  avgBrier: number;
  homeGoalBias: number;
  awayGoalBias: number;
  totalGoalBias: number;
}

export interface TeamBiasStat {
  teamName: string;
  competitionName: string;
  evaluated: number;
  hitVerdict: number;
  goalBiasFor: number;
  goalBiasAgainst: number;
  note: string;
}

export interface ExpertMemorySnapshot {
  updatedAt: string;
  lastScanAt: string | null;
  totalTracked: number;
  totalPending: number;
  totalVerified: number;
  hit1X2: number;
  hitRate1X2: number | null;
  hitVerdict: number;
  hitRateVerdict: number | null;
  hitCombinable: number;
  totalCombinableVerified: number;
  hitRateCombinable: number | null;
  avgBrierScore: number | null;
  leagueStats: LeagueLearningStat[];
  teamBiases: TeamBiasStat[];
  activeLessons: string[];
  recentVerified: LearningRecord[];
  recentPending: LearningRecord[];
}

export interface PrematchResearchMovement {
  timestamp: string;
  headline: string;
  category: 'actualité' | 'effectif' | 'polémique' | 'marché' | 'consensus' | 'veille';
  sourceTitle?: string;
  sourceUrl?: string;
}

export interface PrematchResearchDossier {
  fixtureId: string;
  dateKey: string;
  homeTeamName: string;
  awayTeamName: string;
  competitionName: string;
  status: 'surveillance' | 'actualisé';
  scanCount: number;
  lastRefreshedAt: string;
  nextRefreshAt: string;
  sourcesCheckedCount: number;
  sources: AiGroundingSource[];
  clubNewsSummary: string;
  injuriesAndAbsences: string;
  controversiesWatch: string;
  publicConsensusSummary: string;
  marketMovementLines: string[];
  /** Verified directional mentions detected across public sources (strictly factual, never a final verdict before D-day). */
  sourceMentions?: {
    homeCount: number;
    drawCount: number;
    awayCount: number;
    note: string;
  };
  movements: PrematchResearchMovement[];
  modelUsed: string;
}

export interface PrematchResearchSummary {
  updatedAt: string;
  lastCycleAt: string | null;
  upcomingTrackedCount: number;
  totalScansCompleted: number;
  totalSourcesIndexed: number;
  totalMovementsLogged: number;
  activeByDate: Record<string, number>;
  recentMovements: Array<{
    fixtureId: string;
    matchLabel: string;
    dateKey: string;
    timestamp: string;
    headline: string;
    category: PrematchResearchMovement['category'];
  }>;
}

export interface ResearchExecutionLogEntry {
  id: string;
  timestamp: string;
  fixtureId?: string;
  matchLabel?: string;
  dateKey?: string;
  stage:
    | 'espn_fetch'
    | 'gemini_search'
    | 'gemini_structure'
    | 'market_change'
    | 'cooldown'
    | 'cycle_start'
    | 'cycle_end'
    | 'error';
  engine: string;
  status: 'running' | 'ok' | 'fallback' | 'error' | 'skipped';
  message: string;
  durationMs?: number;
  httpStatus?: number;
  sourcesFound?: number;
  query?: string;
}

export interface ResearchInFlightEntry {
  fixtureId: string;
  matchLabel: string;
  dateKey: string;
  stage: string;
  startedAt: string;
}

export interface GeminiEngineHealth {
  configured: boolean;
  model: string;
  status: 'ok' | 'quota_exceeded' | 'missing_key' | 'error' | 'unknown';
  lastCheckedAt: string | null;
  lastHttpStatus: number | null;
  lastErrorMessage: string | null;
  backoffUntil: string | null;
}

export interface AdminResearchConsolePayload {
  dateKey: string;
  todayParis: string;
  tomorrowParis: string;
  serverTimeIso: string;
  techStack: Array<{
    name: string;
    endpointOrModel: string;
    role: string;
    status: 'active' | 'degraded' | 'missing';
    note: string;
  }>;
  geminiHealth: GeminiEngineHealth;
  scheduler: {
    running: boolean;
    lastRunAt: string | null;
    lastStatus: 'idle' | 'success' | 'error';
    lastMessage: string;
    intervalMinutes: number;
  };
  inFlight: ResearchInFlightEntry[];
  matches: Array<{
    fixture: Fixture;
    dossier: PrematchResearchDossier | null;
  }>;
  executionLogs: ResearchExecutionLogEntry[];
}

export interface Prediction {
  id: string;
  fixtureId: string;
  competitionId: string;
  competitionName?: string;
  homeTeamName?: string;
  awayTeamName?: string;
  modelVersion: string;
  status: 'published' | 'insufficient_data';
  insufficientReason?: string;
  expectedGoalsHome: number;
  expectedGoalsAway: number;
  probHome: number;
  probDraw: number;
  probAway: number;
  doubleChance?: {
    '1X': number;
    X2: number;
    '12': number;
    recommended: '1X' | 'X2' | '12';
  };
  drawNoBet?: DrawNoBet;
  teamTotals?: TeamTotals;
  overUnder?: {
    over15: number;
    under15: number;
    over25: number;
    under25: number;
    over35: number;
    under35: number;
  };
  btts?: {
    yes: number;
    no: number;
    recommended: 'OUI' | 'NON';
  };
  indicativeScore?: string;
  topScores?: ScoreProbItem[];
  halftime1X2?: {
    probHome: number;
    probDraw: number;
    probAway: number;
    recommended: '1' | 'X' | '2';
  };
  expertVerdict?: ExpertVerdict;
  calibrationApplied?: {
    homeGoalFactor: number;
    awayGoalFactor: number;
    note?: string;
  };
  dataSummary?: {
    homeSampleSize: number;
    awaySampleSize: number;
    h2hCount: number;
    injuriesKnown: boolean;
  };
  predicted1X2: '1' | 'X' | '2' | 'INSUFFICIENT';
  publishedAt: string;
  kickoffIso: string;
  isPublic: boolean;
  createdByUid: string;
}

export interface AiAnalysis {
  id: string;
  fixtureId: string;
  modelUsed: string;
  matchPresentation: string;
  formAnalysis?: string;
  tacticalComparison?: string;
  h2hAnalysis?: string;
  bookmakerConsensus?: string;
  clubNewsAndControversies?: string;
  keyPlayersStatus?: string;
  combinableVerdict?: string;
  selfCritiqueNote?: string;
  sources?: AiGroundingSource[];
  favorableFactorsHome?: string[];
  favorableFactorsAway?: string[];
  uncertaintyFactors?: string[];
  possibleScenarios?: string[];
  conclusion: string;
  isPublic: boolean;
  generatedAt: string;
}

export interface MatchResult {
  id: string;
  fixtureId: string;
  competitionId: string;
  statusShort: string;
  statusLong?: string;
  goalsHome?: number | null;
  goalsAway?: number | null;
  halftimeHome?: number | null;
  halftimeAway?: number | null;
  verifiedAt: string;
  isPublic: boolean;
}

export interface MarketOutcome {
  predicted: string;
  actual: string;
  status: VerificationStatus;
}

export interface PredictionAudit {
  id: string;
  fixtureId: string;
  predictionId: string;
  competitionId: string;
  competitionName?: string;
  homeTeamName?: string;
  awayTeamName?: string;
  dateKey: string;
  kickoffIso?: string;
  officialScore?: string | null;
  predicted1X2?: '1' | 'X' | '2' | 'INSUFFICIENT';
  probHome?: number;
  probDraw?: number;
  probAway?: number;
  overallStatus: VerificationStatus;
  marketResults?: Record<string, MarketOutcome>;
  brierScore1X2?: number | null;
  evaluatedAt: string;
  isPublic: boolean;
}

export interface AdminUser {
  uid: string;
  email: string;
  displayName?: string;
  role: 'super_admin' | 'analyst_admin';
  active: boolean;
  createdAt: string;
}

export interface SystemSettings {
  id: string;
  providerName: string;
  apiBaseUrl?: string;
  apiConfigured: boolean;
  maskedApiKey?: string;
  autoSyncEnabled: boolean;
  syncIntervalMinutes: number;
  lastSyncAt?: string | null;
  quotaRemaining?: number | null;
  quotaLimit?: number | null;
  updatedAt: string;
}

export interface SynchronizationLog {
  id: string;
  jobType:
    | 'sync_fixtures'
    | 'sync_standings'
    | 'run_analysis'
    | 'verify_results'
    | 'config_update';
  status: 'success' | 'partial' | 'error';
  message: string;
  itemsProcessed: number;
  errorDetail?: string;
  executedByUid: string;
  createdAt: string;
}
