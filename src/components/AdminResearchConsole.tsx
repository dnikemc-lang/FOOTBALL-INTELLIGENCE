import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Pause,
  Play,
  Radar,
  RefreshCw,
  Search,
  Terminal,
  XCircle,
} from 'lucide-react';
import { getParisDateKey, shiftDateKey } from '../engine/releasePolicy';
import type { AdminResearchConsolePayload } from '../types/football';

function formatParisTime(iso: string | null | undefined, withDate = false): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('fr-FR', {
      timeZone: 'Europe/Paris',
      ...(withDate ? { day: '2-digit', month: '2-digit' } : {}),
      hour: '2-digit',
      minute: '2-digit',
      second: withDate ? undefined : '2-digit',
    });
  } catch {
    return '—';
  }
}

export function AdminResearchConsole({
  getIdToken,
}: {
  getIdToken: () => Promise<string | null>;
}) {
  const defaultTomorrow = useMemo(() => shiftDateKey(getParisDateKey(), 1), []);
  const [targetDate, setTargetDate] = useState(defaultTomorrow);
  const [data, setData] = useState<AdminResearchConsolePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [autoPoll, setAutoPoll] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [logFilter, setLogFilter] = useState<'all' | 'error' | 'gemini' | 'espn' | 'market'>('all');
  const [selectedFixtureId, setSelectedFixtureId] = useState<string | null>(null);

  const loadConsole = useCallback(async () => {
    try {
      const token = await getIdToken();
      if (!token) {
        setError('Session administrateur non disponible.');
        setLoading(false);
        return;
      }
      const res = await fetch(
        `/api/admin/research-console?date=${encodeURIComponent(targetDate)}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const json = (await res.json()) as AdminResearchConsolePayload & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'Erreur de lecture de la console temps réel.');
      }
      setData(json);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Impossible de contacter la console de recherche.'
      );
    } finally {
      setLoading(false);
    }
  }, [getIdToken, targetDate]);

  useEffect(() => {
    void loadConsole();
  }, [loadConsole]);

  useEffect(() => {
    if (!autoPoll) return;
    const id = window.setInterval(() => {
      void loadConsole();
    }, 4000);
    return () => window.clearInterval(id);
  }, [autoPoll, loadConsole]);

  const handleScanMatch = async (fixtureId: string, forceGemini = false) => {
    setBusyKey(`${forceGemini ? 'gem' : 'scan'}-${fixtureId}`);
    setError(null);
    try {
      const token = await getIdToken();
      const res = await fetch('/api/admin/research-refresh', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          mode: 'single',
          fixtureId,
          forceGemini,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'Échec du scan en direct.');
      }
      await loadConsole();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du scan.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleBatchScan = async () => {
    setBusyKey('batch');
    setError(null);
    try {
      const token = await getIdToken();
      const res = await fetch('/api/admin/research-refresh', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          mode: 'batch',
          dateKey: targetDate,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'Échec du scan groupé.');
      }
      await loadConsole();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du scan groupé.');
    } finally {
      setBusyKey(null);
    }
  };

  const inFlightIds = useMemo(
    () => new Set((data?.inFlight ?? []).map((i) => i.fixtureId)),
    [data?.inFlight]
  );

  const filteredLogs = useMemo(() => {
    const list = data?.executionLogs ?? [];
    return list.filter((log) => {
      if (selectedFixtureId && log.fixtureId !== selectedFixtureId) return false;
      if (logFilter === 'error') return log.status === 'error';
      if (logFilter === 'gemini')
        return log.stage === 'gemini_search' || log.stage === 'gemini_structure';
      if (logFilter === 'espn') return log.stage === 'espn_fetch';
      if (logFilter === 'market') return log.stage === 'market_change';
      return true;
    });
  }, [data?.executionLogs, logFilter, selectedFixtureId]);

  const scannedCount = useMemo(
    () => (data?.matches ?? []).filter((m) => (m.dossier?.scanCount ?? 0) > 0).length,
    [data?.matches]
  );

  const sourcesTotal = useMemo(
    () =>
      (data?.matches ?? []).reduce(
        (acc, m) => acc + (m.dossier?.sourcesCheckedCount ?? 0),
        0
      ),
    [data?.matches]
  );

  return (
    <section
      aria-label="Console de recherche temps réel"
      className="rounded-xl border border-amber-500/35 bg-[#0A101F] p-4 sm:p-6 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Radar className="w-5 h-5 text-amber-400 shrink-0" />
            <h2 className="font-display text-lg sm:text-xl font-bold text-white">
              Console de Recherche Temps Réel (Veille Jour J)
            </h2>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono border ${
                autoPoll
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-slate-800 border-slate-700 text-slate-300'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  autoPoll ? 'bg-emerald-400 animate-pulse' : 'bg-slate-400'
                }`}
              />
              {autoPoll ? 'Direct · 4s' : 'En pause'}
            </span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed max-w-3xl">
            Journal transparent et vérifiable de chaque requête réelle exécutée par le serveur pour les matchs à venir (ESPN officiel + Google Gemini Search Grounding). Aucune donnée simulée, aucune erreur masquée.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            type="date"
            aria-label="Date des matchs suivis"
            value={targetDate}
            onChange={(e) => {
              setSelectedFixtureId(null);
              setTargetDate(e.target.value);
            }}
            className="px-3 py-2 rounded-lg bg-[#080D18] border border-slate-700 text-xs font-mono text-white"
          />
          <button
            type="button"
            onClick={() => setAutoPoll((p) => !p)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-slate-900 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
          >
            {autoPoll ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {autoPoll ? 'Pause' : 'Reprendre'}
          </button>
          <button
            type="button"
            onClick={() => void loadConsole()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-slate-900 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Rafraîchir
          </button>
          <button
            type="button"
            disabled={busyKey !== null}
            onClick={() => void handleBatchScan()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
            {busyKey === 'batch' ? 'Scan en cours...' : 'Scanner 6 matchs'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* Honest Tech Stack Cards */}
      {data && (
        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400 flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5 text-sky-400" />
            Technologies réellement utilisées pour les recherches
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            {data.techStack.map((item) => (
              <div
                key={item.name}
                className={`rounded-xl border p-3.5 space-y-1.5 bg-[#080D18] ${
                  item.status === 'active'
                    ? 'border-emerald-500/30'
                    : item.status === 'degraded'
                      ? 'border-amber-500/40'
                      : 'border-rose-500/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-semibold text-white leading-snug">
                    {item.name}
                  </p>
                  <span
                    className={`shrink-0 px-2 py-0.5 rounded font-mono text-[10px] font-semibold ${
                      item.status === 'active'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : item.status === 'degraded'
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-rose-500/15 text-rose-300'
                    }`}
                  >
                    {item.status === 'active'
                      ? 'ACTIF'
                      : item.status === 'degraded'
                        ? 'DÉGRADÉ'
                        : 'ABSENT'}
                  </span>
                </div>
                <p className="font-mono text-[10px] text-sky-300/90 break-all">
                  {item.endpointOrModel}
                </p>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  {item.role}
                </p>
                <p
                  className={`text-[11px] pt-1 border-t border-slate-800/80 ${
                    item.status === 'degraded'
                      ? 'text-amber-300'
                      : item.status === 'missing'
                        ? 'text-rose-300'
                        : 'text-slate-400'
                  }`}
                >
                  {item.note}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Gemini Honest Quota Warning Banner */}
      {data?.geminiHealth.status === 'quota_exceeded' && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-amber-100">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-semibold text-amber-300">
                Constat honnête : Google Gemini Search Grounding est en HTTP 429 (Quota dépassé)
              </p>
              <p className="text-amber-100/85">
                {data.geminiHealth.lastErrorMessage} Dernier contrôle :{' '}
                {formatParisTime(data.geminiHealth.lastCheckedAt, true)} (Paris). En attendant la réinitialisation du quota, la plateforme n&apos;invente aucune source web et maintient le flux réel ESPN.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Live Counters + Active In-Flight */}
      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-lg bg-[#080D18] border border-slate-800 p-3">
            <p className="text-[11px] text-slate-400">Matchs suivis ({data.dateKey})</p>
            <p className="font-mono text-xl font-bold text-white tabular-nums mt-0.5">
              {data.matches.length}
            </p>
          </div>
          <div className="rounded-lg bg-[#080D18] border border-slate-800 p-3">
            <p className="text-[11px] text-slate-400">Matchs déjà scannés</p>
            <p className="font-mono text-xl font-bold text-emerald-400 tabular-nums mt-0.5">
              {scannedCount} / {data.matches.length}
            </p>
          </div>
          <div className="rounded-lg bg-[#080D18] border border-slate-800 p-3">
            <p className="text-[11px] text-slate-400">Sources web vérifiées</p>
            <p className="font-mono text-xl font-bold text-sky-400 tabular-nums mt-0.5">
              {sourcesTotal}
            </p>
          </div>
          <div className="rounded-lg bg-[#080D18] border border-slate-800 p-3">
            <p className="text-[11px] text-slate-400">Scans actifs en ce moment</p>
            <p className="font-mono text-xl font-bold text-amber-400 tabular-nums mt-0.5">
              {data.inFlight.length}
            </p>
          </div>
        </div>
      )}

      {data && data.inFlight.length > 0 && (
        <div className="rounded-lg border border-sky-500/40 bg-sky-500/10 p-3 space-y-1.5">
          <p className="text-xs font-semibold text-sky-300 flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 animate-pulse" />
            Recherches en cours d&apos;exécution en direct :
          </p>
          {data.inFlight.map((item) => (
            <div
              key={item.fixtureId}
              className="text-xs font-mono text-slate-100 flex flex-wrap justify-between gap-2"
            >
              <span>
                {item.matchLabel} — <span className="text-sky-300">{item.stage}</span>
              </span>
              <span className="text-slate-400">
                Démarré {formatParisTime(item.startedAt)}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Full Table of Tomorrow's Matches */}
      {data && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">
              État réel de recherche pour chaque match ({data.matches.length})
            </h3>
            {selectedFixtureId && (
              <button
                type="button"
                onClick={() => setSelectedFixtureId(null)}
                className="text-xs text-sky-400 hover:text-sky-300 cursor-pointer"
              >
                Afficher tous les journaux
              </button>
            )}
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#080D18]">
            <table className="w-full text-left text-xs min-w-[780px]">
              <thead className="bg-[#0F172A] text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-3 py-2.5">Heure (Paris)</th>
                  <th className="px-3 py-2.5">Match &amp; Ligue</th>
                  <th className="px-3 py-2.5">Moteur utilisé</th>
                  <th className="px-3 py-2.5">Scans / Sources</th>
                  <th className="px-3 py-2.5">Dernier fait relevé</th>
                  <th className="px-3 py-2.5">MàJ</th>
                  <th className="px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {data.matches.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                      Aucun match programmé pour le {data.dateKey}.
                    </td>
                  </tr>
                ) : (
                  data.matches.map(({ fixture, dossier }) => {
                    const isRunning = inFlightIds.has(fixture.id);
                    const isSelected = selectedFixtureId === fixture.id;
                    const lastMove = dossier?.movements?.[0]?.headline;
                    const usedGemini = dossier?.modelUsed?.includes('gemini');
                    return (
                      <tr
                        key={fixture.id}
                        onClick={() =>
                          setSelectedFixtureId(isSelected ? null : fixture.id)
                        }
                        className={`transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-sky-500/10'
                            : 'hover:bg-slate-900/70'
                        }`}
                      >
                        <td className="px-3 py-2.5 font-mono text-slate-300 whitespace-nowrap tabular-nums">
                          {formatParisTime(fixture.kickoffIso).slice(0, 5)}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-white">
                            {fixture.homeTeamName} vs {fixture.awayTeamName}
                          </div>
                          <div className="text-[11px] text-slate-400 flex items-center gap-2">
                            <span>{fixture.competitionName}</span>
                            <Link
                              to={`/match/${fixture.slug || fixture.id}`}
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-0.5 text-sky-400 hover:underline"
                            >
                              Dossier <ExternalLink className="w-2.5 h-2.5" />
                            </Link>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {isRunning ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 font-mono text-[10px]">
                              <RefreshCw className="w-3 h-3 animate-spin" />
                              En cours
                            </span>
                          ) : !dossier || dossier.scanCount === 0 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 text-slate-400 font-mono text-[10px]">
                              En attente
                            </span>
                          ) : usedGemini ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-mono text-[10px]">
                              <CheckCircle2 className="w-3 h-3" />
                              ESPN + Gemini
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 font-mono text-[10px]">
                              ESPN seul
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-mono whitespace-nowrap tabular-nums">
                          <span className="text-white">{dossier?.scanCount ?? 0}</span>
                          <span className="text-slate-500"> / </span>
                          <span className="text-sky-400">
                            {dossier?.sourcesCheckedCount ?? 0} src
                          </span>
                        </td>
                        <td className="px-3 py-2.5 max-w-[300px]">
                          <p className="truncate text-slate-300">
                            {lastMove || 'Pas encore scanné.'}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-slate-400 whitespace-nowrap tabular-nums">
                          {dossier ? formatParisTime(dossier.lastRefreshedAt) : '—'}
                        </td>
                        <td
                          className="px-3 py-2.5 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busyKey !== null || isRunning}
                              onClick={() => void handleScanMatch(fixture.id, false)}
                              className="px-2.5 py-1 rounded bg-slate-800 border border-slate-700 text-[11px] font-medium text-slate-100 hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
                            >
                              {busyKey === `scan-${fixture.id}` ? '...' : 'Scanner'}
                            </button>
                            <button
                              type="button"
                              disabled={busyKey !== null || isRunning}
                              onClick={() => void handleScanMatch(fixture.id, true)}
                              title="Forcer un appel direct Google Gemini Search"
                              className="px-2.5 py-1 rounded bg-amber-500/20 border border-amber-500/40 text-[11px] font-medium text-amber-200 hover:bg-amber-500/30 disabled:opacity-50 cursor-pointer"
                            >
                              {busyKey === `gem-${fixture.id}` ? '...' : 'Test Gemini'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Real-time Monospace Execution Log Terminal */}
      <div className="space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Terminal className="w-4 h-4 text-emerald-400" />
            Journal serveur en direct ({filteredLogs.length})
            {selectedFixtureId && (
              <span className="text-[11px] font-mono text-sky-400">
                (filtré sur 1 match)
              </span>
            )}
          </h3>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', 'Tous'],
                ['error', 'Erreurs'],
                ['gemini', 'Gemini'],
                ['espn', 'ESPN'],
                ['market', 'Marché'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setLogFilter(key)}
                className={`px-2.5 py-1 rounded text-[11px] font-mono cursor-pointer transition-colors ${
                  logFilter === key
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    : 'bg-[#080D18] text-slate-400 border border-slate-800 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#050911] p-3.5 max-h-[380px] overflow-y-auto space-y-2 font-mono text-[11px]">
          {filteredLogs.length === 0 ? (
            <p className="text-slate-500 py-4 text-center">
              Aucune entrée correspondant à ce filtre pour le moment. Lancez un scan ou attendez le prochain cycle automatique.
            </p>
          ) : (
            filteredLogs.map((log) => (
              <div
                key={log.id}
                className="border-b border-slate-900 pb-2 last:border-b-0 last:pb-0 space-y-0.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-slate-500 tabular-nums">
                    [{formatParisTime(log.timestamp, true)}]
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 font-semibold ${
                      log.status === 'ok'
                        ? 'text-emerald-400'
                        : log.status === 'error'
                          ? 'text-rose-400'
                          : log.status === 'fallback'
                            ? 'text-amber-400'
                            : 'text-sky-400'
                    }`}
                  >
                    {log.status === 'error' && <XCircle className="w-3 h-3" />}
                    {log.status === 'ok' && <CheckCircle2 className="w-3 h-3" />}
                    {log.status === 'fallback' && <AlertTriangle className="w-3 h-3" />}
                    {log.stage}
                  </span>
                  <span className="text-slate-400">({log.engine})</span>
                  {typeof log.httpStatus === 'number' && (
                    <span
                      className={
                        log.httpStatus >= 400 ? 'text-rose-400' : 'text-emerald-300'
                      }
                    >
                      HTTP {log.httpStatus}
                    </span>
                  )}
                  {typeof log.durationMs === 'number' && (
                    <span className="text-slate-500 tabular-nums">
                      {log.durationMs}ms
                    </span>
                  )}
                  {log.matchLabel && (
                    <span className="text-sky-300">{log.matchLabel}</span>
                  )}
                </div>
                <p className="text-slate-200 pl-2">{log.message}</p>
                {log.query && (
                  <p className="text-slate-500 pl-2 break-all">
                    Requête : &quot;{log.query}&quot;
                  </p>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
