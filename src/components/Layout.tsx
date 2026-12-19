import React, { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';

const NAV_ITEMS = [
  { to: '/', label: 'Calendrier', end: true },
  { to: '/competitions', label: 'Compétitions', end: false },
  { to: '/performance', label: 'Performance Expert', end: false },
  { to: '/historique', label: 'Historique', end: false },
  { to: '/admin', label: 'Admin', end: false },
];

export function Layout({ children }: { children: React.ReactNode }) {
  const { lastLoadedAt } = usePlatform();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen flex flex-col bg-[#060A13] text-slate-100 overflow-x-hidden">
      <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#060A13]/95 backdrop-blur-md">
        <div className="max-w-[1280px] mx-auto px-3.5 sm:px-6 h-16 flex items-center justify-between gap-4">
          {/* Responsive Brand Wordmark */}
          <Link
            to="/"
            className="font-display text-[11.5px] sm:text-base lg:text-lg font-bold tracking-normal text-white min-w-0 leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 rounded-md px-1 flex flex-wrap items-center gap-x-1.5"
          >
            <span className="text-emerald-400 whitespace-nowrap">FOOTBALL</span>
            <span className="whitespace-nowrap">INTELLIGENT</span>
            <span className="text-sky-300 whitespace-nowrap">EXPERT ANALYSE</span>
          </Link>

          {/* Desktop Navigation */}
          <nav
            aria-label="Navigation principale"
            className="hidden lg:flex items-center gap-6 text-sm font-medium shrink-0"
          >
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors duration-150 ${
                    isActive
                      ? 'text-emerald-400 border-emerald-400'
                      : 'text-slate-300 border-transparent hover:text-white hover:border-slate-600'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          {/* Mobile Menu Trigger */}
          <div className="flex items-center shrink-0 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              aria-label={mobileOpen ? 'Fermer le menu' : 'Ouvrir le menu'}
              aria-expanded={mobileOpen}
              className="inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-800 text-slate-200 hover:bg-slate-900 transition-colors cursor-pointer"
            >
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <nav
            aria-label="Navigation mobile"
            className="lg:hidden border-t border-slate-800 bg-[#0A101F] px-4 py-3 space-y-1.5"
          >
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `block px-3.5 py-2.5 rounded-lg text-sm font-medium min-h-[44px] flex items-center ${
                    isActive
                      ? 'bg-emerald-500/15 text-emerald-400'
                      : 'text-slate-200 hover:bg-slate-800/70'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1280px] mx-auto px-3.5 sm:px-6 py-5 sm:py-7 min-w-0">
        {children}
      </main>

      {/* Transparency Footer */}
      <footer className="border-t border-slate-800/80 bg-[#070B16] mt-10">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-7 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div>
              <p className="font-display text-sm font-semibold text-white">
                FOOTBALL INTELLIGENT EXPERT ANALYSE
              </p>
              <p className="text-xs text-slate-400 mt-1">
                Centre d&apos;analyse experte, modélisation mathématique auto-calibrée 24/7 et suivi vérifiable des résultats.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
              <Link to="/" className="hover:text-white transition-colors">
                Calendrier
              </Link>
              <Link to="/competitions" className="hover:text-white transition-colors">
                Compétitions
              </Link>
              <Link to="/performance" className="hover:text-white transition-colors">
                Performance Expert
              </Link>
              <Link to="/historique" className="hover:text-white transition-colors">
                Historique
              </Link>
              <Link to="/admin" className="hover:text-amber-300 transition-colors">
                Console Admin
              </Link>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-800/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-slate-400 leading-relaxed">
            <p className="max-w-3xl">
              Transparence : Les verdicts et probabilités publiés sont des estimations statistiques calculées par notre modèle mathématique calibré en continu à partir des résultats officiels et de l&apos;actualité vérifiée. Aucun résultat sportif n&apos;est garanti.
            </p>
            <p className="font-mono text-slate-500 shrink-0">
              Mise à jour :{' '}
              {lastLoadedAt
                ? new Date(lastLoadedAt).toLocaleString('fr-FR', {
                    timeZone: 'Europe/Paris',
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : 'En attente'}
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
