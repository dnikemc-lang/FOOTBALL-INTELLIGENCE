import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  Layers,
  Lock,
  Radar,
  Search,
  ShieldCheck,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import { TeamCrest } from '../components/TeamCrest';
import { fetchExpertMemory } from '../services/firestoreData';
import {
  formatFrenchReleaseDate,
  getCountdownToReleaseParis,
  getParisDateKey,
  isFutureDateKey,
  isMatchReleasedForDay,
  shiftDateKey,
} from '../engine/releasePolicy';
import type {
  ExpertMemorySnapshot,
  ExpertRiskLevel,
  Fixture,
  Prediction,
} from '../types/football';

const BIG_MATCH_CLUBS = new Set([
  'Arsenal',
  'Liverpool',
  'Manchester City',
  'Manchester United',
  'Chelsea',
  'Tottenham',
  'Newcastle United',
  'Aston Villa',
  'Paris Saint-Germain',
  'Marseille',
  'Lyon',
  'Monaco',
  'Lille',
  'Lens',
  'Real Madrid',
  'Barcelona',
  'Atletico Madrid',
  'Athletic Club',
  'Inter',
  'AC Milan',
  'Juventus',
  'Napoli',
  'AS Roma',
  'Atalanta',
  'Lazio',
  'Bayern Munich',
  'Borussia Dortmund',
  'Bayer Leverkusen',
  'RB Leipzig',
  'VfB Stuttgart',
  'FC Porto',
  'Benfica',
  'Sporting CP',
  'Braga',
  'PSV Eindhoven',
  'Ajax Amsterdam',
  'Feyenoord Rotterdam',
  'AZ Alkmaar',
  'FC Twente',
  'Galatasaray',
  'Fenerbahce',
  'Besiktas',
  'Trabzonspor',
  'Al Hilal',
  'Al Nassr',
  'Al Ittihad',
  'Al Ahli',
]);

function getTodayParisKey(): string {
  return getParisDateKey();
}

function formatDayPill(
  dateKey: string,
  todayKey: string
): {
  top: string;
  bottom: string;
} {
  const tomorrowKey = shiftDateKey(todayKey, 1);
  const yesterdayKey = shiftDateKey(todayKey, -1);
  const d = new Date(`${dateKey}T12:00:00Z`);
  const dayMonth = d.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  });
  if (dateKey === todayKey) return { top: "Aujourd'hui", bottom: dayMonth };
  if (dateKey === tomorrowKey) return { top: 'Demain', bottom: dayMonth };
  if (dateKey === yesterdayKey) return { top: 'Hier', bottom: dayMonth };

  const weekday = d
    .toLocaleDateString('fr-FR', { weekday: 'short', timeZone: 'UTC' })
    .replace('.', '');
  return {
    top: weekday.charAt(0).toUpperCase() + weekday.slice(1),
    bottom: dayMonth,
  };
}

function formatKickoffTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('fr-FR', {
      timeZone: 'Europe/Paris',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '--:--';
  }
}

function getStatusLabel(fixture: Fixture): {
  label: string;
  tone: string;
  isLive: boolean;
} {
  if (fixture.stateCategory === 'live') {
    return {
      label: fixture.elapsed ? `EN DIRECT ${fixture.elapsed}'` : 'EN DIRECT',
      tone: 'text-emerald-400',
      isLive: true,
    };
  }
  if (fixture.stateCategory === 'finished') {
    return { label: 'Terminé', tone: 'text-slate-400', isLive: false };
  }
  if (fixture.stateCategory === 'postponed') {
    return { label: 'Reporté', tone: 'text-amber-400', isLive: false };
  }
  if (fixture.stateCategory === 'cancelled') {
    return { label: 'Annulé', tone: 'text-rose-400', isLive: false };
  }
  return { label: 'À venir', tone: 'text-sky-400', isLive: false };
}

function isBigMatch(fixture: Fixture, pred?: Prediction): boolean {
  if (fixture.competitionId === 'league-2') return true;
  if (
    BIG_MATCH_CLUBS.has(fixture.homeTeamName) ||
    BIG_MATCH_CLUBS.has(fixture.awayTeamName)
  ) {
    return true;
  }
  if (pred && pred.status === 'published') {
    const topProb = Math.max(pred.probHome, pred.probDraw, pred.probAway);
    return topProb >= 55;
  }
  return false;
}

function riskBadgeClass(level: ExpertRiskLevel): string {
  switch (level) {
    case 'TRÈS FAIBLE':
      return 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300';
    case 'FAIBLE':
      return 'bg-sky-500/15 border-sky-500/40 text-sky-300';
    case 'MODÉRÉ':
      return 'bg-amber-500/15 border-amber-500/40 text-amber-300';
    default:
      return 'bg-rose-500/15 border-rose-500/40 text-rose-300';
  }
}

function getPronosticSummary(fixture: Fixture, pred: Prediction) {
  const dc = pred.doubleChance;
  const bestDcLabel = dc?.recommended ?? '1X';
  const bestDcVal = dc ? dc[bestDcLabel] : 0;

  let pickText = `Nul (${pred.probDraw}%)`;
  if (pred.predicted1X2 === '1') {
    pickText = `${fixture.homeTeamName} (${pred.probHome}%)`;
  } else if (pred.predicted1X2 === '2') {
    pickText = `${fixture.awayTeamName} (${pred.probAway}%)`;
  }

  return { pickText, bestDcLabel, bestDcVal };
}

export function DashboardPage() {
  const {
    competitions,
    fixtures,
    predictions,
    audits,
    performance,
    selectedDate,
    setSelectedDate,
    todayParis,
    dayCounts,
    researchByFixture,
    researchSummary,
    loadingCalendar,
    dataError,
  } = usePlatform();

  const todayKey = todayParis || getTodayParisKey();
  const isSelectedFutureDay = isFutureDateKey(selectedDate, todayKey);
  const tomorrowKey = shiftDateKey(todayKey, 1);
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'live' | 'big' | 'safe' | 'scheduled' | 'finished'
  >('all');
  const [selectedCompetition, setSelectedCompetition] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [memory, setMemory] = useState<ExpertMemorySnapshot | null>(null);
  const activePillRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    activePillRef.current?.scrollIntoView({
      behavior: 'auto',
      inline: 'center',
      block: 'nearest',
    });
  }, [selectedDate]);

  useEffect(() => {
    if (
      isSelectedFutureDay &&
      (statusFilter === 'safe' ||
        statusFilter === 'live' ||
        statusFilter === 'finished')
    ) {
      setStatusFilter('all');
    }
  }, [isSelectedFutureDay, statusFilter]);

  useEffect(() => {
    let active = true;
    fetchExpertMemory()
      .then((data) => {
        if (active && data) setMemory(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const stripDates = useMemo(
    () => [-2, -1, 0, 1, 2, 3, 4].map((d) => shiftDateKey(todayKey, d)),
    [todayKey]
  );

  const predictionByFixture = useMemo(
    () => new Map(predictions.map((p) => [p.fixtureId, p])),
    [predictions]
  );

  const dayFixtures = useMemo(
    () => fixtures.filter((f) => f.dateKey === selectedDate),
    [fixtures, selectedDate]
  );

  const compCountsForDay = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of dayFixtures) {
      counts.set(f.competitionId, (counts.get(f.competitionId) ?? 0) + 1);
    }
    return counts;
  }, [dayFixtures]);

  const combinableSelection = useMemo(() => {
    if (isSelectedFutureDay) return [];
    const ranked = dayFixtures
      .filter(
        (f) =>
          f.stateCategory !== 'cancelled' &&
          f.stateCategory !== 'postponed' &&
          isMatchReleasedForDay(f.dateKey, todayKey, f.stateCategory)
      )
      .map((fixture) => ({ fixture, pred: predictionByFixture.get(fixture.id) }))
      .filter(
        (item): item is { fixture: Fixture; pred: Prediction } =>
          Boolean(item.pred?.status === 'published' && item.pred.expertVerdict?.combinable)
      )
      .sort((a, b) => {
        const va = a.pred.expertVerdict!;
        const vb = b.pred.expertVerdict!;
        if (vb.probability !== va.probability) return vb.probability - va.probability;
        return vb.confidenceScore - va.confidenceScore;
      });
    return ranked.slice(0, 4);
  }, [dayFixtures, predictionByFixture, isSelectedFutureDay, todayKey]);

  const combinedProb = useMemo(() => {
    if (combinableSelection.length === 0) return null;
    const prod = combinableSelection.reduce(
      (acc, item) => acc * ((item.pred.expertVerdict?.probability ?? 0) / 100),
      1
    );
    return Math.round(prod * 1000) / 10;
  }, [combinableSelection]);

  const visibleFixtures = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dayFixtures.filter((f) => {
      const pred = predictionByFixture.get(f.id);
      if (
        selectedCompetition !== 'all' &&
        f.competitionId !== selectedCompetition
      ) {
        return false;
      }
      if (statusFilter === 'live' && f.stateCategory !== 'live') return false;
      if (statusFilter === 'scheduled' && f.stateCategory !== 'scheduled')
        return false;
      if (statusFilter === 'finished' && f.stateCategory !== 'finished')
        return false;
      if (statusFilter === 'big' && !isBigMatch(f, pred)) return false;
      if (statusFilter === 'safe' && !pred?.expertVerdict?.combinable)
        return false;
      if (q) {
        const hay = `${f.homeTeamName} ${f.awayTeamName} ${f.competitionName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    dayFixtures,
    selectedCompetition,
    statusFilter,
    searchQuery,
    predictionByFixture,
  ]);

  const groupedByCompetition = useMemo(() => {
    const groups = new Map<
      string,
      {
        competitionId: string;
        competitionName: string;
        competitionLogo: string;
        country: string;
        items: Fixture[];
      }
    >();
    const compLookup = new Map(competitions.map((c) => [c.id, c]));
    for (const f of visibleFixtures) {
      const meta = compLookup.get(f.competitionId);
      const existing = groups.get(f.competitionId) ?? {
        competitionId: f.competitionId,
        competitionName: f.competitionName,
        competitionLogo: f.competitionLogo || meta?.logo || '',
        country: meta?.country ?? '',
        items: [],
      };
      existing.items.push(f);
      groups.set(f.competitionId, existing);
    }
    return Array.from(groups.values());
  }, [visibleFixtures, competitions]);

  const liveCount = useMemo(
    () => dayFixtures.filter((f) => f.stateCategory === 'live').length,
    [dayFixtures]
  );

  const publishedDayCount = useMemo(
    () =>
      dayFixtures.filter(
        (f) => predictionByFixture.get(f.id)?.status === 'published'
      ).length,
    [dayFixtures, predictionByFixture]
  );

  const bigMatchCount = useMemo(
    () =>
      dayFixtures.filter((f) => isBigMatch(f, predictionByFixture.get(f.id)))
        .length,
    [dayFixtures, predictionByFixture]
  );

  const safeMatchCount = useMemo(
    () =>
      dayFixtures.filter(
        (f) => predictionByFixture.get(f.id)?.expertVerdict?.combinable
      ).length,
    [dayFixtures, predictionByFixture]
  );

  const displaySuccessRate =
    memory && memory.totalVerified > 0
      ? memory.hitRateVerdict
      : performance.successRate;

  const displayBrier =
    memory && memory.totalVerified > 0
      ? memory.avgBrierScore
      : performance.avgBrierScore;

  const latestVerified = useMemo(() => {
    if (memory && memory.recentVerified.length > 0) {
      return memory.recentVerified.slice(0, 4).map((r) => ({
        id: r.fixtureId,
        homeTeamName: r.homeTeamName,
        awayTeamName: r.awayTeamName,
        score: r.actualScore ?? '—',
        status: r.outcomeVerdict ?? 'EN ATTENTE',
        verdictLabel: r.verdictShortLabel,
      }));
    }
    return audits
      .filter((a) => a.overallStatus === 'VALIDÉE' || a.overallStatus === 'ÉCHOUÉE')
      .slice(0, 4)
      .map((a) => ({
        id: a.id,
        homeTeamName: a.homeTeamName ?? '',
        awayTeamName: a.awayTeamName ?? '',
        score: a.officialScore ?? '—',
        status: a.overallStatus,
        verdictLabel: a.predicted1X2 ?? '',
      }));
  }, [memory, audits]);

  return (
    <div className="space-y-5 sm:space-y-6 min-w-0">
      {/* Matchday Header & Fully Responsive 7-Day Calendar Strip */}
      <section
        aria-label="Calendrier quotidien des matchs et pronostics Expert"
        className="rounded-xl border border-slate-800/90 bg-[#0B1221] p-3.5 sm:p-5 space-y-4 overflow-hidden"
      >
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-2xl font-bold text-white flex flex-wrap items-center gap-2">
              <span>
                {isSelectedFutureDay
                  ? 'Matchs à venir — Recherches IA en cours'
                  : 'Matchs & Pronostics Expert du Jour'}
              </span>
              {!isSelectedFutureDay && liveCount > 0 && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/40 text-xs font-mono text-emerald-400 whitespace-nowrap">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  {liveCount} en direct
                </span>
              )}
              {isSelectedFutureDay && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/40 text-xs font-mono text-amber-300 whitespace-nowrap">
                  <Lock className="w-3 h-3" />
                  Verrou Jour J
                </span>
              )}
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-1">
              {isSelectedFutureDay
                ? "Aucune prédiction n'est publiée avant le jour J. L'IA surveille les actualités, blessures, polémiques et tendances publiques 24/7."
                : 'Seuls les matchs du jour J et passés affichent leurs verdicts finaux. Les matchs à venir restent en recherche active jusqu’au jour J.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className="px-2.5 py-1.5 rounded-lg bg-[#080D18] border border-slate-800 text-xs font-mono text-slate-300 tabular-nums whitespace-nowrap">
              {dayFixtures.length} match{dayFixtures.length > 1 ? 's' : ''}
            </span>
            {isSelectedFutureDay ? (
              <span className="px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/35 text-xs font-mono text-amber-300 tabular-nums inline-flex items-center gap-1.5 whitespace-nowrap">
                <Radar className="w-3.5 h-3.5 shrink-0" />
                En recherche IA
              </span>
            ) : (
              <span className="px-2.5 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs font-mono text-emerald-300 tabular-nums inline-flex items-center gap-1.5 whitespace-nowrap">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                {publishedDayCount} analyse{publishedDayCount > 1 ? 's' : ''}
              </span>
            )}
            <input
              type="date"
              aria-label="Choisir une date dans le calendrier"
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) setSelectedDate(e.target.value);
              }}
              className="px-2.5 py-1.5 text-xs font-mono rounded-lg bg-[#080D18] border border-slate-800 text-slate-200 focus:outline-none focus:border-emerald-500 cursor-pointer"
            />
          </div>
        </div>

        {/* Zero-Overflow 7-Day Date Strip (scroll on mobile/tablet, 7-col grid on desktop) */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <button
            type="button"
            aria-label="Jour précédent"
            onClick={() => setSelectedDate(shiftDateKey(selectedDate, -1))}
            className="w-9 sm:w-10 min-h-[68px] flex items-center justify-center rounded-lg border border-slate-800 bg-[#080D18] text-slate-300 hover:text-white hover:border-slate-600 transition-colors cursor-pointer shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="flex-1 min-w-0 flex lg:grid lg:grid-cols-7 gap-2 overflow-x-auto snap-x snap-mandatory pb-1 lg:pb-0">
            {stripDates.map((dk) => {
              const label = formatDayPill(dk, todayKey);
              const count = dayCounts[dk];
              const isSelected = dk === selectedDate;
              const isFuturePill = isFutureDateKey(dk, todayKey);
              return (
                <button
                  key={dk}
                  ref={isSelected ? activePillRef : undefined}
                  type="button"
                  onClick={() => setSelectedDate(dk)}
                  className={`min-w-[104px] lg:min-w-0 shrink-0 snap-start px-2 py-2 min-h-[68px] rounded-lg border text-center transition-colors cursor-pointer flex flex-col items-center justify-center gap-0.5 overflow-hidden ${
                    isSelected
                      ? isFuturePill
                        ? 'bg-amber-500 border-amber-400 text-slate-950 font-semibold'
                        : 'bg-emerald-500 border-emerald-400 text-slate-950 font-semibold'
                      : 'bg-[#080D18] border-slate-800/90 text-slate-300 hover:border-slate-600 hover:text-white'
                  }`}
                >
                  <span className="text-[11px] leading-tight truncate max-w-full font-semibold inline-flex items-center gap-1">
                    {isFuturePill && (
                      <Lock className={`w-2.5 h-2.5 shrink-0 ${isSelected ? 'text-slate-950' : 'text-amber-400'}`} />
                    )}
                    {label.top}
                  </span>
                  <span
                    className={`text-[11px] font-mono tabular-nums leading-tight truncate max-w-full ${
                      isSelected ? 'text-slate-900 font-bold' : 'text-slate-400'
                    }`}
                  >
                    {label.bottom}
                  </span>
                  {typeof count === 'number' && (
                    <span
                      className={`mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums leading-none ${
                        isSelected
                          ? 'bg-slate-950/20 text-slate-950 font-bold'
                          : isFuturePill
                            ? count > 0
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-slate-800/80 text-slate-500'
                            : count > 0
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-slate-800/80 text-slate-500'
                      }`}
                    >
                      {isFuturePill && count > 0
                        ? `${count} en veille`
                        : `${count} match${count > 1 ? 's' : ''}`}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            aria-label="Jour suivant"
            onClick={() => setSelectedDate(shiftDateKey(selectedDate, 1))}
            className="w-9 sm:w-10 min-h-[68px] flex items-center justify-center rounded-lg border border-slate-800 bg-[#080D18] text-slate-300 hover:text-white hover:border-slate-600 transition-colors cursor-pointer shrink-0"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Status Quick-Tabs + Search */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pt-2 border-t border-slate-800/70">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              isSelectedFutureDay
                ? ([
                    ['all', `Tous (${dayFixtures.length})`],
                    ['big', `Grands Matchs (${bigMatchCount})`],
                    ['scheduled', 'À venir'],
                  ] as const)
                : ([
                    ['all', `Tous (${dayFixtures.length})`],
                    ['safe', `Combiné Sûr (${safeMatchCount})`],
                    ['big', `Grands Matchs (${bigMatchCount})`],
                    ['live', `En direct (${liveCount})`],
                    ['scheduled', 'À venir'],
                    ['finished', 'Terminés'],
                  ] as const)
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  statusFilter === key
                    ? 'bg-sky-500/20 border border-sky-500/50 text-sky-300 font-semibold'
                    : 'bg-[#080D18] border border-slate-800 text-slate-300 hover:text-white'
                }`}
              >
                {key === 'big' && <Flame className="w-3.5 h-3.5 text-amber-400" />}
                {key === 'safe' && <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />}
                {label}
              </button>
            ))}
          </div>

          <div className="relative w-full lg:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher un club ou match..."
              aria-label="Rechercher un club ou match"
              className="w-full pl-8 pr-3 py-2 text-xs rounded-lg bg-[#080D18] border border-slate-800 text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        {/* League Quick-Filter Strip (horizontal scroll on mobile) */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 lg:flex-wrap lg:overflow-visible">
          <button
            type="button"
            onClick={() => setSelectedCompetition('all')}
            className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              selectedCompetition === 'all'
                ? 'bg-emerald-500/15 border-emerald-500 text-emerald-300'
                : 'bg-[#080D18] border-slate-800 text-slate-300 hover:border-slate-600'
            }`}
          >
            Toutes les ligues
          </button>
          {competitions.map((comp) => {
            const cCount = compCountsForDay.get(comp.id) ?? 0;
            const active = selectedCompetition === comp.id;
            return (
              <button
                key={comp.id}
                type="button"
                onClick={() => setSelectedCompetition(comp.id)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                  active
                    ? 'bg-emerald-500/15 border-emerald-500 text-emerald-300'
                    : cCount > 0
                      ? 'bg-[#080D18] border-slate-800 text-slate-200 hover:border-slate-600'
                      : 'bg-[#080D18]/60 border-slate-800/60 text-slate-500 hover:text-slate-300'
                }`}
              >
                <TeamCrest src={comp.logo} name={comp.name} size="sm" />
                <span className="whitespace-nowrap">{comp.name}</span>
                {cCount > 0 && (
                  <span className="font-mono text-[11px] text-emerald-400 tabular-nums">
                    {cCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* FUTURE DAY EMBARGO BANNER: 24/7 Live Pre-Match Research In Progress */}
      {isSelectedFutureDay && (
        <section
          aria-label="Veille IA 24/7 en cours avant le jour J"
          className="rounded-xl border border-amber-500/40 bg-gradient-to-br from-[#1A160B] via-[#111521] to-[#080D18] p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shrink-0">
                <Radar className="w-5 h-5 text-amber-400 animate-pulse" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-base sm:text-lg font-bold text-white">
                  Analyse en cours — Verrou Jour J actif
                </h2>
                <p className="text-xs sm:text-sm text-slate-300 mt-0.5 leading-relaxed">
                  L&apos;IA prépare actuellement les matchs du{' '}
                  <strong className="text-amber-300">
                    {formatFrenchReleaseDate(selectedDate)}
                  </strong>{' '}
                  en fouillant les actualités clubs, blessures, polémiques et tendances publiques 24/7. Aucun verdict ni probabilité n&apos;est révélé avant 00h00 (Paris) le jour J.
                </p>
              </div>
            </div>

            <div className="px-3.5 py-2 rounded-lg bg-[#080D18] border border-amber-500/40 shrink-0 self-start md:self-center">
              <p className="text-[10px] text-slate-400 leading-tight inline-flex items-center gap-1">
                <Clock className="w-3 h-3 text-amber-400" />
                Publication Jour J
              </p>
              <p className="font-mono text-sm font-bold text-amber-300 tabular-nums mt-0.5">
                {getCountdownToReleaseParis(selectedDate).label}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
            <div className="rounded-lg bg-[#080D18]/90 border border-slate-800 p-3">
              <p className="text-[11px] text-slate-400">Matchs en veille</p>
              <p className="font-mono text-lg font-bold text-white tabular-nums mt-0.5">
                {dayFixtures.length}
              </p>
            </div>
            <div className="rounded-lg bg-[#080D18]/90 border border-slate-800 p-3">
              <p className="text-[11px] text-slate-400">Scans effectués</p>
              <p className="font-mono text-lg font-bold text-amber-300 tabular-nums mt-0.5">
                {researchSummary?.totalScansCompleted ?? 0}
              </p>
            </div>
            <div className="rounded-lg bg-[#080D18]/90 border border-slate-800 p-3">
              <p className="text-[11px] text-slate-400">Sources indexées</p>
              <p className="font-mono text-lg font-bold text-sky-400 tabular-nums mt-0.5">
                {researchSummary?.totalSourcesIndexed ?? 0}
              </p>
            </div>
            <div className="rounded-lg bg-[#080D18]/90 border border-slate-800 p-3">
              <p className="text-[11px] text-slate-400">Mouvements suivis</p>
              <p className="font-mono text-lg font-bold text-emerald-400 tabular-nums mt-0.5">
                {researchSummary?.totalMovementsLogged ?? 0}
              </p>
            </div>
          </div>

          {researchSummary && researchSummary.recentMovements.length > 0 && (
            <div className="pt-2 border-t border-slate-800/80 space-y-2">
              <p className="text-[11px] font-mono uppercase tracking-wider text-amber-300">
                Derniers mouvements détectés par la veille 24/7
              </p>
              <ul className="space-y-1.5">
                {researchSummary.recentMovements.slice(0, 3).map((mv, i) => (
                  <li
                    key={`${mv.fixtureId}-${i}`}
                    className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-xs text-slate-200 bg-[#080D18]/70 border border-slate-800/70 rounded-lg px-3 py-2"
                  >
                    <span className="truncate">
                      <strong className="text-sky-300">{mv.matchLabel}</strong> : {mv.headline}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 shrink-0 whitespace-nowrap">
                      {new Date(mv.timestamp).toLocaleTimeString('fr-FR', {
                        timeZone: 'Europe/Paris',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <p className="text-[11px] text-slate-400">
              Discipline Expert : aucune prédiction figée avant le jour J afin d&apos;intégrer les annonces de dernière minute.
            </p>
            <button
              type="button"
              onClick={() => setSelectedDate(todayKey)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 text-xs font-semibold hover:bg-emerald-400 cursor-pointer whitespace-nowrap"
            >
              Voir les pronostics du Jour J
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>
      )}

      {/* Subtle upcoming research strip when viewing Today */}
      {!isSelectedFutureDay && (dayCounts[tomorrowKey] ?? 0) > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-[#10131C] px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="flex items-center gap-2.5 text-xs text-slate-200 min-w-0">
            <Radar className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="truncate">
              <strong className="text-amber-300">Veille IA 24/7 :</strong>{' '}
              {dayCounts[tomorrowKey]} match{dayCounts[tomorrowKey] > 1 ? 's' : ''} de demain en préparation active (verdicts verrouillés jusqu&apos;à 00h00).
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSelectedDate(tomorrowKey)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300 hover:text-amber-200 cursor-pointer shrink-0 whitespace-nowrap"
          >
            Suivre la veille de demain
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Low-Risk Daily Combiné Expert Panel (TODAY / RELEASED ONLY) */}
      {!isSelectedFutureDay && combinableSelection.length >= 2 && (
        <section
          aria-label="Sélection Combiné Expert faible risque du jour"
          className="rounded-xl border border-emerald-500/35 bg-gradient-to-br from-[#0B1726] to-[#08121E] p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <Layers className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <h2 className="font-display text-base sm:text-lg font-bold text-white">
                  Sélection Combiné Expert (Faible Risque)
                </h2>
                <p className="text-xs text-slate-400">
                  Les {combinableSelection.length} options les plus sécurisées détectées sur les matchs réels du jour (double chance, DNB ou total buts prudent).
                </p>
              </div>
            </div>
            {combinedProb !== null && (
              <div className="px-3 py-1.5 rounded-lg bg-[#080D18] border border-emerald-500/40 shrink-0 self-start sm:self-center">
                <p className="text-[10px] text-slate-400 leading-tight">
                  Probabilité combinée estimée
                </p>
                <p className="font-mono text-sm font-bold text-emerald-400 tabular-nums">
                  {combinedProb}%
                </p>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {combinableSelection.map(({ fixture, pred }) => {
              const verdict = pred.expertVerdict!;
              return (
                <Link
                  key={fixture.id}
                  to={`/match/${fixture.slug || fixture.id}`}
                  className="rounded-lg border border-slate-800/90 bg-[#080D18]/90 hover:border-emerald-500/60 p-3 space-y-2 transition-colors min-w-0"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono text-slate-400 truncate">
                      {fixture.competitionName}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded border text-[10px] font-mono font-semibold whitespace-nowrap ${riskBadgeClass(verdict.riskLevel)}`}
                    >
                      {verdict.riskLevel}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-white truncate">
                    {fixture.homeTeamName} vs {fixture.awayTeamName}
                  </p>
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/70">
                    <span className="text-xs font-bold text-emerald-400 truncate">
                      {verdict.shortLabel}
                    </span>
                    <span className="text-xs font-mono font-semibold text-sky-300 tabular-nums shrink-0">
                      {verdict.probability}%
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {dataError && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-4 text-sm text-rose-200">
          Erreur de chargement Firestore : {dataError}
        </div>
      )}

      {/* Daily Matches & Expert Pronostic Feed */}
      <section aria-label="Liste des rencontres et pronostics Expert" className="space-y-5">
        {loadingCalendar && dayFixtures.length === 0 ? (
          <div className="space-y-3">
            {[1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="h-24 rounded-xl border border-slate-800 bg-[#0F172A]/70 animate-pulse"
              />
            ))}
          </div>
        ) : groupedByCompetition.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-6 sm:p-8 text-center space-y-4">
            <Calendar className="w-8 h-8 text-slate-500 mx-auto" />
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-white">
                Aucun match programmé le{' '}
                {new Date(`${selectedDate}T12:00:00Z`).toLocaleDateString(
                  'fr-FR',
                  { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }
                )}{' '}
                pour ce filtre
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 max-w-md mx-auto">
                Sélectionnez un autre jour dans le calendrier ci-dessus ou réinitialisez les filtres de compétition.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2.5">
              {(selectedCompetition !== 'all' ||
                statusFilter !== 'all' ||
                searchQuery) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCompetition('all');
                    setStatusFilter('all');
                    setSearchQuery('');
                  }}
                  className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-700 text-slate-200 hover:border-slate-500 cursor-pointer"
                >
                  Réinitialiser les filtres
                </button>
              )}
              {stripDates
                .filter((dk) => (dayCounts[dk] ?? 0) > 0 && dk !== selectedDate)
                .slice(0, 2)
                .map((dk) => {
                  const pill = formatDayPill(dk, todayKey);
                  return (
                    <button
                      key={dk}
                      type="button"
                      onClick={() => setSelectedDate(dk)}
                      className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-500 text-slate-950 hover:bg-emerald-400 cursor-pointer"
                    >
                      Voir {pill.top} ({dayCounts[dk]} matchs)
                    </button>
                  );
                })}
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {groupedByCompetition.map((group) => (
              <div
                key={group.competitionId}
                className="rounded-xl border border-slate-800/90 bg-[#0F172A] overflow-hidden"
              >
                {/* Competition Header */}
                <div className="px-4 sm:px-5 py-3 bg-[#111B30] border-b border-slate-800 flex items-center justify-between gap-4">
                  <Link
                    to={`/competitions/${competitions.find((c) => c.id === group.competitionId)?.slug ?? group.competitionId}`}
                    className="flex items-center gap-2.5 group min-w-0"
                  >
                    <TeamCrest
                      src={group.competitionLogo}
                      name={group.competitionName}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-white group-hover:text-emerald-400 transition-colors truncate">
                        {group.competitionName}
                      </h2>
                      {group.country && (
                        <p className="text-[11px] text-slate-400 leading-none mt-0.5 truncate">
                          {group.country}
                        </p>
                      )}
                    </div>
                  </Link>
                  <span className="text-xs font-mono text-slate-400 tabular-nums shrink-0 whitespace-nowrap">
                    {group.items.length} affiche{group.items.length > 1 ? 's' : ''}
                  </span>
                </div>

                {/* Match Rows */}
                <div className="divide-y divide-slate-800/75">
                  {group.items.map((fixture) => {
                    const status = getStatusLabel(fixture);
                    const pred = predictionByFixture.get(fixture.id);
                    const showScore =
                      fixture.goalsHome !== null &&
                      fixture.goalsHome !== undefined &&
                      fixture.goalsAway !== null &&
                      fixture.goalsAway !== undefined;
                    const big = isBigMatch(fixture, pred);
                    const prono =
                      pred && pred.status === 'published'
                        ? getPronosticSummary(fixture, pred)
                        : null;
                    const verdict = pred?.expertVerdict;

                    return (
                      <div
                        key={fixture.id}
                        className="px-3.5 sm:px-5 py-4 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3.5 hover:bg-slate-900/45 transition-colors min-w-0"
                      >
                        {/* Left + Center: Time, Status & Match Scoreboard */}
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-5 flex-1 min-w-0">
                          <div className="flex sm:flex-col items-center sm:items-start justify-between sm:w-28 shrink-0 gap-1">
                            <span className="font-mono text-sm font-bold text-white tabular-nums">
                              {formatKickoffTime(fixture.kickoffIso)}
                            </span>
                            <span
                              className={`text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ${status.tone}`}
                            >
                              {status.isLive && (
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                              )}
                              {status.label}
                            </span>
                            {big && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-300 whitespace-nowrap">
                                <Flame className="w-3 h-3" />
                                Grosse affiche
                              </span>
                            )}
                          </div>

                          {/* Home vs Away Teams */}
                          <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-1 justify-end min-w-0">
                              <span className="text-xs sm:text-sm font-semibold text-white truncate text-right">
                                {fixture.homeTeamName}
                              </span>
                              <TeamCrest
                                src={fixture.homeTeamLogo}
                                name={fixture.homeTeamName}
                                size="md"
                              />
                            </div>

                            <div className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#080D18] border border-slate-800 font-mono text-xs sm:text-sm font-bold text-white tabular-nums shrink-0 min-w-[58px] sm:min-w-[68px] text-center">
                              {showScore
                                ? `${fixture.goalsHome} - ${fixture.goalsAway}`
                                : 'VS'}
                            </div>

                            <div className="flex items-center gap-2 flex-1 min-w-0">
                              <TeamCrest
                                src={fixture.awayTeamLogo}
                                name={fixture.awayTeamName}
                                size="md"
                              />
                              <span className="text-xs sm:text-sm font-semibold text-white truncate">
                                {fixture.awayTeamName}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Right: D-Day Verdict OR Future Embargoed Live Research Box */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between xl:justify-end gap-2.5 sm:gap-3 xl:w-[540px] shrink-0 pt-2 xl:pt-0 border-t xl:border-t-0 border-slate-800/60 min-w-0">
                          {!isMatchReleasedForDay(
                            fixture.dateKey,
                            todayKey,
                            fixture.stateCategory
                          ) ? (
                            <>
                              {(() => {
                                const dossier = researchByFixture[fixture.id];
                                const latestMovement = dossier?.movements?.[0]?.headline;
                                return (
                                  <div className="flex-1 rounded-lg bg-[#0D1019] border border-amber-500/35 px-3 py-2.5 space-y-1 min-w-0">
                                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
                                      <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300 truncate min-w-0">
                                        <Lock className="w-3.5 h-3.5 shrink-0" />
                                        <span className="truncate">
                                          Verdict verrouillé jusqu&apos;au Jour J
                                        </span>
                                      </span>
                                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-[10px] font-mono text-amber-200 whitespace-nowrap">
                                        {dossier && dossier.scanCount > 0
                                          ? `${dossier.scanCount} scan · ${dossier.sourcesCheckedCount} src`
                                          : 'En recherche IA'}
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-slate-400 truncate">
                                      {latestMovement ||
                                        "Surveillance des actualités clubs, blessures et tendances publiques en cours."}
                                    </p>
                                  </div>
                                );
                              })()}

                              <Link
                                to={`/match/${fixture.slug || fixture.id}`}
                                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-lg bg-amber-500/20 border border-amber-500/45 hover:bg-amber-500/30 text-xs font-semibold text-amber-200 transition-colors whitespace-nowrap shrink-0"
                              >
                                Suivre la veille
                                <ArrowRight className="w-3.5 h-3.5" />
                              </Link>
                            </>
                          ) : pred && pred.status === 'published' && prono ? (
                            <>
                              <div className="flex-1 rounded-lg bg-[#080D18] border border-slate-800/90 px-3 py-2.5 space-y-1.5 min-w-0">
                                <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
                                  <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400 truncate min-w-0">
                                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                                    <span className="truncate">
                                      Verdict : {verdict ? verdict.shortLabel : prono.bestDcLabel} (
                                      {verdict ? verdict.probability : prono.bestDcVal}%)
                                    </span>
                                  </span>
                                  {verdict && (
                                    <span
                                      className={`px-1.5 py-0.5 rounded border text-[10px] font-mono font-semibold whitespace-nowrap ${riskBadgeClass(verdict.riskLevel)}`}
                                    >
                                      Risque {verdict.riskLevel.toLowerCase()}
                                    </span>
                                  )}
                                </div>

                                {/* 3-segment probability bar */}
                                <svg
                                  viewBox="0 0 100 4"
                                  preserveAspectRatio="none"
                                  role="img"
                                  aria-label={`Probabilités 1X2 : ${pred.probHome}% / ${pred.probDraw}% / ${pred.probAway}%`}
                                  className="w-full h-1.5 rounded-full overflow-hidden bg-slate-800 block"
                                >
                                  <rect
                                    x={0}
                                    y={0}
                                    width={pred.probHome}
                                    height={4}
                                    className="fill-emerald-500"
                                  />
                                  <rect
                                    x={pred.probHome}
                                    y={0}
                                    width={pred.probDraw}
                                    height={4}
                                    className="fill-slate-400"
                                  />
                                  <rect
                                    x={pred.probHome + pred.probDraw}
                                    y={0}
                                    width={pred.probAway}
                                    height={4}
                                    className="fill-sky-500"
                                  />
                                </svg>

                                <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-0.5 text-[11px] font-mono text-slate-400 tabular-nums">
                                  <span className="whitespace-nowrap">
                                    1:{pred.probHome}% · X:{pred.probDraw}% · 2:{pred.probAway}%
                                  </span>
                                  <span className="whitespace-nowrap text-slate-300">
                                    Score {pred.indicativeScore}
                                    {verdict ? ` · Enjeu ${verdict.stakeIntensity}%` : ''}
                                  </span>
                                </div>
                              </div>

                              <Link
                                to={`/match/${fixture.slug || fixture.id}`}
                                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-lg bg-emerald-500 hover:bg-emerald-400 text-xs font-semibold text-slate-950 transition-colors whitespace-nowrap shrink-0"
                              >
                                Expert Analyse
                                <ArrowRight className="w-3.5 h-3.5" />
                              </Link>
                            </>
                          ) : (
                            <>
                              <div className="flex-1 rounded-lg bg-[#080D18] border border-slate-800/70 px-3 py-2 text-xs text-slate-400">
                                {pred?.status === 'insufficient_data'
                                  ? 'Données récentes insuffisantes (< 3 matchs)'
                                  : 'Calcul statistique en cours'}
                              </div>

                              <Link
                                to={`/match/${fixture.slug || fixture.id}`}
                                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-lg bg-emerald-500 hover:bg-emerald-400 text-xs font-semibold text-slate-950 transition-colors whitespace-nowrap shrink-0"
                              >
                                Expert Analyse
                                <ArrowRight className="w-3.5 h-3.5" />
                              </Link>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Secondary Summary Strip */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5 pt-2">
        <div className="rounded-xl border border-slate-800/80 bg-[#0F172A] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-white">
              Fiabilité &amp; Mémoire 24/7
            </h2>
            <Activity className="w-4 h-4 text-sky-400" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs text-slate-400">Réussite Verdict</p>
              <p className="font-mono text-xl font-bold text-emerald-400 tabular-nums mt-0.5">
                {displaySuccessRate !== null ? `${displaySuccessRate}%` : '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Brier Score</p>
              <p className="font-mono text-xl font-bold text-white tabular-nums mt-0.5">
                {displayBrier !== null ? displayBrier.toFixed(3) : '—'}
              </p>
            </div>
          </div>
          {memory && (
            <p className="text-[11px] text-slate-400">
              {memory.totalTracked} prédiction{memory.totalTracked > 1 ? 's' : ''} suivie{memory.totalTracked > 1 ? 's' : ''} · {memory.totalVerified} vérifiée{memory.totalVerified > 1 ? 's' : ''} automatiquement.
            </p>
          )}
          <Link
            to="/performance"
            className="inline-flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300"
          >
            Voir l&apos;apprentissage &amp; la performance
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="rounded-xl border border-slate-800/80 bg-[#0F172A] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-white">
              Derniers résultats vérifiés
            </h2>
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
          {latestVerified.length === 0 ? (
            <p className="text-xs text-slate-400 leading-relaxed">
              Le système enregistre automatiquement chaque pronostic d&apos;avant-match et vérifie les scores officiels dès la fin des rencontres.
            </p>
          ) : (
            <ul className="space-y-2">
              {latestVerified.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-2 text-xs"
                >
                  <span className="text-slate-200 truncate">
                    {item.homeTeamName} vs {item.awayTeamName}
                  </span>
                  <span
                    className={`font-mono font-semibold shrink-0 whitespace-nowrap ${
                      item.status === 'VALIDÉE'
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {item.score} · {item.verdictLabel}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-slate-800/80 bg-[#0F172A] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-white">
              Compétitions &amp; Équipes
            </h2>
            <Trophy className="w-4 h-4 text-emerald-400" />
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Consultez les {competitions.length} grandes compétitions suivies (Premier League, Ligue 1, Champions League, La Liga, Serie A, Bundesliga, Primeira Liga, Eredivisie, Süper Lig, LaLiga 2, Saudi Pro League...) et leurs 298 clubs.
          </p>
          <Link
            to="/competitions"
            className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 hover:text-emerald-300"
          >
            Explorer les compétitions
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </section>
    </div>
  );
}
