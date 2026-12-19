import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, Search, Trophy } from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import { fetchCompetitionTeams } from '../services/firestoreData';
import { TeamCrest } from '../components/TeamCrest';
import type { Team } from '../types/football';

export function CompetitionsPage() {
  const { slug } = useParams<{ slug?: string }>();
  const navigate = useNavigate();
  const { competitions, fixtures } = usePlatform();

  const activeComp = useMemo(() => {
    if (slug) {
      const found = competitions.find((c) => c.slug === slug || c.id === slug);
      if (found) return found;
    }
    return competitions[0] ?? null;
  }, [competitions, slug]);

  useEffect(() => {
    if (activeComp) {
      document.title = `${activeComp.name} – FOOTBALL INTELLIGENT EXPERT ANALYSE`;
    }
    return () => {
      document.title =
        'FOOTBALL INTELLIGENT EXPERT ANALYSE – Pronostics & Analyses Expert Football';
    };
  }, [activeComp]);

  const [teams, setTeams] = useState<Team[]>([]);
  const [loadingTeams, setLoadingTeams] = useState(false);
  const [teamSearch, setTeamSearch] = useState('');
  const [tab, setTab] = useState<'standings' | 'upcoming' | 'results' | 'teams'>(
    'standings'
  );

  useEffect(() => {
    if (!activeComp) return;
    let cancelled = false;
    setTeamSearch('');
    setLoadingTeams(true);
    fetchCompetitionTeams(activeComp.id)
      .then((list) => {
        if (!cancelled) setTeams(list);
      })
      .catch(() => {
        if (!cancelled) setTeams([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingTeams(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeComp]);

  const hasSyncedStandings = useMemo(
    () => teams.some((t) => typeof t.leagueRank === 'number' && t.leagueRank > 0),
    [teams]
  );

  const filteredTeams = useMemo(() => {
    const q = teamSearch.trim().toLowerCase();
    if (!q) return teams;
    return teams.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        (t.country ?? '').toLowerCase().includes(q) ||
        (t.venueName ?? '').toLowerCase().includes(q) ||
        (t.code ?? '').toLowerCase().includes(q)
    );
  }, [teams, teamSearch]);

  const compFixtures = useMemo(() => {
    if (!activeComp) return [];
    return fixtures.filter((f) => f.competitionId === activeComp.id);
  }, [fixtures, activeComp]);

  const upcomingFixtures = useMemo(
    () =>
      compFixtures
        .filter((f) => f.stateCategory === 'scheduled' || f.stateCategory === 'live')
        .sort((a, b) => a.kickoffIso.localeCompare(b.kickoffIso)),
    [compFixtures]
  );

  const resultFixtures = useMemo(
    () =>
      compFixtures
        .filter((f) => f.stateCategory === 'finished')
        .sort((a, b) => b.kickoffIso.localeCompare(a.kickoffIso)),
    [compFixtures]
  );

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-800/80 pb-5">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
          Compétitions &amp; Classements
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Ligues européennes et coupes suivies par la plateforme. Données officielles synchronisées depuis API-Football.
        </p>
      </div>

      {/* Competition Selector Strip */}
      <div className="flex flex-wrap items-center gap-2">
        {competitions.map((comp) => {
          const isActive = activeComp?.id === comp.id;
          return (
            <button
              key={comp.id}
              type="button"
              onClick={() => navigate(`/competitions/${comp.slug}`)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 min-h-[40px] rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                isActive
                  ? 'bg-emerald-500/15 border-emerald-500 text-emerald-300'
                  : 'bg-[#0F172A] border-slate-800 text-slate-300 hover:border-slate-600 hover:text-white'
              }`}
            >
              <TeamCrest src={comp.logo} name={comp.name} size="sm" />
              <span>{comp.name}</span>
            </button>
          );
        })}
      </div>

      {activeComp && (
        <div className="space-y-6">
          {/* Competition Summary Header */}
          <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-center gap-4">
              <TeamCrest src={activeComp.logo} name={activeComp.name} size="lg" />
              <div>
                <h2 className="font-display text-xl font-bold text-white">
                  {activeComp.name}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {activeComp.country} · {activeComp.type} · Saison {activeComp.season} ·{' '}
                  {teams.length} équipes enregistrées
                </p>
              </div>
            </div>

            <div className="inline-flex flex-wrap gap-1 p-1 rounded-lg bg-[#080D18] border border-slate-800">
              {(
                [
                  ['standings', 'Classement'],
                  ['upcoming', `Prochaines rencontres (${upcomingFixtures.length})`],
                  ['results', `Derniers résultats (${resultFixtures.length})`],
                  ['teams', `Équipes (${teams.length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    tab === key
                      ? 'bg-emerald-500 text-slate-950 font-semibold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Standings Tab */}
          {tab === 'standings' && (
            <div className="rounded-xl border border-slate-800 bg-[#0F172A] overflow-hidden">
              {loadingTeams ? (
                <div className="p-8 text-center text-sm text-slate-400">
                  Chargement du classement...
                </div>
              ) : teams.length === 0 ? (
                <div className="p-8 text-center space-y-3">
                  <Trophy className="w-8 h-8 text-slate-500 mx-auto" />
                  <p className="text-sm font-semibold text-white">
                    Aucun classement synchronisé pour {activeComp.name}
                  </p>
                  <p className="text-xs text-slate-400 max-w-md mx-auto">
                    Lancez une synchronisation depuis l&apos;administration avec votre clé API-Football pour importer le classement officiel.
                  </p>
                </div>
              ) : (
                <>
                  {!hasSyncedStandings && (
                    <div className="px-4 py-3 border-b border-slate-800 bg-sky-950/25 text-xs text-sky-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <span>
                        Toutes les équipes participantes ({teams.length}) sont enregistrées. Les points et rangs officiels s&apos;afficheront après synchronisation API-Football.
                      </span>
                    </div>
                  )}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-slate-800 bg-[#111A2E] text-xs text-slate-400">
                          <th className="py-3 px-4 font-medium">#</th>
                          <th className="py-3 px-4 font-medium">Équipe</th>
                          <th className="py-3 px-3 font-medium text-right">MJ</th>
                          <th className="py-3 px-3 font-medium text-right">V</th>
                          <th className="py-3 px-3 font-medium text-right">N</th>
                          <th className="py-3 px-3 font-medium text-right">D</th>
                          <th className="py-3 px-3 font-medium text-right">BP</th>
                          <th className="py-3 px-3 font-medium text-right">BC</th>
                          <th className="py-3 px-3 font-medium text-right">Diff</th>
                          <th className="py-3 px-4 font-medium text-right">Pts</th>
                          <th className="py-3 px-4 font-medium">Forme</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {teams.map((t) => {
                          const hasStats = typeof t.played === 'number';
                          return (
                            <tr
                              key={t.id}
                              className="hover:bg-slate-900/40 transition-colors"
                            >
                              <td className="py-2.5 px-4 font-mono text-xs text-slate-400 tabular-nums">
                                {t.leagueRank ?? '—'}
                              </td>
                              <td className="py-2.5 px-4">
                                <div className="flex items-center gap-2.5">
                                  <TeamCrest src={t.logo} name={t.name} size="sm" />
                                  <div>
                                    <span className="font-medium text-white">
                                      {t.name}
                                    </span>
                                    {t.country && activeComp.type === 'Cup' && (
                                      <span className="ml-2 text-[11px] text-slate-400">
                                        {t.country}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-slate-300">
                                {hasStats ? t.played : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-emerald-400">
                                {hasStats ? t.wins : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-slate-300">
                                {hasStats ? t.draws : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-rose-400">
                                {hasStats ? t.losses : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-slate-300">
                                {hasStats ? t.goalsFor : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-slate-300">
                                {hasStats ? t.goalsAgainst : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-slate-300">
                                {hasStats ? t.goalDiff : '—'}
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono text-sm font-bold tabular-nums text-white">
                                {typeof t.points === 'number' ? t.points : '—'}
                              </td>
                              <td className="py-2.5 px-4 font-mono text-xs tracking-wider text-sky-300">
                                {t.form || '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Upcoming or Results Tab */}
          {(tab === 'upcoming' || tab === 'results') && (
            <div className="rounded-xl border border-slate-800 bg-[#0F172A] divide-y divide-slate-800/70">
              {(tab === 'upcoming' ? upcomingFixtures : resultFixtures).length ===
              0 ? (
                <div className="p-8 text-center text-sm text-slate-400">
                  Aucune rencontre enregistrée dans cette catégorie pour{' '}
                  {activeComp.name}.
                </div>
              ) : (
                (tab === 'upcoming' ? upcomingFixtures : resultFixtures).map(
                  (f) => (
                    <div
                      key={f.id}
                      className="px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                    >
                      <div className="flex items-center gap-4">
                        <span className="font-mono text-xs text-slate-400 tabular-nums w-32 shrink-0">
                          {new Date(f.kickoffIso).toLocaleString('fr-FR', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        <div className="flex items-center gap-2.5">
                          <TeamCrest
                            src={f.homeTeamLogo}
                            name={f.homeTeamName}
                            size="sm"
                          />
                          <span className="text-sm font-semibold text-white">
                            {f.homeTeamName}
                          </span>
                          <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-900 text-slate-200 tabular-nums">
                            {f.goalsHome !== null &&
                            f.goalsHome !== undefined &&
                            f.goalsAway !== null &&
                            f.goalsAway !== undefined
                              ? `${f.goalsHome} - ${f.goalsAway}`
                              : 'vs'}
                          </span>
                          <span className="text-sm font-semibold text-white">
                            {f.awayTeamName}
                          </span>
                          <TeamCrest
                            src={f.awayTeamLogo}
                            name={f.awayTeamName}
                            size="sm"
                          />
                        </div>
                      </div>
                      <Link
                        to={`/match/${f.slug || f.id}`}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 hover:text-emerald-300"
                      >
                        Fiche du match
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  )
                )
              )}
            </div>
          )}

          {/* Teams Grid */}
          {tab === 'teams' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="relative max-w-sm w-full">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={teamSearch}
                    onChange={(e) => setTeamSearch(e.target.value)}
                    placeholder="Rechercher un club, un pays ou un stade..."
                    aria-label="Rechercher une équipe"
                    className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-[#0F172A] border border-slate-800 text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <p className="text-xs font-mono text-slate-400 tabular-nums">
                  {filteredTeams.length} / {teams.length} équipe(s) affichée(s)
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {filteredTeams.length === 0 ? (
                  <div className="col-span-full rounded-xl border border-slate-800 bg-[#0F172A] p-8 text-center text-sm text-slate-400">
                    Aucune équipe trouvée pour cette recherche.
                  </div>
                ) : (
                  filteredTeams.map((t) => (
                    <div
                      key={t.id}
                      className="rounded-xl border border-slate-800 bg-[#0F172A] p-4 flex items-center gap-3 hover:border-slate-700 transition-colors"
                    >
                      <TeamCrest src={t.logo} name={t.name} size="md" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-semibold text-white truncate">
                            {t.name}
                          </p>
                          {t.code && (
                            <span className="text-[10px] font-mono text-slate-400 shrink-0">
                              {t.code}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-400 truncate mt-0.5">
                          {[t.country, t.venueName].filter(Boolean).join(' · ') ||
                            activeComp.country}
                        </p>
                        <p className="text-[11px] font-mono text-emerald-400/90 tabular-nums mt-1">
                          {typeof t.leagueRank === 'number'
                            ? `Rang ${t.leagueRank} · ${t.points ?? 0} pts`
                            : `Saison ${activeComp.season}`}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
