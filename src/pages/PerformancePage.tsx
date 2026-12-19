import { useEffect, useState } from 'react';
import { BarChart3, BrainCircuit, CheckCircle2, Info, Sparkles } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { usePlatform } from '../context/PlatformContext';
import type { ExpertMemorySnapshot } from '../types/football';

export function PerformancePage() {
  const { performance } = usePlatform();
  const [granularity, setGranularity] = useState<'daily' | 'weekly' | 'monthly'>(
    'daily'
  );
  const [memory, setMemory] = useState<ExpertMemorySnapshot | null>(null);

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

  const series =
    granularity === 'daily'
      ? performance.dailySeries
      : granularity === 'weekly'
        ? performance.weeklySeries
        : performance.monthlySeries;

  const totalEvaluated =
    memory && memory.totalVerified > 0
      ? memory.totalVerified
      : performance.totalEvaluated;
  const totalPending = memory ? memory.totalPending : performance.pending;
  const verdictHitRate =
    memory && memory.totalVerified > 0
      ? memory.hitRateVerdict
      : performance.successRate;
  const combHitRate =
    memory && memory.totalCombinableVerified > 0
      ? memory.hitRateCombinable
      : null;
  const avgBrier =
    memory && memory.totalVerified > 0
      ? memory.avgBrierScore
      : performance.avgBrierScore;

  return (
    <div className="space-y-6 sm:space-y-8 min-w-0">
      <div className="border-b border-slate-800/80 pb-5">
        <h1 className="font-display text-xl sm:text-3xl font-bold text-white">
          Performance Expert &amp; Auto-Apprentissage 24/7
        </h1>
        <p className="text-xs sm:text-sm text-slate-400 mt-1">
          Le moteur Expert enregistre chaque prédiction d&apos;avant-match, vérifie automatiquement les scores officiels et s&apos;auto-calibre à partir de ses erreurs passées.
        </p>
      </div>

      {/* KPI Cards */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-4 space-y-1">
          <p className="text-xs text-slate-400">Matchs suivis</p>
          <p className="font-mono text-2xl font-bold text-white tabular-nums">
            {memory ? memory.totalTracked : performance.totalEvaluated}
          </p>
          <p className="text-[11px] font-mono text-slate-500 tabular-nums">
            {totalPending} en attente · {totalEvaluated} vérifié{totalEvaluated > 1 ? 's' : ''}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-4 space-y-1">
          <p className="text-xs text-slate-400">Réussite Verdict Expert</p>
          <p className="font-mono text-2xl font-bold text-emerald-400 tabular-nums">
            {verdictHitRate !== null ? `${verdictHitRate}%` : '—'}
          </p>
          <p className="text-[11px] text-slate-500">Sur matchs vérifiés</p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-4 space-y-1">
          <p className="text-xs text-slate-400">Combinés Faible Risque</p>
          <p className="font-mono text-2xl font-bold text-sky-400 tabular-nums">
            {combHitRate !== null ? `${combHitRate}%` : '—'}
          </p>
          <p className="text-[11px] text-slate-500">
            {memory
              ? `${memory.hitCombinable}/${memory.totalCombinableVerified} validés`
              : 'Sélections éligibles'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-4 space-y-1">
          <p className="text-xs text-slate-400">Issue 1X2 sèche</p>
          <p className="font-mono text-2xl font-bold text-white tabular-nums">
            {memory && memory.hitRate1X2 !== null
              ? `${memory.hitRate1X2}%`
              : performance.successRate !== null
                ? `${performance.successRate}%`
                : '—'}
          </p>
          <p className="text-[11px] text-slate-500">
            {memory ? `${memory.hit1X2}/${memory.totalVerified} exacts` : 'Préd. 1X2'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-4 space-y-1 col-span-2 sm:col-span-1">
          <p className="text-xs text-slate-400">Brier Score (1X2)</p>
          <p className="font-mono text-2xl font-bold text-sky-400 tabular-nums">
            {avgBrier !== null ? avgBrier.toFixed(4) : '—'}
          </p>
          <p className="text-[11px] text-slate-500">0 = parfait · 0.667 = aléatoire</p>
        </div>
      </section>

      {/* Active Self-Critique Lessons from 24/7 Learning Memory */}
      <section className="rounded-xl border border-emerald-500/35 bg-[#0B1524] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <BrainCircuit className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold text-white">
                Mémoire Active &amp; Auto-Critique du Modèle
              </h2>
              <p className="text-xs text-slate-400">
                Leçons extraites automatiquement des scores vérifiés et réinjectées dans les futures analyses.
              </p>
            </div>
          </div>
          {memory?.lastScanAt && (
            <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap">
              Dernier scan : {new Date(memory.lastScanAt).toLocaleString('fr-FR')}
            </span>
          )}
        </div>

        {memory && memory.activeLessons.length > 0 ? (
          <ul className="space-y-2.5">
            {memory.activeLessons.map((lesson, i) => (
              <li
                key={i}
                className="flex items-start gap-2.5 rounded-lg bg-[#080D18] border border-slate-800 p-3 text-xs sm:text-sm text-slate-200 leading-relaxed"
              >
                <Sparkles className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>{lesson}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs sm:text-sm text-slate-400">
            Le moteur surveille les rencontres 24h/24. Dès la fin des premiers matchs enregistrés, les auto-critiques et biais détectés s&apos;afficheront ici.
          </p>
        )}
      </section>

      {/* Brier Methodology Note */}
      <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-4 flex items-start gap-3 text-xs text-slate-300 leading-relaxed">
        <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
        <p>
          Le <strong>Brier Score multi-classe</strong> mesure la précision probabiliste réelle :{' '}
          <span className="font-mono text-slate-200">Σ (pₖ − oₖ)²</span> sur les trois issues 1X2. Plus il est bas, plus nos probabilités sont calibrées. L&apos;auto-calibration ajuste automatiquement les xG par championnat et par équipe dans une borne stricte [0.90, 1.10] pour éviter tout sur-apprentissage.
        </p>
      </div>

      {/* League Bias & Team Bias Diagnostics */}
      {memory && (memory.leagueStats.length > 0 || memory.teamBiases.length > 0) && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5 space-y-4">
            <h2 className="font-display text-base sm:text-lg font-semibold text-white">
              Calibration &amp; biais par championnat
            </h2>
            {memory.leagueStats.length === 0 ? (
              <p className="text-xs text-slate-400">En attente de matchs vérifiés.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-2 px-2 font-medium">Ligue</th>
                      <th className="py-2 px-2 text-right font-medium">Vérif.</th>
                      <th className="py-2 px-2 text-right font-medium">Verdict</th>
                      <th className="py-2 px-2 text-right font-medium">Biais buts</th>
                      <th className="py-2 px-2 text-right font-medium">Brier</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {memory.leagueStats.map((ls) => (
                      <tr key={ls.competitionId}>
                        <td className="py-2.5 px-2 font-medium text-white whitespace-nowrap">
                          {ls.competitionName}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-300">
                          {ls.evaluated}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-emerald-400">
                          {ls.hitRateVerdict}%
                        </td>
                        <td
                          className={`py-2.5 px-2 text-right font-mono tabular-nums ${
                            Math.abs(ls.totalGoalBias) >= 0.4
                              ? 'text-amber-300'
                              : 'text-slate-300'
                          }`}
                        >
                          {ls.totalGoalBias > 0 ? `+${ls.totalGoalBias}` : ls.totalGoalBias}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-sky-400">
                          {ls.avgBrier.toFixed(3)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5 space-y-4">
            <h2 className="font-display text-base sm:text-lg font-semibold text-white">
              Tendances apprises par équipe
            </h2>
            {memory.teamBiases.length === 0 ? (
              <p className="text-xs text-slate-400">En attente de matchs vérifiés.</p>
            ) : (
              <div className="space-y-2.5 max-h-[290px] overflow-y-auto pr-1">
                {memory.teamBiases.map((tb) => (
                  <div
                    key={tb.teamName}
                    className="rounded-lg bg-[#080D18] border border-slate-800 p-3 flex flex-col gap-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-white truncate">
                        {tb.teamName}
                      </span>
                      <span className="font-mono text-slate-400 shrink-0 tabular-nums">
                        {tb.hitVerdict}/{tb.evaluated} · For {tb.goalBiasFor > 0 ? `+${tb.goalBiasFor}` : tb.goalBiasFor}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400">{tb.note}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Historical Evolution Chart (Firestore audits when available) */}
      <section className="rounded-xl border border-slate-800 bg-[#0F172A] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="font-display text-base sm:text-lg font-semibold text-white">
              Évolution chronologique du taux de réussite
            </h2>
            <p className="text-xs text-slate-400">
              Suivi des prédictions validées dans le temps
            </p>
          </div>
          <div className="inline-flex p-1 rounded-lg bg-[#080D18] border border-slate-800 self-start sm:self-auto">
            {(
              [
                ['daily', 'Jour'],
                ['weekly', 'Semaine'],
                ['monthly', 'Mois'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setGranularity(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  granularity === key
                    ? 'bg-emerald-500 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {series.length === 0 ? (
          <div className="py-10 text-center text-xs sm:text-sm text-slate-400 space-y-2">
            <BarChart3 className="w-8 h-8 text-slate-600 mx-auto" />
            <p>
              La courbe d&apos;évolution se construira automatiquement au fil des journées vérifiées.
            </p>
          </div>
        ) : (
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis dataKey="period" tick={{ fill: '#94A3B8', fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fill: '#94A3B8', fontSize: 11 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0A101F',
                    borderColor: '#334155',
                    color: '#F8FAFC',
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="successRate"
                  name="Réussite (%)"
                  stroke="#10B981"
                  strokeWidth={2}
                  dot={{ r: 4 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {performance.byCategory.length > 0 && (
        <section className="rounded-xl border border-slate-800 bg-[#0F172A] p-5 sm:p-6 space-y-4">
          <h2 className="font-display text-base sm:text-lg font-semibold text-white">
            Performance par marché (Archive vérifiée)
          </h2>
          <div className="h-[230px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={performance.byCategory} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis
                  type="number"
                  domain={[0, 100]}
                  tick={{ fill: '#94A3B8', fontSize: 11 }}
                />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={130}
                  tick={{ fill: '#CBD5E1', fontSize: 11 }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0A101F',
                    borderColor: '#334155',
                    color: '#F8FAFC',
                  }}
                />
                <Bar
                  dataKey="successRate"
                  name="Réussite (%)"
                  fill="#38BDF8"
                  radius={[0, 4, 4, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      <div className="flex items-center gap-2 text-xs text-slate-500">
        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
        <span>
          Transparence totale : aucune prédiction manquée n&apos;est effacée. Chaque erreur alimente l&apos;auto-calibration des futurs pronostics.
        </span>
      </div>
    </div>
  );
}
