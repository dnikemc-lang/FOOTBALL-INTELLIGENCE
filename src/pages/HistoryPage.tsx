import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, History, Search } from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import type { ExpertMemorySnapshot, VerificationStatus } from '../types/football';

const STATUS_OPTIONS: Array<'ALL' | VerificationStatus> = [
  'ALL',
  'VALIDÉE',
  'ÉCHOUÉE',
  'EN ATTENTE',
  'ANNULÉE',
  'NON ÉVALUABLE',
];

interface UnifiedHistoryRow {
  id: string;
  fixtureId: string;
  slug?: string;
  dateKey: string;
  homeTeamName: string;
  awayTeamName: string;
  competitionId: string;
  competitionName: string;
  probsLabel: string;
  verdictLabel: string;
  predicted1X2: string;
  officialScore: string;
  status: VerificationStatus;
  brierScore: number | null;
  lessonNote?: string;
}

export function HistoryPage() {
  const { audits, competitions, fixtures } = usePlatform();
  const [memory, setMemory] = useState<ExpertMemorySnapshot | null>(null);

  const [dateFilter, setDateFilter] = useState('');
  const [compFilter, setCompFilter] = useState('all');
  const [teamQuery, setTeamQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | VerificationStatus>('ALL');
  const [marketFilter, setMarketFilter] = useState<'ALL' | '1' | 'X' | '2'>('ALL');

  useEffect(() => {
    let active = true;
    fetch('/api/public/memory')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ExpertMemorySnapshot | null) => {
        if (active && data) setMemory(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const fixtureById = useMemo(
    () => new Map(fixtures.map((f) => [f.id, f])),
    [fixtures]
  );

  const unifiedRows = useMemo<UnifiedHistoryRow[]>(() => {
    const byId = new Map<string, UnifiedHistoryRow>();

    if (memory) {
      for (const r of [...memory.recentVerified, ...memory.recentPending]) {
        byId.set(r.fixtureId, {
          id: r.fixtureId,
          fixtureId: r.fixtureId,
          slug: r.slug,
          dateKey: r.dateKey,
          homeTeamName: r.homeTeamName,
          awayTeamName: r.awayTeamName,
          competitionId: r.competitionId,
          competitionName: r.competitionName,
          probsLabel: `${r.probHome}% / ${r.probDraw}% / ${r.probAway}%`,
          verdictLabel: `${r.verdictShortLabel} (${r.verdictProbability}%)`,
          predicted1X2: r.predicted1X2,
          officialScore: r.actualScore ?? '—',
          status:
            r.status === 'VERIFIED'
              ? (r.outcomeVerdict ?? 'EN ATTENTE')
              : 'EN ATTENTE',
          brierScore: typeof r.brierScore === 'number' ? r.brierScore : null,
          lessonNote: r.lessonNote,
        });
      }
    }

    for (const a of audits) {
      if (byId.has(a.fixtureId)) continue;
      const fix = fixtureById.get(a.fixtureId);
      byId.set(a.fixtureId, {
        id: a.id,
        fixtureId: a.fixtureId,
        slug: fix?.slug,
        dateKey: a.dateKey,
        homeTeamName: a.homeTeamName ?? '',
        awayTeamName: a.awayTeamName ?? '',
        competitionId: a.competitionId,
        competitionName: a.competitionName ?? '',
        probsLabel:
          a.probHome !== undefined
            ? `${a.probHome}% / ${a.probDraw}% / ${a.probAway}%`
            : '—',
        verdictLabel: a.predicted1X2 ?? '—',
        predicted1X2: a.predicted1X2 ?? '—',
        officialScore: a.officialScore ?? '—',
        status: a.overallStatus,
        brierScore: typeof a.brierScore1X2 === 'number' ? a.brierScore1X2 : null,
      });
    }

    return Array.from(byId.values()).sort((a, b) =>
      b.dateKey.localeCompare(a.dateKey)
    );
  }, [memory, audits, fixtureById]);

  const filtered = useMemo(() => {
    const q = teamQuery.trim().toLowerCase();
    return unifiedRows.filter((row) => {
      if (dateFilter && row.dateKey !== dateFilter) return false;
      if (compFilter !== 'all' && row.competitionId !== compFilter) return false;
      if (statusFilter !== 'ALL' && row.status !== statusFilter) return false;
      if (marketFilter !== 'ALL' && row.predicted1X2 !== marketFilter) return false;
      if (q) {
        const hay = `${row.homeTeamName} ${row.awayTeamName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [unifiedRows, dateFilter, compFilter, teamQuery, statusFilter, marketFilter]);

  return (
    <div className="space-y-6 min-w-0">
      <div className="border-b border-slate-800/80 pb-5">
        <h1 className="font-display text-xl sm:text-3xl font-bold text-white">
          Historique &amp; Mémoire des Analyses Expert
        </h1>
        <p className="text-xs sm:text-sm text-slate-400 mt-1">
          Registre transparent conservant les verdicts d&apos;avant-match, le score officiel vérifié et les leçons d&apos;auto-apprentissage.
        </p>
      </div>

      {/* Filters Bar */}
      <section
        aria-label="Filtres de recherche"
        className="rounded-xl border border-slate-800 bg-[#0F172A] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3"
      >
        <div className="relative">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={teamQuery}
            onChange={(e) => setTeamQuery(e.target.value)}
            placeholder="Rechercher une équipe..."
            aria-label="Rechercher une équipe"
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-[#080D18] border border-slate-800 text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
          />
        </div>

        <input
          type="date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          aria-label="Filtrer par date"
          className="px-3 py-2 text-xs rounded-lg bg-[#080D18] border border-slate-800 text-slate-200 focus:outline-none focus:border-emerald-500"
        />

        <select
          value={compFilter}
          onChange={(e) => setCompFilter(e.target.value)}
          aria-label="Filtrer par championnat"
          className="px-3 py-2 text-xs rounded-lg bg-[#080D18] border border-slate-800 text-slate-200 focus:outline-none focus:border-emerald-500"
        >
          <option value="all">Tous les championnats</option>
          {competitions.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as 'ALL' | VerificationStatus)
          }
          aria-label="Filtrer par statut"
          className="px-3 py-2 text-xs rounded-lg bg-[#080D18] border border-slate-800 text-slate-200 focus:outline-none focus:border-emerald-500"
        >
          {STATUS_OPTIONS.map((st) => (
            <option key={st} value={st}>
              {st === 'ALL' ? 'Tous les statuts' : st}
            </option>
          ))}
        </select>

        <select
          value={marketFilter}
          onChange={(e) =>
            setMarketFilter(e.target.value as 'ALL' | '1' | 'X' | '2')
          }
          aria-label="Filtrer par prédiction 1X2"
          className="px-3 py-2 text-xs rounded-lg bg-[#080D18] border border-slate-800 text-slate-200 focus:outline-none focus:border-emerald-500"
        >
          <option value="ALL">Toutes prédictions 1X2</option>
          <option value="1">Issue 1 (Domicile)</option>
          <option value="X">Issue X (Nul)</option>
          <option value="2">Issue 2 (Extérieur)</option>
        </select>
      </section>

      {/* Archive Table */}
      <section className="rounded-xl border border-slate-800 bg-[#0F172A] overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <History className="w-8 h-8 text-slate-500 mx-auto" />
            <h2 className="text-base font-semibold text-white">
              Aucune prédiction archivée ne correspond aux filtres
            </h2>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Les rencontres suivies par notre moteur 24/7 apparaissent ici automatiquement dès leur analyse d&apos;avant-match.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-[#111A2E] text-slate-400">
                  <th className="py-3 px-4 font-medium">Date</th>
                  <th className="py-3 px-4 font-medium">Rencontre</th>
                  <th className="py-3 px-4 font-medium">Compétition</th>
                  <th className="py-3 px-4 font-medium">Verdict Expert</th>
                  <th className="py-3 px-3 font-medium text-center">Score</th>
                  <th className="py-3 px-4 font-medium">Statut</th>
                  <th className="py-3 px-3 font-medium text-right">Brier</th>
                  <th className="py-3 px-4 font-medium text-right">Fiche</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filtered.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-slate-900/40 transition-colors"
                  >
                    <td className="py-3 px-4 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                      {item.dateKey}
                    </td>
                    <td className="py-3 px-4 font-medium text-white min-w-[180px]">
                      <span>
                        {item.homeTeamName} vs {item.awayTeamName}
                      </span>
                      {item.lessonNote && (
                        <span className="block text-[10px] text-slate-400 mt-0.5 leading-snug max-w-xs">
                          {item.lessonNote}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-300 whitespace-nowrap">
                      {item.competitionName}
                    </td>
                    <td className="py-3 px-4 font-mono text-emerald-300 whitespace-nowrap">
                      {item.verdictLabel}
                      <span className="block text-[10px] text-slate-500">
                        1X2 : {item.probsLabel}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-center font-mono font-semibold text-white tabular-nums whitespace-nowrap">
                      {item.officialScore}
                    </td>
                    <td className="py-3 px-4 font-mono font-semibold whitespace-nowrap">
                      <span
                        className={
                          item.status === 'VALIDÉE'
                            ? 'text-emerald-400'
                            : item.status === 'ÉCHOUÉE'
                              ? 'text-rose-400'
                              : item.status === 'ANNULÉE'
                                ? 'text-amber-400'
                                : 'text-sky-400'
                        }
                      >
                        {item.status}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-slate-300 tabular-nums">
                      {item.brierScore !== null ? item.brierScore.toFixed(3) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <Link
                        to={`/match/${item.slug || item.fixtureId}`}
                        className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300 font-medium"
                      >
                        Voir
                        <ArrowRight className="w-3 h-3" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
