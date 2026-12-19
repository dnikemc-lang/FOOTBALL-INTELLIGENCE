import { HashRouter, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { PlatformProvider } from './context/PlatformContext';
import { AdminPage } from './pages/AdminPage';
import { CompetitionsPage } from './pages/CompetitionsPage';
import { DashboardPage } from './pages/DashboardPage';
import { HistoryPage } from './pages/HistoryPage';
import { MatchDetailPage } from './pages/MatchDetailPage';
import { PerformancePage } from './pages/PerformancePage';

export default function App() {
  return (
    <ErrorBoundary>
      <PlatformProvider>
        <HashRouter>
          <Layout>
            <Routes>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/competitions" element={<CompetitionsPage />} />
              <Route path="/competitions/:slug" element={<CompetitionsPage />} />
              <Route path="/match/:id" element={<MatchDetailPage />} />
              <Route path="/performance" element={<PerformancePage />} />
              <Route path="/historique" element={<HistoryPage />} />
              <Route path="/admin" element={<AdminPage />} />
              <Route path="*" element={<DashboardPage />} />
            </Routes>
          </Layout>
        </HashRouter>
      </PlatformProvider>
    </ErrorBoundary>
  );
}
