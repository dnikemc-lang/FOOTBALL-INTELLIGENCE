import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import {
  auth,
  db,
  isBootstrappedAdminEmail,
  signInWithGoogle,
  signOutUser,
  testConnection,
} from '../firebase';
import {
  computePerformanceMetrics,
  type AggregatedPerformance,
} from '../engine/verification';
import {
  fetchProviderHealth,
  fetchPublicCalendarFromApi,
  fetchPublicDashboardData,
} from '../services/firestoreData';
import {
  getParisDateKey,
  isMatchReleasedForDay,
} from '../engine/releasePolicy';
import type {
  AdminUser,
  Competition,
  Fixture,
  MatchResult,
  Prediction,
  PredictionAudit,
  PrematchResearchDossier,
  PrematchResearchSummary,
} from '../types/football';

export interface ProviderHealth {
  ok: boolean;
  apiFootballConfigured: boolean;
  geminiConfigured: boolean;
  providerName: string;
  lastSyncAt: string | null;
  scheduler?: {
    running: boolean;
    lastRunAt: string | null;
    lastStatus: string;
    lastMessage: string;
  };
}

function getTodayParisKey(): string {
  return getParisDateKey();
}

interface PlatformContextValue {
  authReady: boolean;
  user: User | null;
  isAdmin: boolean;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  competitions: Competition[];
  fixtures: Fixture[];
  predictions: Prediction[];
  audits: PredictionAudit[];
  results: MatchResult[];
  performance: AggregatedPerformance;
  providerHealth: ProviderHealth | null;
  loadingData: boolean;
  loadingCalendar: boolean;
  selectedDate: string;
  setSelectedDate: (dateKey: string) => void;
  todayParis: string;
  dayCounts: Record<string, number>;
  researchByFixture: Record<string, PrematchResearchDossier>;
  researchSummary: PrematchResearchSummary | null;
  dataError: string | null;
  lastLoadedAt: string | null;
  refreshAll: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const PlatformContext = createContext<PlatformContextValue | null>(null);

export function PlatformProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  const [competitions, setCompetitions] = useState<Competition[]>([]);
  const [firestoreFixtures, setFirestoreFixtures] = useState<Fixture[]>([]);
  const [firestorePredictions, setFirestorePredictions] = useState<Prediction[]>(
    []
  );
  const [calendarFixtures, setCalendarFixtures] = useState<Fixture[]>([]);
  const [calendarPredictions, setCalendarPredictions] = useState<Prediction[]>(
    []
  );
  const [dayCounts, setDayCounts] = useState<Record<string, number>>({});
  const [researchByFixture, setResearchByFixture] = useState<
    Record<string, PrematchResearchDossier>
  >({});
  const [researchSummary, setResearchSummary] =
    useState<PrematchResearchSummary | null>(null);
  const [todayParis, setTodayParis] = useState<string>(() =>
    getTodayParisKey()
  );
  const [selectedDate, setSelectedDate] = useState<string>(() =>
    getTodayParisKey()
  );

  const [audits, setAudits] = useState<PredictionAudit[]>([]);
  const [results, setResults] = useState<MatchResult[]>([]);
  const [providerHealth, setProviderHealth] = useState<ProviderHealth | null>(
    null
  );
  const [loadingData, setLoadingData] = useState(true);
  const [loadingCalendar, setLoadingCalendar] = useState(true);
  const [dataError, setDataError] = useState<string | null>(null);
  const [lastLoadedAt, setLastLoadedAt] = useState<string | null>(null);

  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setIsAdmin(false);
        setAuthReady(true);
        return;
      }

      if (nextUser.emailVerified && isBootstrappedAdminEmail(nextUser.email)) {
        setIsAdmin(true);
        setAuthReady(true);
        return;
      }

      try {
        const adminSnap = await getDoc(doc(db, 'admins', nextUser.uid));
        if (adminSnap.exists()) {
          const data = adminSnap.data() as AdminUser;
          setIsAdmin(Boolean(data.active) && Boolean(nextUser.emailVerified));
        } else {
          setIsAdmin(false);
        }
      } catch {
        setIsAdmin(false);
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  const loadCalendarForDate = useCallback(async (dateKey: string) => {
    setLoadingCalendar(true);
    try {
      const cal = await fetchPublicCalendarFromApi(dateKey);
      setCalendarFixtures(cal.fixtures);
      setCalendarPredictions(cal.predictions);
      setDayCounts((prev) => ({ ...prev, ...cal.dayCounts }));
      if (cal.todayParis) setTodayParis(cal.todayParis);
      if (cal.researchByFixture) {
        setResearchByFixture((prev) => ({ ...prev, ...cal.researchByFixture }));
      }
      if (cal.researchSummary) setResearchSummary(cal.researchSummary);
      setLastLoadedAt(new Date().toISOString());
    } catch {
      // Keep existing Firestore data if public feed temporarily fails
    } finally {
      setLoadingCalendar(false);
    }
  }, []);

  const selectedDateRef = React.useRef(selectedDate);
  useEffect(() => {
    selectedDateRef.current = selectedDate;
  }, [selectedDate]);

  const refreshAll = useCallback(async () => {
    setLoadingData(true);
    setDataError(null);
    try {
      const [bundle, healthRes] = await Promise.all([
        fetchPublicDashboardData(),
        fetchProviderHealth<ProviderHealth>(),
      ]);
      setCompetitions(bundle.competitions);
      setFirestoreFixtures(bundle.fixtures);
      setFirestorePredictions(bundle.predictions);
      setAudits(bundle.audits);
      setResults(bundle.results);
      if (healthRes) setProviderHealth(healthRes);
      setLastLoadedAt(new Date().toISOString());
    } catch (err) {
      setDataError(
        err instanceof Error
          ? err.message
          : 'Impossible de charger les données publiques.'
      );
    } finally {
      setLoadingData(false);
    }
    void loadCalendarForDate(selectedDateRef.current);
  }, [loadCalendarForDate]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    void loadCalendarForDate(selectedDate);
  }, [selectedDate, loadCalendarForDate]);

  const fixtures = useMemo(() => {
    const byId = new Map<string, Fixture>();
    for (const f of calendarFixtures) {
      byId.set(f.id, f);
    }
    for (const f of firestoreFixtures) {
      byId.set(f.id, f);
    }
    return Array.from(byId.values()).sort((a, b) =>
      a.kickoffIso.localeCompare(b.kickoffIso)
    );
  }, [calendarFixtures, firestoreFixtures]);

  const predictions = useMemo(() => {
    const fixtureById = new Map(fixtures.map((f) => [f.id, f]));
    const byFixtureId = new Map<string, Prediction>();
    for (const p of calendarPredictions) {
      const f = fixtureById.get(p.fixtureId);
      if (f && !isMatchReleasedForDay(f.dateKey, todayParis, f.stateCategory)) {
        continue;
      }
      byFixtureId.set(p.fixtureId, p);
    }
    for (const p of firestorePredictions) {
      const f = fixtureById.get(p.fixtureId);
      if (f && !isMatchReleasedForDay(f.dateKey, todayParis, f.stateCategory)) {
        continue;
      }
      byFixtureId.set(p.fixtureId, p);
    }
    return Array.from(byFixtureId.values());
  }, [calendarPredictions, firestorePredictions, fixtures, todayParis]);

  const signIn = useCallback(async () => {
    await signInWithGoogle();
  }, []);

  const signOut = useCallback(async () => {
    await signOutUser();
  }, []);

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  }, []);

  const performance = useMemo(
    () => computePerformanceMetrics(audits),
    [audits]
  );

  const value: PlatformContextValue = {
    authReady,
    user,
    isAdmin,
    signIn,
    signOut,
    competitions,
    fixtures,
    predictions,
    audits,
    results,
    performance,
    providerHealth,
    loadingData,
    loadingCalendar,
    selectedDate,
    setSelectedDate,
    todayParis,
    dayCounts,
    researchByFixture,
    researchSummary,
    dataError,
    lastLoadedAt,
    refreshAll,
    getIdToken,
  };

  return (
    <PlatformContext.Provider value={value}>{children}</PlatformContext.Provider>
  );
}

export function usePlatform() {
  const ctx = useContext(PlatformContext);
  if (!ctx) {
    throw new Error('usePlatform must be used within PlatformProvider');
  }
  return ctx;
}
