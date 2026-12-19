import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  KeyRound,
  LogIn,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { DEFAULT_COMPETITIONS_CATALOG } from '../data/competitionsCatalog';
import { getAllDefaultTeams } from '../data/teamsCatalog';
import { AdminResearchConsole } from '../components/AdminResearchConsole';
import { usePlatform } from '../context/PlatformContext';
import {
  appendSyncLog,
  fetchAdminConsoleData,
  saveAdminUserRecord,
  saveAnalysisBundleToFirestore,
  saveCompetitionsToFirestore,
  saveSyncedFixturesAndTeams,
  saveSystemSettingsMetadata,
  saveTeamsToFirestore,
  saveVerificationResultsToFirestore,
} from '../services/firestoreData';
import type {
  AdminUser,
  Competition,
  Fixture,
  Prediction,
  SynchronizationLog,
  SystemSettings,
  Team,
} from '../types/football';
import type { EngineOutput } from '../engine/poisson';
import type { AiAnalysis, MatchResult, PredictionAudit } from '../types/football';

interface ProviderStatusResponse {
  providerName: string;
  apiBaseUrl: string;
  apiConfigured: boolean;
  maskedApiKey: string;
  autoSyncEnabled: boolean;
  syncIntervalMinutes: number;
  lastSyncAt: string | null;
  quotaRemaining: number | null;
  quotaLimit: number | null;
  geminiConfigured: boolean;
  authorizedAdmins: string[];
}

export function AdminPage() {
  const {
    authReady,
    user,
    isAdmin,
    signIn,
    competitions,
    fixtures,
    predictions,
    refreshAll,
    getIdToken,
  } = usePlatform();

  const [providerStatus, setProviderStatus] =
    useState<ProviderStatusResponse | null>(null);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [logs, setLogs] = useState<SynchronizationLog[]>([]);
  const [admins, setAdmins] = useState<AdminUser[]>([]);

  const [apiKeyInput, setApiKeyInput] = useState('');
  const [apiBaseUrlInput, setApiBaseUrlInput] = useState(
    'https://v3.football.api-sports.io'
  );
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(true);
  const [syncInterval, setSyncInterval] = useState(30);
  const [syncDate, setSyncDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [syncSeason, setSyncSeason] = useState<number>(2026);
  const [includeUpcoming, setIncludeUpcoming] = useState(true);

  // Add custom competition form
  const [newLeagueId, setNewLeagueId] = useState('');
  const [newLeagueName, setNewLeagueName] = useState('');
  const [newLeagueCountry, setNewLeagueCountry] = useState('');
  const [newLeagueType, setNewLeagueType] = useState<'League' | 'Cup'>('League');

  // Add admin form
  const [newAdminUid, setNewAdminUid] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminRole, setNewAdminRole] = useState<'super_admin' | 'analyst_admin'>(
    'analyst_admin'
  );

  const [busyJob, setBusyJob] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const loadAdminState = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const token = await getIdToken();
      const [consoleData, statusRes] = await Promise.all([
        fetchAdminConsoleData(),
        fetch('/api/admin/provider-status', {
          headers: { Authorization: `Bearer ${token}` },
        }).then((r) => (r.ok ? (r.json() as Promise<ProviderStatusResponse>) : null)),
      ]);
      setSettings(consoleData.settings);
      setLogs(consoleData.logs);
      setAdmins(consoleData.admins);
      if (statusRes) {
        setProviderStatus(statusRes);
        setApiBaseUrlInput(statusRes.apiBaseUrl);
        setAutoSyncEnabled(statusRes.autoSyncEnabled);
        setSyncInterval(statusRes.syncIntervalMinutes);
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Erreur lors du chargement de la console administrateur.',
      });
    }
  }, [isAdmin, getIdToken]);

  useEffect(() => {
    void loadAdminState();
  }, [loadAdminState]);

  const recordLog = async (
    jobType: SynchronizationLog['jobType'],
    status: SynchronizationLog['status'],
    message: string,
    itemsProcessed: number,
    errorDetail?: string
  ) => {
    if (!user) return;
    const log: SynchronizationLog = {
      id: `log-${Date.now()}`,
      jobType,
      status,
      message: message.slice(0, 580),
      itemsProcessed,
      ...(errorDetail ? { errorDetail: errorDetail.slice(0, 950) } : {}),
      executedByUid: user.uid,
      createdAt: new Date().toISOString(),
    };
    await appendSyncLog(log);
    setLogs((prev) => [log, ...prev].slice(0, 40));
  };

  const handleSaveProviderConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyJob('config');
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch('/api/admin/provider-config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          apiKey: apiKeyInput.trim() || undefined,
          apiBaseUrl: apiBaseUrlInput,
          autoSyncEnabled,
          syncIntervalMinutes: Number(syncInterval),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Échec de sauvegarde de configuration.');
      }

      const summary = data.summary as ProviderStatusResponse;
      await saveSystemSettingsMetadata({
        id: 'main',
        providerName: summary.providerName,
        apiBaseUrl: summary.apiBaseUrl,
        apiConfigured: summary.apiConfigured,
        maskedApiKey: summary.maskedApiKey,
        autoSyncEnabled: summary.autoSyncEnabled,
        syncIntervalMinutes: summary.syncIntervalMinutes,
        lastSyncAt: summary.lastSyncAt,
        quotaRemaining: summary.quotaRemaining,
        quotaLimit: summary.quotaLimit,
        updatedAt: new Date().toISOString(),
      });

      setApiKeyInput('');
      await loadAdminState();
      await refreshAll();

      if (data.connectionError) {
        await recordLog(
          'config_update',
          'error',
          `Configuration sauvegardée mais test API-Football en échec : ${data.connectionError}`,
          0,
          data.connectionError
        );
        setFeedback({
          type: 'error',
          text: `Configuration enregistrée, mais la connexion API-Football a échoué : ${data.connectionError}`,
        });
      } else {
        await recordLog(
          'config_update',
          'success',
          'Configuration API-Football enregistrée et vérifiée avec succès.',
          1
        );
        setFeedback({
          type: 'success',
          text: data.connectionTest
            ? `Connexion API-Football vérifiée (${data.connectionTest.plan}, quota restant : ${data.connectionTest.quotaRemaining ?? 'N/A'}).`
            : 'Paramètres de synchronisation enregistrés.',
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erreur de configuration.',
      });
    } finally {
      setBusyJob(null);
    }
  };

  const handleInitCompetitions = async () => {
    setBusyJob('init_comps');
    setFeedback(null);
    try {
      const nowIso = new Date().toISOString();
      const catalog: Competition[] = DEFAULT_COMPETITIONS_CATALOG.map((c) => ({
        ...c,
        updatedAt: nowIso,
      }));
      const allTeams = getAllDefaultTeams(nowIso);
      await saveCompetitionsToFirestore(catalog);
      await saveTeamsToFirestore(allTeams);
      await recordLog(
        'sync_standings',
        'success',
        `${catalog.length} compétitions officielles et ${allTeams.length} équipes participantes initialisées dans Firestore.`,
        catalog.length + allTeams.length
      );
      await refreshAll();
      setFeedback({
        type: 'success',
        text: `Les ${catalog.length} compétitions officielles et leurs ${allTeams.length} équipes ont été enregistrées dans Firestore.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erreur initialisation.',
      });
    } finally {
      setBusyJob(null);
    }
  };

  const handleToggleCompetition = async (comp: Competition) => {
    try {
      await saveCompetitionsToFirestore([
        { ...comp, enabled: !comp.enabled, updatedAt: new Date().toISOString() },
      ]);
      await refreshAll();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Impossible de modifier.',
      });
    }
  };

  const handleAddCompetition = async (e: React.FormEvent) => {
    e.preventDefault();
    const apiId = Number(newLeagueId);
    if (!apiId || !newLeagueName.trim() || !newLeagueCountry.trim()) return;
    setBusyJob('add_comp');
    try {
      const slug = newLeagueName
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      const newComp: Competition = {
        id: `league-${apiId}`,
        apiLeagueId: apiId,
        name: newLeagueName.trim(),
        slug: slug || `league-${apiId}`,
        country: newLeagueCountry.trim(),
        type: newLeagueType,
        season: new Date().getFullYear(),
        logo: `https://media.api-sports.io/football/leagues/${apiId}.png`,
        enabled: true,
        isPublic: true,
        priority: competitions.length + 1,
        standingsCount: 0,
        updatedAt: new Date().toISOString(),
      };
      await saveCompetitionsToFirestore([newComp]);
      setNewLeagueId('');
      setNewLeagueName('');
      setNewLeagueCountry('');
      await refreshAll();
      setFeedback({
        type: 'success',
        text: `Compétition ${newComp.name} ajoutée.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erreur ajout compétition.',
      });
    } finally {
      setBusyJob(null);
    }
  };

  const handleSyncFixtures = async () => {
    setBusyJob('sync');
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch('/api/admin/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          dates: [syncDate],
          competitions,
          season: syncSeason,
          includeUpcoming,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Échec de synchronisation API-Football.');
      }

      await saveSyncedFixturesAndTeams(
        data.fixtures as Fixture[],
        data.teams as Team[],
        data.updatedCompCounts as Record<string, number>,
        competitions
      );

      await recordLog(
        'sync_fixtures',
        'success',
        `Synchronisation du ${syncDate} : ${(data.fixtures as Fixture[]).length} rencontres et ${(data.teams as Team[]).length} entrées de classement importées.`,
        (data.fixtures as Fixture[]).length
      );
      await loadAdminState();
      await refreshAll();
      setFeedback({
        type: 'success',
        text: `Synchronisation réussie : ${(data.fixtures as Fixture[]).length} matchs et ${(data.teams as Team[]).length} équipes mis à jour.`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Erreur de synchronisation.';
      await recordLog('sync_fixtures', 'error', msg, 0, msg);
      setFeedback({ type: 'error', text: msg });
    } finally {
      setBusyJob(null);
    }
  };

  const handleAnalyzeFixture = async (fixture: Fixture) => {
    if (fixture.hasPrediction) {
      setFeedback({
        type: 'error',
        text: 'Une prédiction est déjà publiée et immuable pour cette rencontre.',
      });
      return;
    }
    setBusyJob(`analyze-${fixture.id}`);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const comp = competitions.find((c) => c.id === fixture.competitionId);
      const res = await fetch('/api/admin/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fixture,
          competitionType: comp?.type ?? 'League',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Erreur lors de l’analyse.');
      }

      const engineOutput: EngineOutput = {
        homeForm: data.homeForm,
        awayForm: data.awayForm,
        h2h: data.h2h,
        matchStats: data.matchStats,
        prediction: data.prediction,
      };
      const aiAnalysis = data.aiAnalysis as AiAnalysis | null;

      const saveRes = await saveAnalysisBundleToFirestore(
        fixture,
        engineOutput,
        aiAnalysis
      );

      if (saveRes.alreadyImmutable) {
        setFeedback({
          type: 'error',
          text: 'Prédiction déjà existante : aucune modification autorisée.',
        });
      } else {
        await recordLog(
          'run_analysis',
          data.aiError ? 'partial' : 'success',
          `Analyse ${fixture.homeTeamName} vs ${fixture.awayTeamName} : statut ${engineOutput.prediction.status}${data.aiError ? ` (Gemini : ${data.aiError})` : ''}`,
          1,
          data.aiError ?? undefined
        );
        setFeedback({
          type: data.aiError ? 'error' : 'success',
          text: data.aiError
            ? `Calcul Poisson enregistré, mais erreur Gemini : ${data.aiError}`
            : `Analyse Poisson + rapport Gemini publiés pour ${fixture.homeTeamName} vs ${fixture.awayTeamName}.`,
        });
      }
      await refreshAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur d’analyse.';
      await recordLog('run_analysis', 'error', msg, 0, msg);
      setFeedback({ type: 'error', text: msg });
    } finally {
      setBusyJob(null);
    }
  };

  const handleBatchAnalyzePending = async () => {
    const candidates = fixtures
      .filter((f) => !f.hasPrediction && f.stateCategory === 'scheduled')
      .slice(0, 5);
    if (candidates.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Aucun match programmé en attente d’analyse.',
      });
      return;
    }
    for (const fix of candidates) {
      await handleAnalyzeFixture(fix);
    }
  };

  const handleVerifyFinishedMatches = async () => {
    setBusyJob('verify');
    setFeedback(null);
    try {
      const predMap = new Map<string, Prediction>(
        predictions.map((p) => [p.fixtureId, p])
      );
      const targets = fixtures
        .filter((f) => f.hasPrediction && predMap.has(f.id))
        .map((f) => ({ fixture: f, prediction: predMap.get(f.id)! }));

      if (targets.length === 0) {
        setFeedback({
          type: 'error',
          text: 'Aucune prédiction publiée à vérifier.',
        });
        setBusyJob(null);
        return;
      }

      const token = await getIdToken();
      const res = await fetch('/api/admin/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ items: targets }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Échec de vérification des résultats.');
      }

      const verifiedList = data.verified as Array<{
        fixture: Fixture;
        result: MatchResult;
        audit: PredictionAudit;
      }>;
      await saveVerificationResultsToFirestore(verifiedList);
      await recordLog(
        'verify_results',
        'success',
        `Contrôle post-match exécuté sur ${verifiedList.length} prédiction(s).`,
        verifiedList.length
      );
      await loadAdminState();
      await refreshAll();
      setFeedback({
        type: 'success',
        text: `${verifiedList.length} prédiction(s) contrôlée(s) et mise(s) à jour.`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Erreur de vérification.';
      await recordLog('verify_results', 'error', msg, 0, msg);
      setFeedback({ type: 'error', text: msg });
    } finally {
      setBusyJob(null);
    }
  };

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAdminUid.trim() || !newAdminEmail.trim()) return;
    setBusyJob('add_admin');
    try {
      const emailNorm = newAdminEmail.trim().toLowerCase();
      await saveAdminUserRecord({
        uid: newAdminUid.trim(),
        email: emailNorm,
        role: newAdminRole,
        active: true,
        createdAt: new Date().toISOString(),
      });

      const token = await getIdToken();
      const updatedEmails = Array.from(
        new Set([
          ...(providerStatus?.authorizedAdmins ?? []),
          emailNorm,
        ])
      );
      await fetch('/api/admin/admins', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ emails: updatedEmails }),
      });

      setNewAdminUid('');
      setNewAdminEmail('');
      await loadAdminState();
      setFeedback({
        type: 'success',
        text: `Administrateur ${emailNorm} ajouté.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Impossible d’ajouter.',
      });
    } finally {
      setBusyJob(null);
    }
  };

  const analyzableFixtures = useMemo(
    () => fixtures.slice(0, 25),
    [fixtures]
  );

  if (!authReady) {
    return (
      <div className="p-8 text-center text-sm text-slate-400">
        Vérification de session Firebase...
      </div>
    );
  }

  if (!user || !isAdmin) {
    return (
      <div className="max-w-lg mx-auto rounded-xl border border-slate-800 bg-[#0F172A] p-8 text-center space-y-5 my-8">
        <ShieldCheck className="w-10 h-10 text-emerald-400 mx-auto" />
        <div className="space-y-2">
          <h1 className="font-display text-2xl font-bold text-white">
            Espace Administrateur Sécurisé
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            {user
              ? `Le compte ${user.email} ne dispose pas des privilèges d'administration. Connectez-vous avec un compte administrateur autorisé.`
              : "Connectez-vous via Google pour ouvrir la console de recherche temps réel (tous les matchs de demain, journaux serveur ESPN + Google Gemini Search Grounding) et gérer le pipeline."}
          </p>
          <div className="rounded-lg bg-[#080D18] border border-slate-800 p-3.5 text-left text-xs text-slate-300 space-y-1">
            <p className="font-semibold text-white">
              Technologies de recherche utilisées :
            </p>
            <p>
              · <span className="text-sky-300">ESPN Live API</span> (<code className="text-[11px] text-slate-400">site.web.api.espn.com</code>) pour calendriers, classements, dépêches et lignes DraftKings.
            </p>
            <p>
              · <span className="text-emerald-300">Google Gemini + Google Search Grounding</span> pour les recherches web multi-sources vérifiables (URL citées, aucune donnée inventée).
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void signIn()}
          className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-lg bg-emerald-500 text-slate-950 text-sm font-semibold hover:bg-emerald-400 transition-colors cursor-pointer"
        >
          <LogIn className="w-4 h-4" />
          Se connecter avec Google
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="border-b border-slate-800/80 pb-5 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Administration &amp; Pipeline Automatisé
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Connecté en tant que{' '}
            <span className="text-emerald-400 font-medium">{user.email}</span>
          </p>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-xl border p-4 text-sm flex items-start gap-3 ${
            feedback.type === 'success'
              ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
              : 'border-rose-500/40 bg-rose-950/30 text-rose-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-400" />
          ) : (
            <AlertTriangle className="w-5 h-5 shrink-0 text-rose-400" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Real-time Research Console for Tomorrow's Matches */}
      <AdminResearchConsole getIdToken={getIdToken} />

      {/* System Readiness Overview */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-4 space-y-1">
          <p className="text-xs text-slate-400">API-Football</p>
          <p
            className={`text-sm font-semibold ${
              providerStatus?.apiConfigured
                ? 'text-emerald-400'
                : 'text-amber-400'
            }`}
          >
            {providerStatus?.apiConfigured
              ? `Connectée (${providerStatus.maskedApiKey})`
              : 'Non configurée'}
          </p>
          <p className="text-[11px] font-mono text-slate-500 tabular-nums">
            Quota restant : {providerStatus?.quotaRemaining ?? '—'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-4 space-y-1">
          <p className="text-xs text-slate-400">Google Gemini API</p>
          <p
            className={`text-sm font-semibold ${
              providerStatus?.geminiConfigured
                ? 'text-emerald-400'
                : 'text-rose-400'
            }`}
          >
            {providerStatus?.geminiConfigured
              ? 'Disponible côté serveur'
              : 'Clé serveur manquante'}
          </p>
          <p className="text-[11px] text-slate-500">Modèle : gemini-4-hydrogen</p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-4 space-y-1">
          <p className="text-xs text-slate-400">Matchs en base</p>
          <p className="font-mono text-xl font-bold text-white tabular-nums">
            {fixtures.length}
          </p>
          <p className="text-[11px] font-mono text-slate-500 tabular-nums">
            {predictions.length} prédiction(s) immuable(s)
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-4 space-y-1">
          <p className="text-xs text-slate-400">Dernière synchro</p>
          <p className="font-mono text-xs text-slate-200 mt-1 tabular-nums">
            {settings?.lastSyncAt || providerStatus?.lastSyncAt
              ? new Date(
                  (settings?.lastSyncAt || providerStatus?.lastSyncAt)!
                ).toLocaleString('fr-FR')
              : 'Jamais exécutée'}
          </p>
        </div>
      </section>

      {/* Provider & API Key Configuration + Manual Pipeline Actions */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleSaveProviderConfig}
          className="rounded-xl border border-slate-800 bg-[#0F172A] p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-sky-400" />
            <h2 className="font-display text-lg font-semibold text-white">
              Fournisseur de données &amp; Clé API-Football
            </h2>
          </div>
          <p className="text-xs text-slate-400">
            La clé API est transmise au serveur backend et n&apos;est jamais stockée dans le navigateur ni exposée aux visiteurs.
          </p>

          <div className="space-y-3">
            <div>
              <label
                htmlFor="api-base-url"
                className="block text-xs font-medium text-slate-300 mb-1"
              >
                Point d&apos;accès fournisseur
              </label>
              <select
                id="api-base-url"
                value={apiBaseUrlInput}
                onChange={(e) => setApiBaseUrlInput(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-[#080D18] border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
              >
                <option value="https://v3.football.api-sports.io">
                  API-Sports Direct (https://v3.football.api-sports.io)
                </option>
                <option value="https://api-football-v1.p.rapidapi.com/v3">
                  RapidAPI (https://api-football-v1.p.rapidapi.com/v3)
                </option>
              </select>
            </div>

            <div>
              <label
                htmlFor="api-football-key"
                className="block text-xs font-medium text-slate-300 mb-1"
              >
                Clé API-Football{' '}
                {providerStatus?.maskedApiKey
                  ? `(actuelle : ${providerStatus.maskedApiKey})`
                  : ''}
              </label>
              <input
                id="api-football-key"
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="Laisser vide pour conserver la clé existante"
                className="w-full px-3 py-2 text-xs rounded-lg bg-[#080D18] border border-slate-800 text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="sync-interval"
                  className="block text-xs font-medium text-slate-300 mb-1"
                >
                  Intervalle auto-synchro (min)
                </label>
                <input
                  id="sync-interval"
                  type="number"
                  min={5}
                  max={1440}
                  value={syncInterval}
                  onChange={(e) => setSyncInterval(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-[#080D18] border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoSyncEnabled}
                    onChange={(e) => setAutoSyncEnabled(e.target.checked)}
                    className="rounded border-slate-700 bg-slate-900 text-emerald-500"
                  />
                  Synchronisation serveur auto
                </label>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={busyJob === 'config'}
            className="w-full sm:w-auto px-4 py-2.5 min-h-[40px] rounded-lg bg-emerald-500 text-slate-950 text-xs font-semibold hover:bg-emerald-400 transition-colors disabled:opacity-60 cursor-pointer"
          >
            {busyJob === 'config'
              ? 'Vérification en cours...'
              : 'Enregistrer et tester la connexion'}
          </button>
        </form>

        {/* Pipeline Execution Controls */}
        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Database className="w-5 h-5 text-emerald-400" />
            <h2 className="font-display text-lg font-semibold text-white">
              Collecte, Calculs &amp; Vérification
            </h2>
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="sync-date"
                  className="block text-xs font-medium text-slate-300 mb-1"
                >
                  Date cible de synchronisation
                </label>
                <input
                  id="sync-date"
                  type="date"
                  value={syncDate}
                  onChange={(e) => setSyncDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-[#080D18] border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label
                  htmlFor="sync-season"
                  className="block text-xs font-medium text-slate-300 mb-1"
                >
                  Saison API-Football
                </label>
                <select
                  id="sync-season"
                  value={syncSeason}
                  onChange={(e) => setSyncSeason(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-[#080D18] border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
                >
                  <option value={2026}>Saison 2026/2027 (2026)</option>
                  <option value={2025}>Saison 2025/2026 (2025)</option>
                  <option value={2024}>Saison 2024/2025 (2024)</option>
                </select>
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeUpcoming}
                onChange={(e) => setIncludeUpcoming(e.target.checked)}
                className="rounded border-slate-700 bg-slate-900 text-emerald-500"
              />
              Importer aussi les 15 prochains matchs et toutes les équipes par compétition
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => void handleInitCompetitions()}
                disabled={busyJob !== null}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 min-h-[40px] rounded-lg border border-slate-700 bg-slate-900 text-xs font-medium text-slate-100 hover:border-slate-500 disabled:opacity-50 cursor-pointer"
              >
                <Database className="w-4 h-4 text-sky-400" />
                Initialiser ligues &amp; équipes
              </button>

              <button
                type="button"
                onClick={() => void handleSyncFixtures()}
                disabled={busyJob !== null}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 min-h-[40px] rounded-lg bg-sky-500 text-slate-950 text-xs font-semibold hover:bg-sky-400 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw
                  className={`w-4 h-4 ${busyJob === 'sync' ? 'animate-spin' : ''}`}
                />
                Synchroniser matchs &amp; classements
              </button>

              <button
                type="button"
                onClick={() => void handleBatchAnalyzePending()}
                disabled={busyJob !== null}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 min-h-[40px] rounded-lg bg-emerald-500 text-slate-950 text-xs font-semibold hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
              >
                <Play className="w-4 h-4" />
                Analyser &amp; Publier (max 5)
              </button>

              <button
                type="button"
                onClick={() => void handleVerifyFinishedMatches()}
                disabled={busyJob !== null}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 min-h-[40px] rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 text-xs font-semibold hover:bg-emerald-500/20 disabled:opacity-50 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                Vérifier résultats terminés
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Competition Management */}
      <section className="rounded-xl border border-slate-800 bg-[#0F172A] p-6 space-y-5">
        <h2 className="font-display text-lg font-semibold text-white">
          Gestion des compétitions suivies
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {competitions.map((comp) => (
            <div
              key={comp.id}
              className="rounded-lg border border-slate-800 bg-[#080D18] p-3 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white truncate">
                  {comp.name}
                </p>
                <p className="text-[11px] font-mono text-slate-400">
                  ID {comp.apiLeagueId} · {comp.country}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleToggleCompetition(comp)}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                  comp.enabled
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                {comp.enabled ? 'Active' : 'Inactive'}
              </button>
            </div>
          ))}
        </div>

        <form
          onSubmit={handleAddCompetition}
          className="pt-4 border-t border-slate-800/80 grid grid-cols-1 sm:grid-cols-5 gap-3"
        >
          <input
            type="number"
            required
            placeholder="ID API-Football (ex: 94)"
            value={newLeagueId}
            onChange={(e) => setNewLeagueId(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg bg-[#080D18] border border-slate-800 text-white"
          />
          <input
            type="text"
            required
            placeholder="Nom (ex: Liga Portugal)"
            value={newLeagueName}
            onChange={(e) => setNewLeagueName(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg bg-[#080D18] border border-slate-800 text-white"
          />
          <input
            type="text"
            required
            placeholder="Pays (ex: Portugal)"
            value={newLeagueCountry}
            onChange={(e) => setNewLeagueCountry(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg bg-[#080D18] border border-slate-800 text-white"
          />
          <select
            value={newLeagueType}
            onChange={(e) =>
              setNewLeagueType(e.target.value as 'League' | 'Cup')
            }
            className="px-3 py-2 text-xs rounded-lg bg-[#080D18] border border-slate-800 text-white"
          >
            <option value="League">League</option>
            <option value="Cup">Cup</option>
          </select>
          <button
            type="submit"
            disabled={busyJob !== null}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-slate-800 text-white hover:bg-slate-700 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Ajouter ligue
          </button>
        </form>
      </section>

      {/* Fixture Analysis Control */}
      <section className="rounded-xl border border-slate-800 bg-[#0F172A] p-6 space-y-4">
        <h2 className="font-display text-lg font-semibold text-white">
          Contrôle des analyses par rencontre
        </h2>
        {analyzableFixtures.length === 0 ? (
          <p className="text-xs text-slate-400">
            Aucune rencontre synchronisée pour le moment.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2.5 px-3 font-medium">Date</th>
                  <th className="py-2.5 px-3 font-medium">Match</th>
                  <th className="py-2.5 px-3 font-medium">Compétition</th>
                  <th className="py-2.5 px-3 font-medium">Statut</th>
                  <th className="py-2.5 px-3 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {analyzableFixtures.map((f) => (
                  <tr key={f.id}>
                    <td className="py-2.5 px-3 font-mono text-slate-400 tabular-nums">
                      {f.dateKey}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-white">
                      {f.homeTeamName} vs {f.awayTeamName}
                    </td>
                    <td className="py-2.5 px-3 text-slate-300">
                      {f.competitionName}
                    </td>
                    <td className="py-2.5 px-3 font-mono">
                      {f.hasPrediction ? (
                        <span className="text-emerald-400">
                          Publiée (immuable)
                        </span>
                      ) : (
                        <span className="text-amber-400">Non publiée</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {!f.hasPrediction && f.stateCategory === 'scheduled' ? (
                        <button
                          type="button"
                          onClick={() => void handleAnalyzeFixture(f)}
                          disabled={busyJob !== null}
                          className="px-3 py-1.5 rounded bg-emerald-500 text-slate-950 font-semibold hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
                        >
                          {busyJob === `analyze-${f.id}`
                            ? 'Calcul...'
                            : 'Analyser & Publier'}
                        </button>
                      ) : (
                        <span className="text-slate-500">Verrouillée</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Logs & Admin Role Management */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-white">
            Journaux d&apos;exécution et erreurs
          </h2>
          {logs.length === 0 ? (
            <p className="text-xs text-slate-400">
              Aucun journal enregistré pour le moment.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
              {logs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-lg border border-slate-800 bg-[#080D18] p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between font-mono">
                    <span
                      className={
                        log.status === 'success'
                          ? 'text-emerald-400'
                          : log.status === 'partial'
                            ? 'text-amber-400'
                            : 'text-rose-400'
                      }
                    >
                      {log.jobType} · {log.status}
                    </span>
                    <span className="text-slate-500 tabular-nums">
                      {new Date(log.createdAt).toLocaleString('fr-FR')}
                    </span>
                  </div>
                  <p className="text-slate-200">{log.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-white">
            Gestion des administrateurs
          </h2>
          <ul className="space-y-2 text-xs">
            <li className="rounded-lg border border-slate-800 bg-[#080D18] p-3 flex items-center justify-between">
              <span className="text-white font-medium">dnikemc@gmail.com</span>
              <span className="font-mono text-emerald-400">super_admin</span>
            </li>
            {admins.map((a) => (
              <li
                key={a.uid}
                className="rounded-lg border border-slate-800 bg-[#080D18] p-3 flex items-center justify-between"
              >
                <div>
                  <p className="text-white font-medium">{a.email}</p>
                  <p className="font-mono text-[10px] text-slate-500">
                    UID : {a.uid}
                  </p>
                </div>
                <span className="font-mono text-sky-400">{a.role}</span>
              </li>
            ))}
          </ul>

          <form
            onSubmit={handleAddAdmin}
            className="pt-3 border-t border-slate-800/80 space-y-2.5"
          >
            <p className="text-xs font-medium text-slate-300">
              Ajouter un administrateur autorisé
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                required
                placeholder="Firebase UID"
                value={newAdminUid}
                onChange={(e) => setNewAdminUid(e.target.value)}
                className="px-3 py-2 text-xs rounded-lg bg-[#080D18] border border-slate-800 text-white"
              />
              <input
                type="email"
                required
                placeholder="E-mail Google"
                value={newAdminEmail}
                onChange={(e) => setNewAdminEmail(e.target.value)}
                className="px-3 py-2 text-xs rounded-lg bg-[#080D18] border border-slate-800 text-white"
              />
              <select
                value={newAdminRole}
                onChange={(e) =>
                  setNewAdminRole(
                    e.target.value as 'super_admin' | 'analyst_admin'
                  )
                }
                className="px-3 py-2 text-xs rounded-lg bg-[#080D18] border border-slate-800 text-white"
              >
                <option value="analyst_admin">analyst_admin</option>
                <option value="super_admin">super_admin</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={busyJob !== null}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-800 text-white hover:bg-slate-700 cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              Autoriser cet administrateur
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
