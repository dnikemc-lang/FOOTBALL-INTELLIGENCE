import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { createServer as createViteServer } from 'vite';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };
import {
  fetchCompetitionTeamsWithStandings,
  fetchFixturesByDate,
  fetchFixturesByIds,
  fetchFixtureInjuriesByTeam,
  fetchHeadToHeadMatches,
  fetchTeamLastMatches,
  fetchTeamSeasonStats,
  fetchUpcomingCompetitionFixtures,
  getProviderConfig,
  getPublicProviderSummary,
  saveProviderConfig,
  testApiFootballConnection,
} from './server/apiFootball';
import {
  generateOrGetPublicAiAnalysis,
  getAdminResearchConsoleState,
  getAdminResearchMatches,
  getPrematchResearchSummary,
  getPublicCalendarData,
  getPublicMatchDetail,
  refreshPublicMatchResearch,
  runBackgroundLearningCycle,
} from './server/espnPublic';
import { getPublicLearningSnapshot } from './server/expertLearning';
import { getParisDateKey, shiftDateKey } from './src/engine/releasePolicy';
import { generateMatchAiReport } from './server/geminiAnalyst';
import { computeMatchPrediction } from './src/engine/poisson';
import { evaluateFixturePrediction } from './src/engine/verification';
import type { Competition, Fixture, Prediction } from './src/types/football';

const PORT = 3000;
const BOOTSTRAPPED_ADMIN_EMAIL = 'dnikemc@gmail.com';
const ADMINS_FILE = path.resolve(process.cwd(), '.server-admins.json');

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

interface AuthenticatedRequest extends Request {
  adminUser?: {
    uid: string;
    email: string;
  };
}

function readAllowedAdminEmails(): Set<string> {
  const set = new Set<string>([BOOTSTRAPPED_ADMIN_EMAIL]);
  try {
    if (fs.existsSync(ADMINS_FILE)) {
      const list = JSON.parse(fs.readFileSync(ADMINS_FILE, 'utf8')) as string[];
      for (const item of list) {
        if (typeof item === 'string' && item.includes('@')) {
          set.add(item.trim().toLowerCase());
        }
      }
    }
  } catch {
    // Keep bootstrapped admin only
  }
  return set;
}

function saveAllowedAdminEmails(emails: string[]): void {
  const unique = Array.from(
    new Set([
      BOOTSTRAPPED_ADMIN_EMAIL,
      ...emails.map((e) => e.trim().toLowerCase()).filter(Boolean),
    ])
  );
  fs.writeFileSync(ADMINS_FILE, JSON.stringify(unique, null, 2), {
    mode: 0o600,
  });
}

async function requireAdminToken(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentification administrateur requise.' });
      return;
    }
    const token = authHeader.slice(7).trim();
    if (!token) {
      res.status(401).json({ error: 'Jeton Firebase invalide.' });
      return;
    }
    const decoded = await adminAuth.verifyIdToken(token);
    const email = (decoded.email || '').toLowerCase();
    if (!decoded.email_verified || !email) {
      res.status(403).json({
        error: 'Compte Google vérifié requis pour accéder à l’espace administrateur.',
      });
      return;
    }
    const allowed = readAllowedAdminEmails();
    if (!allowed.has(email)) {
      res.status(403).json({
        error: `Accès refusé : ${email} ne figure pas dans la liste des administrateurs autorisés.`,
      });
      return;
    }
    req.adminUser = { uid: decoded.uid, email };
    next();
  } catch (err) {
    res.status(401).json({
      error:
        err instanceof Error
          ? `Vérification du jeton échouée : ${err.message}`
          : 'Jeton administrateur invalide.',
    });
  }
}

interface SchedulerState {
  running: boolean;
  lastRunAt: string | null;
  lastStatus: 'idle' | 'success' | 'error';
  lastMessage: string;
}

const schedulerState: SchedulerState = {
  running: false,
  lastRunAt: null,
  lastStatus: 'idle',
  lastMessage: 'Planificateur serveur prêt.',
};

function startServerScheduler() {
  const tick = async () => {
    const cfg = getProviderConfig();
    if (!cfg.autoSyncEnabled || !cfg.apiKey) return;
    if (schedulerState.running) return;
    const now = Date.now();
    const lastMs = schedulerState.lastRunAt
      ? new Date(schedulerState.lastRunAt).getTime()
      : 0;
    if (now - lastMs < cfg.syncIntervalMinutes * 60 * 1000) return;

    schedulerState.running = true;
    try {
      const todayKey = new Date().toISOString().slice(0, 10);
      const fixtures = await fetchFixturesByDate(
        todayKey,
        [39, 61, 2, 3, 848, 140, 135, 78, 94, 88, 203, 141, 307]
      );
      const runAt = new Date().toISOString();
      saveProviderConfig({ lastSyncAt: runAt });
      schedulerState.lastRunAt = runAt;
      schedulerState.lastStatus = 'success';
      schedulerState.lastMessage = `Vérification planifiée effectuée (${fixtures.length} rencontres du jour détectées).`;
    } catch (err) {
      schedulerState.lastRunAt = new Date().toISOString();
      schedulerState.lastStatus = 'error';
      schedulerState.lastMessage =
        err instanceof Error ? err.message : 'Erreur planificateur serveur.';
    } finally {
      schedulerState.running = false;
    }
  };

  setInterval(() => {
    void tick();
  }, 60 * 1000);

  // 24/7 Self-Learning Expert Cycle: records upcoming fixtures & verifies finished results every 30 minutes
  let learningBusy = false;
  const runLearningTick = async () => {
    if (learningBusy) return;
    learningBusy = true;
    try {
      const result = await runBackgroundLearningCycle();
      schedulerState.lastRunAt = new Date().toISOString();
      schedulerState.lastStatus = 'success';
      schedulerState.lastMessage = `Cycle Expert 24/7 : ${result.fixturesScanned} matchs suivis, ${result.researchedCount} veille(s) actualisée(s), ${result.verifiedCount} résultat(s) vérifié(s).`;
    } catch {
      // Quiet retry on next cycle
    } finally {
      learningBusy = false;
    }
  };

  setTimeout(() => {
    void runLearningTick();
  }, 4000);
  setInterval(() => {
    void runLearningTick();
  }, 10 * 60 * 1000);
}

async function createAppServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Read-only CORS for public endpoints so static hosts can optionally query VITE_PUBLIC_API_BASE
  const allowPublicCors = (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  };
  app.use('/api/health', allowPublicCors);
  app.use('/api/public', allowPublicCors);

  // Public health & readiness (no secrets exposed)
  app.get('/api/health', (_req, res) => {
    const summary = getPublicProviderSummary();
    res.json({
      ok: true,
      apiFootballConfigured: summary.apiConfigured,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      providerName: summary.providerName,
      lastSyncAt: summary.lastSyncAt,
      scheduler: schedulerState,
    });
  });

  // Public daily calendar with real matches & automatic Poisson predictions
  app.get('/api/public/calendar', async (req, res) => {
    try {
      const rawDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';
      const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? rawDate
        : new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Europe/Paris',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          }).format(new Date());

      const data = await getPublicCalendarData(dateKey);
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : 'Impossible de charger le calendrier public des matchs.',
      });
    }
  });

  // Public match detail bundle (stats, 5-match form, H2H, Poisson prediction, cached AI report)
  app.get('/api/public/match/:idOrSlug', async (req, res) => {
    try {
      const idOrSlug = String(req.params.idOrSlug || '').trim();
      if (!idOrSlug || !/^[a-zA-Z0-9\-_]+$/.test(idOrSlug)) {
        res.status(400).json({ error: 'Identifiant de match invalide.' });
        return;
      }
      const bundle = await getPublicMatchDetail(idOrSlug);
      if (!bundle) {
        res.status(404).json({ error: 'Rencontre introuvable.' });
        return;
      }
      res.json(bundle);
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : 'Impossible de charger les statistiques du match.',
      });
    }
  });

  // Public 24/7 self-learning memory snapshot (verified results, hit rates, biases, lessons)
  app.get('/api/public/memory', (_req, res) => {
    try {
      res.json(getPublicLearningSnapshot());
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Impossible de lire la mémoire d’auto-apprentissage.',
      });
    }
  });

  // Public 24/7 pre-match live research summary (upcoming embargoed matches under surveillance)
  app.get('/api/public/research-summary', (_req, res) => {
    try {
      res.json(getPrematchResearchSummary(getParisDateKey()));
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Impossible de lire le résumé de veille avant-match.',
      });
    }
  });

  // Public on-demand refresh for a single upcoming match's factual research dossier (with cooldown)
  app.post('/api/public/research', async (req, res) => {
    try {
      const { fixtureId } = req.body as { fixtureId?: string };
      if (!fixtureId || !/^[a-zA-Z0-9\-_]+$/.test(fixtureId)) {
        res.status(400).json({ error: 'Identifiant de rencontre invalide.' });
        return;
      }
      const dossier = await refreshPublicMatchResearch(fixtureId);
      res.json({ dossier });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : "Impossible d'actualiser la veille en direct pour ce match.",
      });
    }
  });

  // Public on-demand Gemini narrative report for a verified real D-day match (server-side key only)
  app.post('/api/public/analyze', async (req, res) => {
    try {
      const { fixtureId } = req.body as { fixtureId?: string };
      if (!fixtureId || !/^[a-zA-Z0-9\-_]+$/.test(fixtureId)) {
        res.status(400).json({ error: 'Identifiant de rencontre invalide.' });
        return;
      }
      const aiAnalysis = await generateOrGetPublicAiAnalysis(fixtureId);
      res.json({ aiAnalysis });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Impossible de générer le rapport Expert pour ce match.';
      const status = msg.includes('Verrou Jour J actif') ? 403 : 502;
      res.status(status).json({ error: msg });
    }
  });

  // Admin: provider configuration & status
  app.get('/api/admin/provider-status', requireAdminToken, (_req, res) => {
    res.json({
      ...getPublicProviderSummary(),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      scheduler: schedulerState,
      authorizedAdmins: Array.from(readAllowedAdminEmails()),
    });
  });

  // Admin: real-time pre-match research console (all matches for date, live in-flight, logs, exact stack status)
  app.get('/api/admin/research-console', requireAdminToken, async (req, res) => {
    try {
      const todayParis = getParisDateKey();
      const tomorrowParis = shiftDateKey(todayParis, 1);
      const rawDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';
      const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : tomorrowParis;

      const [matches, state] = await Promise.all([
        getAdminResearchMatches(dateKey),
        Promise.resolve(getAdminResearchConsoleState()),
      ]);

      const { geminiHealth } = state;
      const techStack = [
        {
          name: 'Flux officiel ESPN (Temps réel)',
          endpointOrModel: 'https://site.web.api.espn.com/apis/site/v2/sports/soccer/{league}/summary',
          role: 'Calendrier réel, classements officiels, dépêches clubs et lignes marché DraftKings (pickcenter).',
          status: 'active' as const,
          note: 'Aucune clé requise · lectures HTTP directes vérifiées en temps réel.',
        },
        {
          name: 'Google Gemini + Google Search Grounding',
          endpointOrModel: geminiHealth.model,
          role: 'Recherche multi-sources sur le web (conférences de presse, blessures, polémiques, mentions médias avec URL vérifiables).',
          status: !geminiHealth.configured
            ? ('missing' as const)
            : geminiHealth.status === 'ok' || geminiHealth.status === 'unknown'
              ? ('active' as const)
              : ('degraded' as const),
          note:
            geminiHealth.status === 'quota_exceeded'
              ? `Quota dépassé (HTTP 429) — bascule transparente sur ESPN seul jusqu'à réinitialisation.`
              : geminiHealth.status === 'error'
                ? geminiHealth.lastErrorMessage || 'Erreur temporaire détectée.'
                : geminiHealth.configured
                  ? 'Clé serveur GEMINI_API_KEY configurée · citations URL vérifiables uniquement.'
                  : 'Clé GEMINI_API_KEY non configurée dans les secrets serveur.',
        },
        {
          name: 'Moteur mathématique Poisson & Auto-calibration',
          endpointOrModel: 'src/engine/poisson.ts (server-side)',
          role: 'Calculs probabilistes 1X2, Double Chance, DNB, totaux buts. Strictement verrouillés jusqu’à 00h00 (Paris) le Jour J.',
          status: 'active' as const,
          note: 'Aucune prédiction émise avant le Jour J · mémoire vérifiée après match.',
        },
        {
          name: 'Planificateur serveur 24/7',
          endpointOrModel: 'Intervalle automatique : 10 min',
          role: 'Rotation continue sur tous les matchs de demain (priorité aux matchs non scannés ou les plus anciens).',
          status: 'active' as const,
          note: schedulerState.lastMessage,
        },
      ];

      res.json({
        dateKey,
        todayParis,
        tomorrowParis,
        serverTimeIso: new Date().toISOString(),
        techStack,
        geminiHealth,
        scheduler: {
          ...schedulerState,
          intervalMinutes: 10,
        },
        inFlight: state.inFlight,
        matches,
        executionLogs: state.executionLogs,
      });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : 'Impossible de charger la console de recherche temps réel.',
      });
    }
  });

  // Admin: trigger an immediate real-time scan on a single match or a batch of tomorrow's matches
  app.post('/api/admin/research-refresh', requireAdminToken, async (req, res) => {
    try {
      const { fixtureId, dateKey, mode = 'single', forceGemini = false } = req.body as {
        fixtureId?: string;
        dateKey?: string;
        mode?: 'single' | 'batch';
        forceGemini?: boolean;
      };

      if (mode === 'single') {
        if (!fixtureId || !/^[a-zA-Z0-9\-_]+$/.test(fixtureId)) {
          res.status(400).json({ error: 'Identifiant de match invalide.' });
          return;
        }
        const dossier = await refreshPublicMatchResearch(fixtureId, {
          bypassCooldown: true,
          forceGemini: Boolean(forceGemini),
        });
        res.json({ scannedCount: 1, dossiers: [dossier] });
        return;
      }

      const targetDate =
        typeof dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)
          ? dateKey
          : shiftDateKey(getParisDateKey(), 1);
      const matches = await getAdminResearchMatches(targetDate);
      const targets = [...matches]
        .filter((m) => m.fixture.stateCategory === 'scheduled')
        .sort((a, b) => {
          const sa = a.dossier?.scanCount ?? 0;
          const sb = b.dossier?.scanCount ?? 0;
          if (sa !== sb) return sa - sb;
          return (a.dossier?.lastRefreshedAt ?? '').localeCompare(
            b.dossier?.lastRefreshedAt ?? ''
          );
        })
        .slice(0, 6);

      const dossiers = [];
      for (const item of targets) {
        const d = await refreshPublicMatchResearch(item.fixture.id, {
          bypassCooldown: true,
          forceGemini: false,
        });
        dossiers.push(d);
      }

      res.json({ scannedCount: dossiers.length, dossiers });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : "Échec du lancement de la veille en direct.",
      });
    }
  });

  app.post('/api/admin/provider-config', requireAdminToken, async (req, res) => {
    try {
      const {
        apiKey,
        apiBaseUrl,
        providerName,
        autoSyncEnabled,
        syncIntervalMinutes,
      } = req.body as {
        apiKey?: string;
        apiBaseUrl?: string;
        providerName?: string;
        autoSyncEnabled?: boolean;
        syncIntervalMinutes?: number;
      };

      const updatePayload: Record<string, unknown> = {};
      if (typeof providerName === 'string' && providerName.trim()) {
        updatePayload.providerName = providerName.trim().slice(0, 64);
      }
      if (typeof apiBaseUrl === 'string' && apiBaseUrl.trim()) {
        updatePayload.apiBaseUrl = apiBaseUrl.trim();
      }
      if (typeof apiKey === 'string' && apiKey.trim()) {
        updatePayload.apiKey = apiKey.trim();
      }
      if (typeof autoSyncEnabled === 'boolean') {
        updatePayload.autoSyncEnabled = autoSyncEnabled;
      }
      if (
        typeof syncIntervalMinutes === 'number' &&
        syncIntervalMinutes >= 5 &&
        syncIntervalMinutes <= 1440
      ) {
        updatePayload.syncIntervalMinutes = Math.round(syncIntervalMinutes);
      }

      saveProviderConfig(updatePayload);
      const summary = getPublicProviderSummary();
      let connectionTest: Record<string, unknown> | null = null;
      let connectionError: string | null = null;

      if (summary.apiConfigured) {
        try {
          connectionTest = await testApiFootballConnection();
        } catch (err) {
          connectionError =
            err instanceof Error ? err.message : 'Échec du test API-Football.';
        }
      }

      res.json({
        summary: getPublicProviderSummary(),
        connectionTest,
        connectionError,
      });
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : 'Configuration du fournisseur invalide.',
      });
    }
  });

  app.post('/api/admin/test-connection', requireAdminToken, async (_req, res) => {
    try {
      const result = await testApiFootballConnection();
      res.json({ ok: true, result, summary: getPublicProviderSummary() });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Connexion API-Football impossible.',
      });
    }
  });

  // Admin: manage authorized admin emails on server allowlist
  app.post('/api/admin/admins', requireAdminToken, (req, res) => {
    const authReq = req as AuthenticatedRequest;
    if (authReq.adminUser?.email !== BOOTSTRAPPED_ADMIN_EMAIL) {
      res.status(403).json({
        error:
          'Seul l’administrateur principal peut modifier la liste des administrateurs autorisés.',
      });
      return;
    }
    const { emails } = req.body as { emails?: string[] };
    if (!Array.isArray(emails)) {
      res.status(400).json({ error: 'Liste d’e-mails invalide.' });
      return;
    }
    saveAllowedAdminEmails(emails);
    res.json({ authorizedAdmins: Array.from(readAllowedAdminEmails()) });
  });

  // Admin: sync fixtures, upcoming schedules, teams & standings from API-Football
  app.post('/api/admin/sync', requireAdminToken, async (req, res) => {
    try {
      const { dates, competitions, season, includeUpcoming = true } = req.body as {
        dates?: string[];
        competitions?: Competition[];
        season?: number;
        includeUpcoming?: boolean;
      };

      const targetDates =
        Array.isArray(dates) && dates.length > 0
          ? dates.slice(0, 5)
          : [new Date().toISOString().slice(0, 10)];

      const validSeason =
        typeof season === 'number' && season >= 2000 && season <= 2100
          ? season
          : undefined;

      const enabledComps = (competitions ?? [])
        .filter((c) => c.enabled)
        .map((c) => (validSeason ? { ...c, season: validSeason } : c));
      const leagueIds = enabledComps.map((c) => c.apiLeagueId);

      const fixtureMap = new Map<string, Fixture>();
      for (const dateKey of targetDates) {
        const list = await fetchFixturesByDate(dateKey, leagueIds);
        for (const f of list) {
          fixtureMap.set(f.id, f);
        }
      }

      if (includeUpcoming) {
        for (const comp of enabledComps) {
          try {
            const upcoming = await fetchUpcomingCompetitionFixtures(comp, 15);
            for (const f of upcoming) {
              fixtureMap.set(f.id, f);
            }
          } catch {
            // Upcoming fixtures may be unavailable if season has ended or league is between rounds
          }
        }
      }

      const allTeams: unknown[] = [];
      const updatedCompCounts: Record<string, number> = {};
      for (const comp of enabledComps) {
        try {
          const { teams, standingsCount } =
            await fetchCompetitionTeamsWithStandings(comp);
          allTeams.push(...teams);
          updatedCompCounts[comp.id] = standingsCount;
        } catch {
          // Cup or unavailable standings for a league does not abort fixture sync
        }
      }

      const syncAt = new Date().toISOString();
      saveProviderConfig({ lastSyncAt: syncAt });

      res.json({
        fixtures: Array.from(fixtureMap.values()),
        teams: allTeams,
        updatedCompCounts,
        syncedAt: syncAt,
        summary: getPublicProviderSummary(),
      });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : 'Échec de synchronisation avec API-Football.',
      });
    }
  });

  // Admin: run statistical Poisson engine + Gemini report for a fixture
  app.post('/api/admin/analyze', requireAdminToken, async (req, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const { fixture, competitionType } = req.body as {
        fixture?: Fixture;
        competitionType?: 'League' | 'Cup';
      };

      if (!fixture || !fixture.apiFixtureId) {
        res.status(400).json({ error: 'Rencontre invalide pour analyse.' });
        return;
      }

      const homeApiTeamId = Number(fixture.homeTeamId.match(/(\d+)$/)?.[1]);
      const awayApiTeamId = Number(fixture.awayTeamId.match(/(\d+)$/)?.[1]);
      const leagueApiId = Number(fixture.competitionId.match(/(\d+)$/)?.[1]);
      const season = fixture.season ?? new Date().getFullYear();

      const [
        homeRecentMatches,
        awayRecentMatches,
        h2hMatches,
        homeSeasonStats,
        awaySeasonStats,
        injuriesData,
      ] = await Promise.all([
        fetchTeamLastMatches(homeApiTeamId),
        fetchTeamLastMatches(awayApiTeamId),
        fetchHeadToHeadMatches(homeApiTeamId, awayApiTeamId),
        fetchTeamSeasonStats(leagueApiId, season, homeApiTeamId),
        fetchTeamSeasonStats(leagueApiId, season, awayApiTeamId),
        fetchFixtureInjuriesByTeam(
          fixture.apiFixtureId,
          homeApiTeamId,
          awayApiTeamId
        ),
      ]);

      const engineOutput = computeMatchPrediction({
        fixtureId: fixture.id,
        competitionId: fixture.competitionId,
        competitionName: fixture.competitionName,
        competitionType: competitionType ?? 'League',
        kickoffIso: fixture.kickoffIso,
        homeTeamId: fixture.homeTeamId,
        homeApiTeamId,
        homeTeamName: fixture.homeTeamName,
        awayTeamId: fixture.awayTeamId,
        awayApiTeamId,
        awayTeamName: fixture.awayTeamName,
        homeRecentMatches,
        awayRecentMatches,
        h2hMatches,
        homeSeasonStats,
        awaySeasonStats,
        injuriesHome: injuriesData.injuriesHome,
        injuriesAway: injuriesData.injuriesAway,
        injuriesKnown: injuriesData.injuriesKnown,
        createdByUid: authReq.adminUser!.uid,
      });

      let aiAnalysis = null;
      let aiError: string | null = null;
      if (engineOutput.prediction.status === 'published') {
        try {
          aiAnalysis = await generateMatchAiReport(fixture, engineOutput);
        } catch (err) {
          aiError =
            err instanceof Error
              ? err.message
              : 'Impossible de générer le rapport Gemini.';
        }
      }

      res.json({
        ...engineOutput,
        aiAnalysis,
        aiError,
      });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : 'Erreur lors de l’analyse statistique du match.',
      });
    }
  });

  // Admin: fetch official scores & evaluate pending predictions
  app.post('/api/admin/verify', requireAdminToken, async (req, res) => {
    try {
      const { items } = req.body as {
        items?: Array<{ fixture: Fixture; prediction: Prediction }>;
      };
      if (!Array.isArray(items) || items.length === 0) {
        res.json({ verified: [] });
        return;
      }

      const apiIds = items.map((i) => i.fixture.apiFixtureId);
      const refreshedFixtures = await fetchFixturesByIds(apiIds);
      const refreshedById = new Map(refreshedFixtures.map((f) => [f.id, f]));

      const verified = items.map(({ fixture, prediction }) => {
        const latest = refreshedById.get(fixture.id) ?? fixture;
        const mergedFixture: Fixture = {
          ...fixture,
          ...latest,
          hasPrediction: true,
          hasAnalysis: fixture.hasAnalysis,
        };
        const audit = evaluateFixturePrediction(mergedFixture, prediction);
        const result = {
          id: mergedFixture.id,
          fixtureId: mergedFixture.id,
          competitionId: mergedFixture.competitionId,
          statusShort: mergedFixture.statusShort,
          statusLong: mergedFixture.statusLong ?? '',
          goalsHome: mergedFixture.goalsHome ?? null,
          goalsAway: mergedFixture.goalsAway ?? null,
          halftimeHome: mergedFixture.halftimeHome ?? null,
          halftimeAway: mergedFixture.halftimeAway ?? null,
          verifiedAt: new Date().toISOString(),
          isPublic: true,
        };
        return { fixture: mergedFixture, result, audit };
      });

      res.json({ verified });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : 'Erreur lors de la vérification des résultats.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  startServerScheduler();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `FOOTBALL INTELLIGENT EXPERT ANALYSE server listening on port ${PORT}`
    );
  });
}

createAppServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
