import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  BrainCircuit,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Flame,
  Lock,
  Newspaper,
  Radar,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  fetchMatchDetailBundle,
  isStaticApiUnavailable,
  refreshMatchResearchApi,
  resolvePublicApiUrl,
  type MatchDetailBundle,
} from '../services/firestoreData';
import { TeamCrest } from '../components/TeamCrest';
import { INSUFFICIENT_DATA_MESSAGE } from '../engine/poisson';
import {
  formatFrenchReleaseDate,
  getCountdownToReleaseParis,
  getParisDateKey,
  isMatchReleasedForDay,
} from '../engine/releasePolicy';
import type { ExpertRiskLevel } from '../types/football';

function riskTone(level: ExpertRiskLevel): string {
  switch (level) {
    case 'TRÈS FAIBLE':
      return 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300';
    case 'FAIBLE':
      return 'bg-sky-500/15 border-sky-500/50 text-sky-300';
    case 'MODÉRÉ':
      return 'bg-amber-500/15 border-amber-500/50 text-amber-300';
    default:
      return 'bg-rose-500/15 border-rose-500/50 text-rose-300';
  }
}

export function MatchDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [bundle, setBundle] = useState<MatchDetailBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [researchBusy, setResearchBusy] = useState(false);
  const [researchError, setResearchError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchMatchDetailBundle(id)
      .then((res) => {
        if (!cancelled) setBundle(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Impossible de charger la fiche du match.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    if (bundle?.fixture) {
      document.title = `${bundle.fixture.homeTeamName} vs ${bundle.fixture.awayTeamName} – FOOTBALL INTELLIGENT EXPERT ANALYSE`;
    }
    return () => {
      document.title =
        'FOOTBALL INTELLIGENT EXPERT ANALYSE – Pronostics & Analyses Expert Football';
    };
  }, [bundle]);

  const handleGenerateAiReport = async () => {
    if (!bundle?.fixture) return;
    setAiBusy(true);
    setAiError(null);
    try {
      if (isStaticApiUnavailable()) {
        throw new Error(
          "La recherche web en direct nécessite le serveur Node.js actif. Les calculs statistiques Poisson, le verdict faible risque, l'enjeu classement et les confrontations restent entièrement disponibles en temps réel."
        );
      }
      const res = await fetch(resolvePublicApiUrl('/api/public/analyze'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fixtureId: bundle.fixture.id }),
      });
      const ct = res.headers.get('content-type') ?? '';
      if (!ct.includes('application/json')) {
        throw new Error(
          "La recherche web en direct nécessite le serveur Node.js actif. Les calculs statistiques Poisson, le verdict faible risque, l'enjeu classement et les confrontations restent entièrement disponibles en temps réel."
        );
      }
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data.error || "Impossible de générer l'analyse Expert."
        );
      }
      setBundle((prev) =>
        prev
          ? {
              ...prev,
              aiAnalysis: data.aiAnalysis,
            }
          : prev
      );
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : "Erreur lors de la génération de l'analyse Expert en direct."
      );
    } finally {
      setAiBusy(false);
    }
  };

  const handleRefreshResearch = async () => {
    if (!bundle?.fixture) return;
    setResearchBusy(true);
    setResearchError(null);
    try {
      const dossier = await refreshMatchResearchApi(bundle.fixture.id);
      setBundle((prev) =>
        prev ? { ...prev, prematchResearch: dossier } : prev
      );
    } catch (err) {
      setResearchError(
        err instanceof Error
          ? err.message
          : "Impossible d'actualiser la veille en direct."
      );
    } finally {
      setResearchBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-36 rounded-xl border border-slate-800 bg-[#0F172A] animate-pulse" />
        <div className="h-64 rounded-xl border border-slate-800 bg-[#0F172A] animate-pulse" />
      </div>
    );
  }

  if (error || !bundle || !bundle.fixture) {
    return (
      <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-6 sm:p-8 text-center space-y-4">
        <AlertCircle className="w-8 h-8 text-amber-400 mx-auto" />
        <h1 className="font-display text-xl font-bold text-white">
          Rencontre introuvable
        </h1>
        <p className="text-sm text-slate-400 max-w-md mx-auto">
          {error ??
            "Cette rencontre n'est pas encore enregistrée dans le calendrier actif."}
        </p>
        <Link
          to="/"
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-500 text-slate-950 hover:bg-emerald-400"
        >
          <ArrowLeft className="w-4 h-4" />
          Retour au calendrier
        </Link>
      </div>
    );
  }

  const {
    fixture,
    homeTeam,
    awayTeam,
    homeForm,
    awayForm,
    h2h,
    matchStats,
    prediction,
    aiAnalysis,
    audit,
  } = bundle;

  const todayParis = bundle.todayParis || getParisDateKey();
  const isEmbargoed =
    Boolean(bundle.embargoed) ||
    !isMatchReleasedForDay(fixture.dateKey, todayParis, fixture.stateCategory);
  const dossier = bundle.prematchResearch ?? null;
  const verdict = isEmbargoed ? undefined : prediction?.expertVerdict;

  const hasOfficialScore =
    fixture.goalsHome !== null &&
    fixture.goalsHome !== undefined &&
    fixture.goalsAway !== null &&
    fixture.goalsAway !== undefined;

  const comparisonData = [
    {
      metric: 'Indice Offensif',
      [fixture.homeTeamName]: matchStats?.homeAttackIndex ?? 0,
      [fixture.awayTeamName]: matchStats?.awayAttackIndex ?? 0,
    },
    {
      metric: 'Vulnérabilité Déf.',
      [fixture.homeTeamName]: matchStats?.homeDefenseIndex ?? 0,
      [fixture.awayTeamName]: matchStats?.awayDefenseIndex ?? 0,
    },
    {
      metric: 'Buts Marqués / M.',
      [fixture.homeTeamName]: homeForm?.avgGoalsFor ?? 0,
      [fixture.awayTeamName]: awayForm?.avgGoalsFor ?? 0,
    },
    {
      metric: 'Buts Encaissés / M.',
      [fixture.homeTeamName]: homeForm?.avgGoalsAgainst ?? 0,
      [fixture.awayTeamName]: awayForm?.avgGoalsAgainst ?? 0,
    },
  ];

  const probChartData =
    prediction && prediction.status === 'published'
      ? [
          { issue: `1 (Dom.)`, proba: prediction.probHome },
          { issue: 'X (Nul)', proba: prediction.probDraw },
          { issue: `2 (Ext.)`, proba: prediction.probAway },
        ]
      : [];

  return (
    <div className="space-y-6 sm:space-y-7 min-w-0">
      <div>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Retour aux matchs du jour
        </Link>
      </div>

      {/* Match Header — Official Data */}
      <section className="rounded-xl border border-slate-800 bg-[#0F172A] p-4 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 border-b border-slate-800/80 pb-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-sky-400">
              {fixture.competitionName}
            </span>
            {fixture.round && (
              <>
                <span aria-hidden="true">·</span>
                <span>{fixture.round}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
              <Calendar className="w-3.5 h-3.5" />
              {new Date(fixture.kickoffIso).toLocaleString('fr-FR', {
                timeZone: 'Europe/Paris',
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
            {fixture.venue && (
              <>
                <span aria-hidden="true">·</span>
                <span>{fixture.venue}</span>
              </>
            )}
          </div>

          <div className="font-mono text-xs">
            {isEmbargoed ? (
              <span className="inline-flex items-center gap-1.5 text-amber-300 font-semibold">
                <Lock className="w-3.5 h-3.5" />
                Verrou Jour J
              </span>
            ) : (
              <>
                Fiabilité :{' '}
                <strong
                  className={
                    matchStats?.dataReliability === 'HIGH'
                      ? 'text-emerald-400'
                      : matchStats?.dataReliability === 'MEDIUM'
                        ? 'text-sky-400'
                        : 'text-amber-400'
                  }
                >
                  {matchStats?.dataReliability ?? 'NON ANALYSÉ'}
                </strong>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 items-center gap-5 py-1">
          <div className="flex flex-col items-center text-center gap-2">
            <TeamCrest
              src={fixture.homeTeamLogo}
              name={fixture.homeTeamName}
              size="lg"
            />
            <h1 className="font-display text-lg sm:text-xl font-bold text-white">
              {fixture.homeTeamName}
            </h1>
            <p className="text-xs text-slate-400 font-mono">
              Domicile · Rang {homeTeam?.leagueRank ?? '—'}
              {typeof homeTeam?.points === 'number' ? ` · ${homeTeam.points} pts` : ''}
            </p>
          </div>

          <div className="flex flex-col items-center justify-center text-center space-y-2">
            <span className="text-xs font-medium text-slate-400">
              {fixture.stateCategory === 'live'
                ? fixture.elapsed
                  ? `En direct ${fixture.elapsed}'`
                  : 'En direct'
                : fixture.stateCategory === 'finished'
                  ? 'Terminé'
                  : fixture.stateCategory === 'postponed'
                    ? 'Reporté'
                    : fixture.stateCategory === 'cancelled'
                      ? 'Annulé'
                      : 'À venir'}
            </span>
            <div className="px-6 py-3 rounded-xl bg-[#080D18] border border-slate-800 font-mono text-2xl sm:text-3xl font-bold text-white tabular-nums">
              {hasOfficialScore
                ? `${fixture.goalsHome} - ${fixture.goalsAway}`
                : 'VS'}
            </div>
            {audit && (
              <span
                className={`text-xs font-mono font-semibold ${
                  audit.overallStatus === 'VALIDÉE'
                    ? 'text-emerald-400'
                    : audit.overallStatus === 'ÉCHOUÉE'
                      ? 'text-rose-400'
                      : 'text-sky-400'
                }`}
              >
                Vérification : {audit.overallStatus}
              </span>
            )}
          </div>

          <div className="flex flex-col items-center text-center gap-2">
            <TeamCrest
              src={fixture.awayTeamLogo}
              name={fixture.awayTeamName}
              size="lg"
            />
            <h2 className="font-display text-lg sm:text-xl font-bold text-white">
              {fixture.awayTeamName}
            </h2>
            <p className="text-xs text-slate-400 font-mono">
              Extérieur · Rang {awayTeam?.leagueRank ?? '—'}
              {typeof awayTeam?.points === 'number' ? ` · ${awayTeam.points} pts` : ''}
            </p>
          </div>
        </div>
      </section>

      {/* STRICT D-DAY EMBARGO: Show Live 24/7 Pre-Match Research Dossier instead of ANY prediction */}
      {isEmbargoed ? (
        <section
          aria-label="Dossier de veille avant-match et verrou Jour J"
          className="space-y-5"
        >
          <div className="rounded-xl border border-amber-500/45 bg-gradient-to-br from-[#1A160B] via-[#101521] to-[#080D18] p-5 sm:p-6 space-y-5">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-800/80 pb-4">
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-lg bg-amber-500/15 border border-amber-500/45 flex items-center justify-center shrink-0">
                  <Radar className="w-5 h-5 text-amber-400 animate-pulse" />
                </div>
                <div>
                  <p className="text-[11px] font-mono uppercase tracking-wider text-amber-300">
                    Verrou Jour J actif · Prédiction non publiée
                  </p>
                  <h2 className="font-display text-lg sm:text-2xl font-bold text-white mt-0.5">
                    Recherches IA en cours avant le match
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-300 mt-1 leading-relaxed max-w-2xl">
                    Aucun verdict ni probabilité n&apos;est affiché avant le{' '}
                    <strong className="text-amber-300">
                      {formatFrenchReleaseDate(fixture.dateKey)}
                    </strong>{' '}
                    à 00h00 (Paris). Notre système fouille l&apos;actualité en temps réel 24/7 jusqu&apos;au jour J afin d&apos;intégrer les annonces de dernière minute.
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row md:flex-col items-start sm:items-center md:items-end gap-2.5 shrink-0">
                <div className="px-3.5 py-2 rounded-lg bg-[#080D18] border border-amber-500/40">
                  <p className="text-[10px] text-slate-400 inline-flex items-center gap-1">
                    <Clock className="w-3 h-3 text-amber-400" />
                    Déverrouillage Jour J
                  </p>
                  <p className="font-mono text-sm font-bold text-amber-300 tabular-nums mt-0.5">
                    {getCountdownToReleaseParis(fixture.dateKey).label}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleRefreshResearch()}
                  disabled={researchBusy}
                  className="inline-flex items-center justify-center gap-2 px-3.5 py-2 min-h-[40px] rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${researchBusy ? 'animate-spin' : ''}`}
                  />
                  {researchBusy
                    ? 'Recherche web en cours...'
                    : 'Actualiser la veille'}
                </button>
              </div>
            </div>

            {researchError && (
              <p className="text-xs text-rose-300 bg-rose-950/40 border border-rose-500/35 rounded-lg px-3 py-2">
                {researchError}
              </p>
            )}

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-lg bg-[#080D18] border border-slate-800 p-3">
                <p className="text-[11px] text-slate-400">Statut</p>
                <p className="text-xs sm:text-sm font-semibold text-amber-300 mt-0.5">
                  En veille active
                </p>
              </div>
              <div className="rounded-lg bg-[#080D18] border border-slate-800 p-3">
                <p className="text-[11px] text-slate-400">Rafraîchissements</p>
                <p className="font-mono text-lg font-bold text-white tabular-nums mt-0.5">
                  {dossier?.scanCount ?? 0}
                </p>
              </div>
              <div className="rounded-lg bg-[#080D18] border border-slate-800 p-3">
                <p className="text-[11px] text-slate-400">Sources web vérifiées</p>
                <p className="font-mono text-lg font-bold text-sky-400 tabular-nums mt-0.5">
                  {dossier?.sourcesCheckedCount ?? 0}
                </p>
              </div>
              <div className="rounded-lg bg-[#080D18] border border-slate-800 p-3">
                <p className="text-[11px] text-slate-400">Dernière mise à jour</p>
                <p className="font-mono text-xs sm:text-sm font-semibold text-emerald-400 mt-1 tabular-nums">
                  {dossier?.lastRefreshedAt
                    ? new Date(dossier.lastRefreshedAt).toLocaleTimeString('fr-FR', {
                        timeZone: 'Europe/Paris',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : 'En attente'}
                </p>
              </div>
            </div>
          </div>

          {/* Factual Live Research Grid (ZERO verdict before D-day) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl bg-[#0F172A] border border-slate-800 p-4 sm:p-5 space-y-2">
              <h3 className="text-xs font-semibold text-sky-400 flex items-center gap-1.5">
                <Newspaper className="w-4 h-4" />
                Actualités clubs &amp; dernières annonces
              </h3>
              <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                {dossier?.clubNewsSummary ??
                  "Surveillance continue des conférences de presse, déclarations d'entraîneurs et communiqués officiels."}
              </p>
            </div>

            <div className="rounded-xl bg-[#0F172A] border border-slate-800 p-4 sm:p-5 space-y-2">
              <h3 className="text-xs font-semibold text-emerald-400 flex items-center gap-1.5">
                <Users className="w-4 h-4" />
                Joueurs clés, blessures &amp; incertitudes
              </h3>
              <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                {dossier?.injuriesAndAbsences ??
                  'Veille active sur les absences confirmées, retours et joueurs incertains.'}
              </p>
            </div>

            <div className="rounded-xl bg-[#0F172A] border border-amber-500/30 p-4 sm:p-5 space-y-2">
              <h3 className="text-xs font-semibold text-amber-400 flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4" />
                Polémiques &amp; coulisses surveillées
              </h3>
              <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                {dossier?.controversiesWatch ??
                  'Aucune polémique confirmée détectée à ce stade.'}
              </p>
            </div>

            <div className="rounded-xl bg-[#0F172A] border border-sky-500/30 p-4 sm:p-5 space-y-2.5">
              <h3 className="text-xs font-semibold text-sky-300 flex items-center gap-1.5">
                <Scale className="w-4 h-4" />
                Tendances des sources publiques &amp; marché
              </h3>
              <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                {dossier?.publicConsensusSummary ??
                  "Collecte des analyses publiques en cours. Aucun verdict final n'est publié avant le jour J."}
              </p>
              {dossier?.marketMovementLines &&
                dossier.marketMovementLines.length > 0 && (
                  <ul className="space-y-1 text-xs font-mono text-sky-200/90 pt-1 border-t border-slate-800/80">
                    {dossier.marketMovementLines.map((line, i) => (
                      <li key={i}>· {line}</li>
                    ))}
                  </ul>
                )}
              {dossier?.sourceMentions &&
                dossier.sourceMentions.homeCount +
                  dossier.sourceMentions.drawCount +
                  dossier.sourceMentions.awayCount >
                  0 && (
                  <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
                    <div className="flex flex-wrap justify-between text-[11px] font-mono text-slate-300 gap-2">
                      <span>
                        {fixture.homeTeamName} : {dossier.sourceMentions.homeCount} source(s)
                      </span>
                      <span>
                        Équilibré / nul : {dossier.sourceMentions.drawCount}
                      </span>
                      <span>
                        {fixture.awayTeamName} : {dossier.sourceMentions.awayCount} source(s)
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      {dossier.sourceMentions.note}
                    </p>
                  </div>
                )}
            </div>
          </div>

          {/* Movement & Refresh Timeline */}
          <div className="rounded-xl bg-[#0F172A] border border-slate-800 p-4 sm:p-5 space-y-3">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <Radar className="w-4 h-4 text-amber-400" />
              Journal des mouvements &amp; actualisations en direct
            </h3>
            <ul className="space-y-2">
              {(dossier?.movements ?? []).length === 0 ? (
                <li className="text-xs text-slate-400">
                  Dossier initialisé en veille continue. Les prochains rafraîchissements apparaîtront ici avec leur horodatage.
                </li>
              ) : (
                dossier!.movements.map((mv, idx) => (
                  <li
                    key={idx}
                    className="rounded-lg bg-[#080D18] border border-slate-800/80 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 text-xs"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <span className="inline-block mr-2 px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-mono uppercase text-amber-300">
                        {mv.category}
                      </span>
                      <span className="text-slate-200">{mv.headline}</span>
                      {mv.sourceUrl && (
                        <a
                          href={mv.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ml-2 inline-flex items-center gap-1 text-sky-400 hover:text-sky-300"
                        >
                          Source <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                    <span className="font-mono text-[10px] text-slate-400 shrink-0 whitespace-nowrap">
                      {new Date(mv.timestamp).toLocaleString('fr-FR', {
                        timeZone: 'Europe/Paris',
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </li>
                ))
              )}
            </ul>
          </div>

          {/* Grounded Citations */}
          {dossier && dossier.sources.length > 0 && (
            <div className="rounded-xl bg-[#0F172A] border border-slate-800 p-4 sm:p-5 space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-300">
                Sources web publiques consultées ({dossier.sources.length})
              </h3>
              <div className="flex flex-wrap gap-2">
                {dossier.sources.map((src, i) => (
                  <a
                    key={i}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#080D18] border border-slate-800 hover:border-sky-500/50 text-[11px] text-sky-300 max-w-full truncate"
                  >
                    <ExternalLink className="w-3 h-3 shrink-0" />
                    <span className="truncate">{src.title || src.url}</span>
                  </a>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-lg border border-slate-800 bg-[#080D18]/80 px-4 py-3 text-xs text-slate-400 flex items-center gap-2">
            <Lock className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              Conformément à notre discipline d&apos;analyse experte, aucun pronostic final, probabilité 1X2 ni option combiné n&apos;est divulgué avant le jour J. Revenez le{' '}
              <strong className="text-slate-200">
                {formatFrenchReleaseDate(fixture.dateKey)}
              </strong>{' '}
              pour découvrir le verdict officiel.
            </span>
          </div>
        </section>
      ) : !prediction ? (
        <section className="rounded-xl border border-slate-800 bg-[#0F172A] p-8 text-center space-y-3">
          <ShieldAlert className="w-8 h-8 text-sky-400 mx-auto" />
          <h2 className="font-display text-lg font-semibold text-white">
            Analyse experte en attente de calcul
          </h2>
          <p className="text-sm text-slate-400 max-w-lg mx-auto">
            Cette rencontre sera analysée automatiquement dès que l&apos;historique récent des deux équipes sera disponible depuis le flux officiel.
          </p>
        </section>
      ) : prediction.status === 'insufficient_data' ? (
        <section className="rounded-xl border border-amber-500/40 bg-[#0F172A] p-6 sm:p-8 text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-amber-400 mx-auto" />
          <h2 className="font-display text-lg font-bold text-amber-300">
            {INSUFFICIENT_DATA_MESSAGE}
          </h2>
          <p className="text-sm text-slate-300 max-w-xl mx-auto">
            {matchStats?.reliabilityReason ??
              'Le moteur mathématique exige au moins 3 matchs récents complets pour chaque équipe afin de ne pas attribuer de probabilités arbitraires.'}
          </p>
        </section>
      ) : (
        <>
          {/* HERO VERDICT EXPERT (LOW-RISK COMBINABLE PICK) */}
          {verdict && (
            <section className="rounded-xl border border-emerald-500/45 bg-gradient-to-br from-[#0C1D28] via-[#0B1524] to-[#08101C] p-5 sm:p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-800/80 pb-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-lg bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5 text-emerald-400" />
                  </div>
                  <div>
                    <p className="text-[11px] font-mono uppercase tracking-wider text-emerald-400">
                      Verdict Final Expert · Option Combiné Faible Risque
                    </p>
                    <h2 className="font-display text-xl sm:text-2xl font-bold text-white mt-0.5">
                      {verdict.selection}
                    </h2>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <span
                    className={`px-3 py-1 rounded-lg border text-xs font-mono font-bold whitespace-nowrap ${riskTone(verdict.riskLevel)}`}
                  >
                    Risque : {verdict.riskLevel}
                  </span>
                  {verdict.combinable && (
                    <span className="px-3 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/50 text-xs font-mono font-bold text-emerald-300 whitespace-nowrap">
                      Éligible Combiné
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg bg-[#080D18] border border-slate-800 p-3">
                  <p className="text-[11px] text-slate-400">Marché retenu</p>
                  <p className="text-xs sm:text-sm font-semibold text-white mt-0.5">
                    {verdict.market}
                  </p>
                </div>
                <div className="rounded-lg bg-[#080D18] border border-slate-800 p-3">
                  <p className="text-[11px] text-slate-400">Probabilité modèle</p>
                  <p className="font-mono text-lg font-bold text-emerald-400 tabular-nums mt-0.5">
                    {verdict.probability}%
                  </p>
                </div>
                <div className="rounded-lg bg-[#080D18] border border-slate-800 p-3">
                  <p className="text-[11px] text-slate-400">Indice confiance</p>
                  <p className="font-mono text-lg font-bold text-sky-400 tabular-nums mt-0.5">
                    {verdict.confidenceScore}/100
                  </p>
                </div>
                <div className="rounded-lg bg-[#080D18] border border-slate-800 p-3">
                  <p className="text-[11px] text-slate-400 flex items-center gap-1">
                    <Flame className="w-3 h-3 text-amber-400" />
                    Enjeu &amp; Intensité
                  </p>
                  <p className="font-mono text-sm sm:text-base font-bold text-amber-300 tabular-nums mt-0.5">
                    {verdict.stakeIntensity}% · {verdict.stakeLabel}
                  </p>
                </div>
              </div>

              <div className="space-y-2 text-xs sm:text-sm text-slate-200 leading-relaxed">
                <p>{verdict.justification}</p>
                {verdict.avoidTip && (
                  <p className="text-amber-300/95 font-medium">
                    Conseil gestion du risque : {verdict.avoidTip}
                  </p>
                )}
                {prediction.calibrationApplied && (
                  <p className="text-xs font-mono text-sky-300/90">
                    Auto-calibration 24/7 active (facteurs xG : dom.{' '}
                    {prediction.calibrationApplied.homeGoalFactor} · ext.{' '}
                    {prediction.calibrationApplied.awayGoalFactor})
                    {prediction.calibrationApplied.note
                      ? ` — ${prediction.calibrationApplied.note}`
                      : ''}
                  </p>
                )}
              </div>
            </section>
          )}

          {/* LIVE EXPERT ANALYST & WEB RESEARCH (GEMINI + GOOGLE SEARCH) */}
          <section className="rounded-xl border border-slate-800 bg-[#0F172A] p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-800/80 pb-4">
              <div className="flex items-start gap-2.5">
                <BrainCircuit className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <h2 className="font-display text-lg font-bold text-white">
                    Analyse Expert en Direct (Bookmaker, Actus &amp; Polémiques)
                  </h2>
                  <p className="text-xs text-slate-400">
                    Recherche web temps réel + consensus bookmakers + joueurs clés + mémoire des erreurs passées.
                  </p>
                </div>
              </div>
              {!aiAnalysis && prediction?.status === 'published' && (
                <button
                  type="button"
                  onClick={() => void handleGenerateAiReport()}
                  disabled={aiBusy}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-lg bg-emerald-500 text-slate-950 text-xs font-semibold hover:bg-emerald-400 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-4 h-4" />
                  {aiBusy
                    ? 'Recherche & analyse Expert...'
                    : "Lancer l'Analyse Expert en direct"}
                </button>
              )}
            </div>

            {!aiAnalysis ? (
              <div className="space-y-2.5">
                <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                  Cliquez sur le bouton ci-dessus pour déclencher une recherche web en temps réel (actualités clubs, conférences de presse, absences clés, polémiques, consensus des sites d&apos;analyse) croisée avec nos calculs mathématiques et notre mémoire d&apos;auto-apprentissage.
                </p>
                {aiError && <p className="text-xs text-rose-400">{aiError}</p>}
              </div>
            ) : (
              <div className="space-y-5 text-sm text-slate-200 leading-relaxed">
                {/* Key Bookmaker / News / Players / Controversy Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {aiAnalysis.bookmakerConsensus && (
                    <div className="rounded-lg bg-[#080D18] border border-sky-500/30 p-4 space-y-1.5">
                      <h3 className="text-xs font-semibold text-sky-400 flex items-center gap-1.5">
                        <Scale className="w-4 h-4" />
                        Consensus bookmakers &amp; sites d&apos;analyse
                      </h3>
                      <p className="text-xs text-slate-200 leading-relaxed">
                        {aiAnalysis.bookmakerConsensus}
                      </p>
                    </div>
                  )}

                  {aiAnalysis.clubNewsAndControversies && (
                    <div className="rounded-lg bg-[#080D18] border border-amber-500/30 p-4 space-y-1.5">
                      <h3 className="text-xs font-semibold text-amber-400 flex items-center gap-1.5">
                        <Newspaper className="w-4 h-4" />
                        Dernières annonces, coulisses &amp; polémiques
                      </h3>
                      <p className="text-xs text-slate-200 leading-relaxed">
                        {aiAnalysis.clubNewsAndControversies}
                      </p>
                    </div>
                  )}

                  {aiAnalysis.keyPlayersStatus && (
                    <div className="rounded-lg bg-[#080D18] border border-slate-800 p-4 space-y-1.5">
                      <h3 className="text-xs font-semibold text-emerald-400 flex items-center gap-1.5">
                        <Users className="w-4 h-4" />
                        Joueurs clés, blessures &amp; absences
                      </h3>
                      <p className="text-xs text-slate-200 leading-relaxed">
                        {aiAnalysis.keyPlayersStatus}
                      </p>
                    </div>
                  )}

                  {aiAnalysis.selfCritiqueNote && (
                    <div className="rounded-lg bg-[#080D18] border border-slate-800 p-4 space-y-1.5">
                      <h3 className="text-xs font-semibold text-sky-300 flex items-center gap-1.5">
                        <BrainCircuit className="w-4 h-4" />
                        Auto-critique &amp; leçons du passé
                      </h3>
                      <p className="text-xs text-slate-200 leading-relaxed">
                        {aiAnalysis.selfCritiqueNote}
                      </p>
                    </div>
                  )}
                </div>

                {aiAnalysis.combinableVerdict && (
                  <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/40 p-4 space-y-1">
                    <h3 className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4" />
                      Verdict détaillé pour Combiné Faible Risque
                    </h3>
                    <p className="text-sm text-white leading-relaxed">
                      {aiAnalysis.combinableVerdict}
                    </p>
                  </div>
                )}

                <div className="space-y-4">
                  <div>
                    <h3 className="text-xs font-semibold text-sky-400 mb-1">
                      Présentation &amp; enjeu de la journée
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-200">
                      {aiAnalysis.matchPresentation}
                    </p>
                  </div>
                  {aiAnalysis.formAnalysis && (
                    <div>
                      <h3 className="text-xs font-semibold text-sky-400 mb-1">
                        Analyse de la forme récente
                      </h3>
                      <p className="text-xs sm:text-sm text-slate-200">
                        {aiAnalysis.formAnalysis}
                      </p>
                    </div>
                  )}
                  {aiAnalysis.tacticalComparison && (
                    <div>
                      <h3 className="text-xs font-semibold text-sky-400 mb-1">
                        Comparaison tactique, offensive &amp; défensive
                      </h3>
                      <p className="text-xs sm:text-sm text-slate-200">
                        {aiAnalysis.tacticalComparison}
                      </p>
                    </div>
                  )}
                  {aiAnalysis.h2hAnalysis && (
                    <div>
                      <h3 className="text-xs font-semibold text-sky-400 mb-1">
                        Analyse des confrontations directes
                      </h3>
                      <p className="text-xs sm:text-sm text-slate-200">
                        {aiAnalysis.h2hAnalysis}
                      </p>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-lg bg-[#080D18] border border-slate-800 p-4">
                    <h4 className="text-xs font-semibold text-emerald-400 mb-2">
                      Atouts — {fixture.homeTeamName}
                    </h4>
                    <ul className="space-y-1.5 text-xs text-slate-300">
                      {(aiAnalysis.favorableFactorsHome ?? []).map((item, i) => (
                        <li key={i}>· {item}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="rounded-lg bg-[#080D18] border border-slate-800 p-4">
                    <h4 className="text-xs font-semibold text-sky-400 mb-2">
                      Atouts — {fixture.awayTeamName}
                    </h4>
                    <ul className="space-y-1.5 text-xs text-slate-300">
                      {(aiAnalysis.favorableFactorsAway ?? []).map((item, i) => (
                        <li key={i}>· {item}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-lg bg-[#080D18] border border-slate-800 p-4">
                    <h4 className="text-xs font-semibold text-amber-400 mb-2">
                      Risques &amp; facteurs d&apos;incertitude
                    </h4>
                    <ul className="space-y-1.5 text-xs text-slate-300">
                      {(aiAnalysis.uncertaintyFactors ?? []).map((item, i) => (
                        <li key={i}>· {item}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="rounded-lg bg-[#080D18] border border-slate-800 p-4">
                    <h4 className="text-xs font-semibold text-slate-200 mb-2">
                      Scénarios probables
                    </h4>
                    <ul className="space-y-1.5 text-xs text-slate-300">
                      {(aiAnalysis.possibleScenarios ?? []).map((item, i) => (
                        <li key={i}>· {item}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="rounded-lg bg-[#080D18] border border-emerald-500/30 p-4">
                  <h4 className="text-xs font-semibold text-emerald-400 mb-1 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    Conclusion Expert
                  </h4>
                  <p className="text-sm text-slate-100">{aiAnalysis.conclusion}</p>
                </div>

                {/* Verified Web Grounding Sources */}
                {aiAnalysis.sources && aiAnalysis.sources.length > 0 && (
                  <div className="pt-3 border-t border-slate-800/80 space-y-2">
                    <h4 className="text-xs font-semibold text-slate-300">
                      Sources vérifiées en ligne
                    </h4>
                    <div className="flex flex-wrap gap-2">
                      {aiAnalysis.sources.map((src, idx) => (
                        <a
                          key={idx}
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#080D18] border border-slate-800 hover:border-sky-500/60 text-[11px] text-sky-300 transition-colors max-w-full"
                        >
                          <span className="truncate max-w-[220px]">
                            {src.title || src.url.replace(/^https?:\/\//, '').split('/')[0]}
                          </span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Mathematical Poisson Model Output */}
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 className="font-display text-lg sm:text-xl font-bold text-white">
                  Calculs Statistiques Avancés (Poisson Expert)
                </h2>
                <p className="text-xs text-slate-400">
                  Probabilités normalisées à 100 % · Version {prediction.modelVersion}
                </p>
              </div>
              <div className="inline-flex items-center gap-1.5 text-xs font-mono text-emerald-400">
                <Lock className="w-3.5 h-3.5" />
                Publié le{' '}
                {new Date(prediction.publishedAt).toLocaleString('fr-FR', {
                  timeZone: 'Europe/Paris',
                  day: '2-digit',
                  month: '2-digit',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              {/* 1X2, DC & DNB */}
              <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-white">
                    xG, 1X2 &amp; Draw No Bet
                  </h3>
                  <span className="font-mono text-xs text-sky-400 tabular-nums shrink-0">
                    λ {prediction.expectedGoalsHome.toFixed(2)} -{' '}
                    {prediction.expectedGoalsAway.toFixed(2)}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div
                    className={`rounded-lg border p-3 ${
                      prediction.predicted1X2 === '1'
                        ? 'border-emerald-500 bg-emerald-500/10'
                        : 'border-slate-800 bg-[#080D18]'
                    }`}
                  >
                    <p className="text-[11px] text-slate-400">1 (Dom.)</p>
                    <p className="font-mono text-lg sm:text-xl font-bold text-white tabular-nums mt-1">
                      {prediction.probHome}%
                    </p>
                  </div>
                  <div
                    className={`rounded-lg border p-3 ${
                      prediction.predicted1X2 === 'X'
                        ? 'border-emerald-500 bg-emerald-500/10'
                        : 'border-slate-800 bg-[#080D18]'
                    }`}
                  >
                    <p className="text-[11px] text-slate-400">X (Nul)</p>
                    <p className="font-mono text-lg sm:text-xl font-bold text-white tabular-nums mt-1">
                      {prediction.probDraw}%
                    </p>
                  </div>
                  <div
                    className={`rounded-lg border p-3 ${
                      prediction.predicted1X2 === '2'
                        ? 'border-emerald-500 bg-emerald-500/10'
                        : 'border-slate-800 bg-[#080D18]'
                    }`}
                  >
                    <p className="text-[11px] text-slate-400">2 (Ext.)</p>
                    <p className="font-mono text-lg sm:text-xl font-bold text-white tabular-nums mt-1">
                      {prediction.probAway}%
                    </p>
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-slate-800/80 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">Double chance</span>
                    <span className="font-mono text-slate-200 tabular-nums text-right">
                      1X: {prediction.doubleChance?.['1X']}% · X2:{' '}
                      {prediction.doubleChance?.X2}% · 12:{' '}
                      {prediction.doubleChance?.['12']}%
                    </span>
                  </div>
                  {prediction.drawNoBet && (
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400">Remboursé si Nul</span>
                      <span className="font-mono text-emerald-300 tabular-nums text-right">
                        1: {prediction.drawNoBet.home}% · 2: {prediction.drawNoBet.away}%
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">Mi-temps (HT)</span>
                    <span className="font-mono text-slate-200 tabular-nums text-right">
                      {prediction.halftime1X2?.probHome}% /{' '}
                      {prediction.halftime1X2?.probDraw}% /{' '}
                      {prediction.halftime1X2?.probAway}%
                    </span>
                  </div>
                </div>
              </div>

              {/* Goals, Team Totals & Scores */}
              <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5 space-y-4">
                <h3 className="text-sm font-semibold text-white">
                  Buts, Équipes &amp; Scores Indicatifs
                </h3>

                <div className="space-y-2 text-xs">
                  {[
                    {
                      label: 'Plus / Moins 1,5 buts',
                      over: prediction.overUnder?.over15 ?? 0,
                      under: prediction.overUnder?.under15 ?? 0,
                    },
                    {
                      label: 'Plus / Moins 2,5 buts',
                      over: prediction.overUnder?.over25 ?? 0,
                      under: prediction.overUnder?.under25 ?? 0,
                    },
                    {
                      label: 'Plus / Moins 3,5 buts',
                      over: prediction.overUnder?.over35 ?? 0,
                      under: prediction.overUnder?.under35 ?? 0,
                    },
                  ].map((row) => (
                    <div
                      key={row.label}
                      className="flex items-center justify-between py-1.5 border-b border-slate-800/60"
                    >
                      <span className="text-slate-300">{row.label}</span>
                      <span className="font-mono tabular-nums text-white">
                        + {row.over}% / - {row.under}%
                      </span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between py-1.5 border-b border-slate-800/60">
                    <span className="text-slate-300">Les 2 marquent (BTTS)</span>
                    <span className="font-mono tabular-nums text-emerald-400 font-semibold">
                      OUI {prediction.btts?.yes}% · NON {prediction.btts?.no}%
                    </span>
                  </div>
                  {prediction.teamTotals && (
                    <>
                      <div className="flex items-center justify-between py-1.5 border-b border-slate-800/60">
                        <span className="text-slate-300 truncate pr-2">
                          {fixture.homeTeamName} +0,5 / +1,5
                        </span>
                        <span className="font-mono tabular-nums text-sky-300 shrink-0">
                          {prediction.teamTotals.homeOver05}% /{' '}
                          {prediction.teamTotals.homeOver15}%
                        </span>
                      </div>
                      <div className="flex items-center justify-between py-1.5 border-b border-slate-800/60">
                        <span className="text-slate-300 truncate pr-2">
                          {fixture.awayTeamName} +0,5 / +1,5
                        </span>
                        <span className="font-mono tabular-nums text-sky-300 shrink-0">
                          {prediction.teamTotals.awayOver05}% /{' '}
                          {prediction.teamTotals.awayOver15}%
                        </span>
                      </div>
                    </>
                  )}
                </div>

                <div>
                  <p className="text-xs text-slate-400 mb-2">
                    Scores les plus probables (Poisson)
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {(prediction.topScores ?? []).map((sc) => (
                      <div
                        key={sc.score}
                        className="px-2.5 py-1.5 rounded-md bg-[#080D18] border border-slate-800 font-mono text-xs tabular-nums"
                      >
                        <span className="text-white font-semibold">{sc.score}</span>{' '}
                        <span className="text-sky-400">{sc.probability}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Probability Chart */}
              <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5 flex flex-col">
                <h3 className="text-sm font-semibold text-white mb-3">
                  Distribution 1X2 (%)
                </h3>
                <div className="flex-1 min-h-[210px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={probChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                      <XAxis
                        dataKey="issue"
                        interval={0}
                        tick={{ fill: '#94A3B8', fontSize: 11 }}
                      />
                      <YAxis
                        domain={[0, 100]}
                        tick={{ fill: '#94A3B8', fontSize: 11 }}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0A101F',
                          borderColor: '#334155',
                          color: '#F8FAFC',
                        }}
                      />
                      <Bar
                        dataKey="proba"
                        name="Probabilité (%)"
                        fill="#10B981"
                        radius={[4, 4, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </section>

          {/* Offensive/Defensive Comparison + Form */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5 space-y-4">
              <h3 className="font-display text-base font-semibold text-white">
                Comparaison Offensive &amp; Défensive
              </h3>
              <div className="h-[250px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={comparisonData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                    <XAxis
                      dataKey="metric"
                      tick={{ fill: '#94A3B8', fontSize: 10 }}
                    />
                    <YAxis tick={{ fill: '#94A3B8', fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0A101F',
                        borderColor: '#334155',
                        color: '#F8FAFC',
                      }}
                    />
                    <Legend />
                    <Bar
                      dataKey={fixture.homeTeamName}
                      fill="#10B981"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey={fixture.awayTeamName}
                      fill="#38BDF8"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5 space-y-5">
              <h3 className="font-display text-base font-semibold text-white">
                Forme récente (5 derniers matchs)
              </h3>
              {[
                { label: fixture.homeTeamName, form: homeForm },
                { label: fixture.awayTeamName, form: awayForm },
              ].map(({ label, form }) => (
                <div
                  key={label}
                  className="space-y-2 pb-4 last:pb-0 border-b last:border-b-0 border-slate-800/70"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-white truncate">
                      {label}
                    </span>
                    <div className="flex items-center gap-1.5 font-mono text-xs shrink-0">
                      {(form?.last5Codes ?? []).map((code, idx) => (
                        <span
                          key={idx}
                          className={`w-6 h-6 rounded flex items-center justify-center font-bold ${
                            code === 'V'
                              ? 'bg-emerald-500/20 text-emerald-400'
                              : code === 'N'
                                ? 'bg-slate-700/60 text-slate-200'
                                : 'bg-rose-500/20 text-rose-400'
                          }`}
                        >
                          {code}
                        </span>
                      ))}
                    </div>
                  </div>
                  <p className="text-xs font-mono text-slate-400 tabular-nums">
                    {form?.wins ?? 0}V · {form?.draws ?? 0}N ·{' '}
                    {form?.losses ?? 0}D | Buts : {form?.goalsFor ?? 0} marqués
                    ({form?.avgGoalsFor ?? 0}/m) / {form?.goalsAgainst ?? 0}{' '}
                    encaissés ({form?.avgGoalsAgainst ?? 0}/m)
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* H2H & Rest Days */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5 space-y-3">
              <h3 className="font-display text-base font-semibold text-white">
                Historique des confrontations (H2H)
              </h3>
              <p className="text-xs text-slate-300">
                {h2h?.trendSummary ?? 'Aucune confrontation directe enregistrée.'}
              </p>
              {h2h?.recencyCaution && (
                <p className="text-xs text-amber-300/90">{h2h.recencyCaution}</p>
              )}
              {(h2h?.recentScores?.length ?? 0) > 0 && (
                <div className="divide-y divide-slate-800/70 pt-2">
                  {h2h!.recentScores!.map((m, idx) => (
                    <div
                      key={idx}
                      className="py-2 flex items-center justify-between gap-2 text-xs font-mono tabular-nums"
                    >
                      <span className="text-slate-400 shrink-0">{m.date}</span>
                      <span className="text-slate-200 text-right truncate">
                        {m.homeTeam} {m.goalsHome} - {m.goalsAway} {m.awayTeam}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5 space-y-3">
              <h3 className="font-display text-base font-semibold text-white">
                Récupération &amp; Facteurs physiques
              </h3>
              <div className="grid grid-cols-2 gap-4 text-xs">
                <div>
                  <p className="text-slate-400">Repos {fixture.homeTeamName}</p>
                  <p className="font-mono text-sm text-white mt-0.5 tabular-nums">
                    {matchStats?.restDaysHome !== null &&
                    matchStats?.restDaysHome !== undefined
                      ? `${matchStats.restDaysHome} jours`
                      : 'Indisponible'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">Repos {fixture.awayTeamName}</p>
                  <p className="font-mono text-sm text-white mt-0.5 tabular-nums">
                    {matchStats?.restDaysAway !== null &&
                    matchStats?.restDaysAway !== undefined
                      ? `${matchStats.restDaysAway} jours`
                      : 'Indisponible'}
                  </p>
                </div>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed pt-2 border-t border-slate-800/70">
                Les absences, blessures, conférences de presse et polémiques de dernière minute sont recherchées en direct lors de l&apos;exécution de l&apos;Analyse Expert ci-dessus.
              </p>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
