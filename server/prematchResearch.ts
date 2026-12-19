import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import type {
  AiGroundingSource,
  Fixture,
  GeminiEngineHealth,
  PrematchResearchDossier,
  PrematchResearchMovement,
  PrematchResearchSummary,
  ResearchExecutionLogEntry,
  ResearchInFlightEntry,
} from '../src/types/football';

const GEMINI_MODEL = 'gemini-helium';
const RESEARCH_FILE = path.resolve(process.cwd(), '.server-prematch-research.json');
const MAX_DOSSIERS = 250;
const MAX_EXECUTION_LOGS = 180;
const AUTO_REFRESH_INTERVAL_MS = 15 * 60 * 1000;
const MANUAL_COOLDOWN_MS = 90 * 1000;
const GEMINI_QUOTA_BACKOFF_MS = 5 * 60 * 1000;

interface ResearchStore {
  version: number;
  updatedAt: string;
  lastCycleAt: string | null;
  dossiers: Record<string, PrematchResearchDossier>;
  executionLogs: ResearchExecutionLogEntry[];
  geminiHealth: GeminiEngineHealth;
}

let storeCache: ResearchStore | null = null;
const inflightMap = new Map<string, Promise<PrematchResearchDossier>>();
const inflightDetails = new Map<string, ResearchInFlightEntry>();

function defaultGeminiHealth(): GeminiEngineHealth {
  const configured = Boolean(process.env.GEMINI_API_KEY?.trim());
  return {
    configured,
    model: `${GEMINI_MODEL} + google_search`,
    status: configured ? 'unknown' : 'missing_key',
    lastCheckedAt: null,
    lastHttpStatus: null,
    lastErrorMessage: configured
      ? null
      : 'Variable GEMINI_API_KEY absente côté serveur.',
    backoffUntil: null,
  };
}

function loadStore(): ResearchStore {
  if (storeCache) return storeCache;
  try {
    if (fs.existsSync(RESEARCH_FILE)) {
      const parsed = JSON.parse(
        fs.readFileSync(RESEARCH_FILE, 'utf8')
      ) as Partial<ResearchStore>;
      if (parsed && typeof parsed === 'object' && parsed.dossiers) {
        storeCache = {
          version: 1,
          updatedAt: parsed.updatedAt ?? new Date().toISOString(),
          lastCycleAt: parsed.lastCycleAt ?? null,
          dossiers: parsed.dossiers,
          executionLogs: Array.isArray(parsed.executionLogs)
            ? parsed.executionLogs.slice(0, MAX_EXECUTION_LOGS)
            : [],
          geminiHealth: {
            ...defaultGeminiHealth(),
            ...(parsed.geminiHealth ?? {}),
            configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
          },
        };
        return storeCache;
      }
    }
  } catch {
    // Recreate clean store if file is unreadable
  }
  storeCache = {
    version: 1,
    updatedAt: new Date().toISOString(),
    lastCycleAt: null,
    dossiers: {},
    executionLogs: [],
    geminiHealth: defaultGeminiHealth(),
  };
  return storeCache;
}

function persistStore(store: ResearchStore): void {
  try {
    const keys = Object.keys(store.dossiers);
    if (keys.length > MAX_DOSSIERS) {
      const sorted = keys
        .map((k) => store.dossiers[k])
        .sort((a, b) => a.lastRefreshedAt.localeCompare(b.lastRefreshedAt));
      for (let i = 0; i < sorted.length - MAX_DOSSIERS; i++) {
        delete store.dossiers[sorted[i].fixtureId];
      }
    }
    if (store.executionLogs.length > MAX_EXECUTION_LOGS) {
      store.executionLogs = store.executionLogs.slice(0, MAX_EXECUTION_LOGS);
    }
    store.updatedAt = new Date().toISOString();
    fs.writeFileSync(RESEARCH_FILE, JSON.stringify(store, null, 2), 'utf8');
  } catch {
    // Non-fatal in read-only environments
  }
}

export function recordResearchLog(
  entry: Omit<ResearchExecutionLogEntry, 'id' | 'timestamp'>
): ResearchExecutionLogEntry {
  const store = loadStore();
  const full: ResearchExecutionLogEntry = {
    id: `rlog-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    ...entry,
    message: entry.message.slice(0, 480),
    ...(entry.query ? { query: entry.query.slice(0, 320) } : {}),
  };
  store.executionLogs.unshift(full);
  if (store.executionLogs.length > MAX_EXECUTION_LOGS) {
    store.executionLogs.length = MAX_EXECUTION_LOGS;
  }
  persistStore(store);
  return full;
}

export function getAdminResearchConsoleState() {
  const store = loadStore();
  return {
    executionLogs: store.executionLogs.slice(0, MAX_EXECUTION_LOGS),
    inFlight: Array.from(inflightDetails.values()),
    geminiHealth: {
      ...store.geminiHealth,
      configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    },
  };
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function extractCitations(interaction: unknown): AiGroundingSource[] {
  const raw = interaction as {
    steps?: Array<{
      type?: string;
      content?: Array<{
        type?: string;
        annotations?: Array<{
          type?: string;
          url?: string;
          title?: string;
        }>;
      }>;
    }>;
  };

  const byUrl = new Map<string, AiGroundingSource>();
  for (const step of raw.steps ?? []) {
    if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann.type === 'url_citation' && ann.url && !byUrl.has(ann.url)) {
              byUrl.set(ann.url, {
                url: ann.url,
                title: ann.title,
              });
            }
          }
        }
      }
    }
  }
  return Array.from(byUrl.values()).slice(0, 12);
}

function extractOutputText(interaction: unknown): string {
  const raw = interaction as {
    output_text?: string;
    outputs?: Array<{ type?: string; text?: string }>;
  };
  return (
    raw.output_text ??
    raw.outputs?.find((o) => typeof o.text === 'string')?.text ??
    ''
  ).trim();
}

export function getPrematchDossier(fixtureId: string): PrematchResearchDossier | null {
  const store = loadStore();
  return store.dossiers[fixtureId] ?? null;
}

export function markResearchCycleCompleted(): void {
  const store = loadStore();
  store.lastCycleAt = new Date().toISOString();
  persistStore(store);
}

export function buildBaselineDossier(
  fixture: Fixture,
  espnNews: string[] = [],
  espnOddsSummary: string[] = []
): PrematchResearchDossier {
  const nowIso = new Date().toISOString();
  const nextIso = new Date(Date.now() + AUTO_REFRESH_INTERVAL_MS).toISOString();
  const movements: PrematchResearchMovement[] = [];

  for (const headline of espnNews.slice(0, 3)) {
    movements.push({
      timestamp: nowIso,
      headline: headline.slice(0, 220),
      category: 'actualité',
      sourceTitle: 'Flux officiel ESPN',
    });
  }
  for (const line of espnOddsSummary.slice(0, 2)) {
    movements.push({
      timestamp: nowIso,
      headline: `Ligne marché détectée : ${line}`,
      category: 'marché',
      sourceTitle: 'Flux officiel ESPN',
    });
  }
  if (movements.length === 0) {
    movements.push({
      timestamp: nowIso,
      headline:
        'Dossier ouvert en veille 24/7 : surveillance des conférences de presse, blessures et tendances publiques.',
      category: 'veille',
    });
  }

  return {
    fixtureId: fixture.id,
    dateKey: fixture.dateKey,
    homeTeamName: fixture.homeTeamName,
    awayTeamName: fixture.awayTeamName,
    competitionName: fixture.competitionName,
    status: 'surveillance',
    scanCount: 0,
    lastRefreshedAt: nowIso,
    nextRefreshAt: nextIso,
    sourcesCheckedCount: 0,
    sources: [],
    clubNewsSummary:
      espnNews.length > 0
        ? espnNews.slice(0, 3).join(' · ')
        : "Aucune dépêche de dernière minute encore publiée sur le flux ESPN. La veille continue jusqu'au jour J.",
    injuriesAndAbsences:
      "Surveillance en cours des groupes convoqués et des joueurs incertains. Mise à jour automatique avant le coup d'envoi.",
    controversiesWatch:
      'Aucune polémique confirmée détectée à ce stade.',
    publicConsensusSummary:
      espnOddsSummary.length > 0
        ? `Premiers repères de marché relevés : ${espnOddsSummary.join(' ; ')}. Aucun verdict final avant le jour J.`
        : "Recoupement en cours sur les sites d'analyse publics. Le verdict final reste verrouillé jusqu'au jour J.",
    marketMovementLines: espnOddsSummary,
    movements: movements.slice(0, 10),
    modelUsed: 'veille-espn',
  };
}

export interface RefreshResearchInput {
  fixture: Fixture;
  espnNews?: string[];
  espnOddsSummary?: string[];
  espnDurationMs?: number;
  espnHttpStatus?: number;
  force?: boolean;
  bypassCooldown?: boolean;
  forceGemini?: boolean;
}

/**
 * Runs a real-time grounded web research scan for an upcoming match.
 * Strictly gathers facts (news, injuries, controversies, public source mentions, market lines)
 * and NEVER emits a final prediction or betting verdict before D-day.
 */
export async function refreshPrematchResearch({
  fixture,
  espnNews = [],
  espnOddsSummary = [],
  espnDurationMs,
  espnHttpStatus,
  force = false,
  bypassCooldown = false,
  forceGemini = false,
}: RefreshResearchInput): Promise<PrematchResearchDossier> {
  const store = loadStore();
  const existing = store.dossiers[fixture.id];
  const nowMs = Date.now();
  const matchLabel = `${fixture.homeTeamName} vs ${fixture.awayTeamName}`;

  if (existing && existing.scanCount > 0 && !bypassCooldown) {
    const lastMs = new Date(existing.lastRefreshedAt).getTime();
    const minWait = force ? MANUAL_COOLDOWN_MS : AUTO_REFRESH_INTERVAL_MS;
    if (nowMs - lastMs < minWait) {
      return existing;
    }
  }

  const inflight = inflightMap.get(fixture.id);
  if (inflight) return inflight;

  inflightDetails.set(fixture.id, {
    fixtureId: fixture.id,
    matchLabel,
    dateKey: fixture.dateKey,
    stage: 'Lecture flux ESPN officiel...',
    startedAt: new Date().toISOString(),
  });

  const task = (async (): Promise<PrematchResearchDossier> => {
    const nowIso = new Date().toISOString();
    const nextIso = new Date(Date.now() + AUTO_REFRESH_INTERVAL_MS).toISOString();
    const ai = getGeminiClient();

    recordResearchLog({
      fixtureId: fixture.id,
      matchLabel,
      dateKey: fixture.dateKey,
      stage: 'espn_fetch',
      engine: 'site.web.api.espn.com',
      status: espnHttpStatus && espnHttpStatus >= 400 ? 'error' : 'ok',
      durationMs: espnDurationMs,
      httpStatus: espnHttpStatus ?? 200,
      message: `ESPN officiel : ${espnNews.length} dépêche(s) club, ${espnOddsSummary.length} ligne(s) marché DraftKings reçue(s).`,
    });

    let sources: AiGroundingSource[] = existing?.sources ?? [];
    let clubNewsSummary =
      espnNews.length > 0
        ? espnNews.slice(0, 4).join(' · ')
        : existing?.clubNewsSummary ??
          "Aucune annonce officielle confirmée pour l'instant. Veille active.";
    let injuriesAndAbsences =
      existing?.injuriesAndAbsences ??
      'Surveillance des blessures, suspensions et retours en cours.';
    let controversiesWatch =
      existing?.controversiesWatch ??
      'Aucune polémique confirmée détectée à ce stade.';
    let publicConsensusSummary =
      espnOddsSummary.length > 0
        ? `Repères marché observés : ${espnOddsSummary.join(' ; ')}.`
        : existing?.publicConsensusSummary ??
          "Collecte des analyses publiques en cours jusqu'au jour J.";
    let sourceMentions: PrematchResearchDossier['sourceMentions'] =
      existing?.sourceMentions;
    let modelUsed = 'veille-espn';
    let scanIncrement = 1;
    const newMovements: PrematchResearchMovement[] = [];

    const currentBackoffMs = store.geminiHealth.backoffUntil
      ? new Date(store.geminiHealth.backoffUntil).getTime()
      : 0;
    const isGeminiBackedOff = !forceGemini && currentBackoffMs > Date.now();

    if (ai && !isGeminiBackedOff) {
      const searchStartMs = Date.now();
      const shortQuery = `${fixture.homeTeamName} vs ${fixture.awayTeamName} ${fixture.competitionName} ${fixture.dateKey} actualités blessures conférence presse`;
      inflightDetails.set(fixture.id, {
        fixtureId: fixture.id,
        matchLabel,
        dateKey: fixture.dateKey,
        stage: 'Recherche web Gemini + Google Search...',
        startedAt: nowIso,
      });
      try {
        // Step 1: Live Google Search grounding across news, clubs, injuries & public preview sites
        const searchPrompt = [
          `Fais une veille d'avant-match factuelle et en temps réel pour : ${fixture.homeTeamName} vs ${fixture.awayTeamName} (${fixture.competitionName}, date prévue : ${fixture.dateKey}).`,
          `NE DONNE AUCUN PRONOSTIC FINAL, AUCUN SCORE PRÉDIT, AUCUNE PROBABILITÉ INVENTÉE.`,
          `Recherche uniquement des FAITS récents vérifiés :`,
          `1. Dernières annonces officielles dans les deux clubs (conférence de presse, entraîneur, groupe convoqué, fatigue calendrier).`,
          `2. Joueurs clés blessés, suspendus, incertains ou de retour.`,
          `3. Polémiques, tensions internes ou rumeurs crédibles récentes autour des deux clubs.`,
          `4. Ce que disent les médias et sites d'avant-match publics trouvés : combien de sources citées évoquent plutôt ${fixture.homeTeamName}, le nul, ou ${fixture.awayTeamName} (si non trouvable, dis-le honnêtement sans inventer).`,
          espnNews.length > 0
            ? `Dépêches ESPN déjà relevées : ${espnNews.slice(0, 4).join(' | ')}`
            : '',
          espnOddsSummary.length > 0
            ? `Repères marché ESPN : ${espnOddsSummary.join(' | ')}`
            : '',
        ]
          .filter(Boolean)
          .join('\n');

        const searchInteraction = await ai.interactions.create({
          model: GEMINI_MODEL,
          input: searchPrompt,
          tools: [{ type: 'google_search' }],
          store: false,
        });

        const groundedText = extractOutputText(searchInteraction).slice(0, 4500);
        const foundSources = extractCitations(searchInteraction);
        recordResearchLog({
          fixtureId: fixture.id,
          matchLabel,
          dateKey: fixture.dateKey,
          stage: 'gemini_search',
          engine: `${GEMINI_MODEL} + google_search`,
          status: 'ok',
          durationMs: Date.now() - searchStartMs,
          httpStatus: 200,
          sourcesFound: foundSources.length,
          query: shortQuery,
          message: `Google Search Grounding réussi : ${foundSources.length} source(s) web vérifiée(s) trouvée(s).`,
        });

        const healthStore = loadStore();
        healthStore.geminiHealth = {
          configured: true,
          model: `${GEMINI_MODEL} + google_search`,
          status: 'ok',
          lastCheckedAt: new Date().toISOString(),
          lastHttpStatus: 200,
          lastErrorMessage: null,
          backoffUntil: null,
        };
        persistStore(healthStore);

        if (foundSources.length > 0) {
          const merged = new Map<string, AiGroundingSource>();
          for (const s of [...foundSources, ...sources]) {
            if (!merged.has(s.url)) merged.set(s.url, s);
          }
          sources = Array.from(merged.values()).slice(0, 14);
        }

        // Step 2: Structure factual dossier WITHOUT generating any prediction or verdict
        const structStartMs = Date.now();
        inflightDetails.set(fixture.id, {
          fixtureId: fixture.id,
          matchLabel,
          dateKey: fixture.dateKey,
          stage: 'Structuration factuelle du dossier...',
          startedAt: nowIso,
        });
        const structPrompt = [
          `À partir UNIQUEMENT des faits vérifiés ci-dessous pour ${fixture.homeTeamName} vs ${fixture.awayTeamName}, remplis le JSON de veille pré-match.`,
          `INTERDICTION ABSOLUE de donner un verdict final, un pari conseillé ou d'inventer des chiffres/votes.`,
          `Pour sourceMentions, compte UNIQUEMENT les articles/sources réellement présents ci-dessous qui mentionnent une tendance claire (0 si aucune mention explicite).`,
          `DONNÉES DE VEILLE (${foundSources.length} source(s) web trouvée(s)) :`,
          groundedText || 'Aucune donnée web récente retournée.',
        ].join('\n\n');

        const structInteraction = await ai.interactions.create({
          model: GEMINI_MODEL,
          input: structPrompt,
          system_instruction:
            "Tu es un veilleur sportif factuel pour FOOTBALL INTELLIGENT EXPERT ANALYSE. Avant le jour J, tu ne publies JAMAIS de verdict ni de prédiction. Tu résumes uniquement les faits vérifiés, blessures, polémiques et tendances détectées dans les sources publiques en français.",
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                clubNewsSummary: {
                  type: 'string',
                  description: 'Synthèse factuelle des dernières annonces des deux clubs.',
                },
                injuriesAndAbsences: {
                  type: 'string',
                  description: 'Joueurs clés blessés, suspendus ou incertains confirmés.',
                },
                controversiesWatch: {
                  type: 'string',
                  description: 'Polémiques ou tensions confirmées (ou indiquer aucune polémique confirmée).',
                },
                publicConsensusSummary: {
                  type: 'string',
                  description: 'Ce que relèvent les sources publiques consultées, sans inventer de pourcentages.',
                },
                homeMentions: {
                  type: 'integer',
                  description: 'Nombre de sources réellement trouvées penchant vers l équipe domicile (0 si indéterminé).',
                },
                drawMentions: {
                  type: 'integer',
                  description: 'Nombre de sources réellement trouvées évoquant un match nul / équilibré (0 si indéterminé).',
                },
                awayMentions: {
                  type: 'integer',
                  description: 'Nombre de sources réellement trouvées penchant vers l équipe extérieure (0 si indéterminé).',
                },
                mentionsNote: {
                  type: 'string',
                  description: 'Précision honnête sur la portée de ce comptage.',
                },
                movementHeadline: {
                  type: 'string',
                  description: 'Une phrase courte résumant le principal fait ou mouvement détecté lors de ce rafraîchissement.',
                },
                movementCategory: {
                  type: 'string',
                  enum: ['actualité', 'effectif', 'polémique', 'marché', 'consensus', 'veille'],
                },
              },
              required: [
                'clubNewsSummary',
                'injuriesAndAbsences',
                'controversiesWatch',
                'publicConsensusSummary',
                'homeMentions',
                'drawMentions',
                'awayMentions',
                'mentionsNote',
                'movementHeadline',
                'movementCategory',
              ],
            },
          },
        });

        const rawJson = extractOutputText(structInteraction);
        if (rawJson) {
          const parsed = JSON.parse(rawJson) as {
            clubNewsSummary: string;
            injuriesAndAbsences: string;
            controversiesWatch: string;
            publicConsensusSummary: string;
            homeMentions: number;
            drawMentions: number;
            awayMentions: number;
            mentionsNote: string;
            movementHeadline: string;
            movementCategory: PrematchResearchMovement['category'];
          };
          clubNewsSummary = parsed.clubNewsSummary.slice(0, 1800);
          injuriesAndAbsences = parsed.injuriesAndAbsences.slice(0, 1400);
          controversiesWatch = parsed.controversiesWatch.slice(0, 1200);
          publicConsensusSummary = parsed.publicConsensusSummary.slice(0, 1600);
          sourceMentions = {
            homeCount: Math.max(0, Math.min(30, Math.round(parsed.homeMentions || 0))),
            drawCount: Math.max(0, Math.min(30, Math.round(parsed.drawMentions || 0))),
            awayCount: Math.max(0, Math.min(30, Math.round(parsed.awayMentions || 0))),
            note: (parsed.mentionsNote || 'Comptage basé uniquement sur les sources web retrouvées.').slice(0, 320),
          };
          newMovements.push({
            timestamp: nowIso,
            headline: parsed.movementHeadline.slice(0, 260),
            category: parsed.movementCategory || 'veille',
            sourceTitle: foundSources[0]?.title,
            sourceUrl: foundSources[0]?.url,
          });
          recordResearchLog({
            fixtureId: fixture.id,
            matchLabel,
            dateKey: fixture.dateKey,
            stage: 'gemini_structure',
            engine: GEMINI_MODEL,
            status: 'ok',
            durationMs: Date.now() - structStartMs,
            httpStatus: 200,
            sourcesFound: foundSources.length,
            message: `Synthèse factuelle structurée : ${parsed.movementHeadline.slice(0, 160)}`,
          });
        }
        modelUsed = `${GEMINI_MODEL} + google_search`;
      } catch (err) {
        const errObj = err as { status?: number; message?: string };
        const statusCode =
          typeof errObj?.status === 'number'
            ? errObj.status
            : /429|quota/i.test(String(errObj?.message || ''))
              ? 429
              : 502;
        const isQuota = statusCode === 429;
        const cleanMsg = isQuota
          ? 'Quota API Gemini dépassé (HTTP 429) — bascule transparente sur la veille officielle ESPN en attendant la réinitialisation du quota.'
          : `Erreur Gemini Google Search (HTTP ${statusCode}) : ${(errObj?.message || 'inconnue').slice(0, 180)}`;

        const healthStore = loadStore();
        healthStore.geminiHealth = {
          configured: true,
          model: `${GEMINI_MODEL} + google_search`,
          status: isQuota ? 'quota_exceeded' : 'error',
          lastCheckedAt: new Date().toISOString(),
          lastHttpStatus: statusCode,
          lastErrorMessage: cleanMsg,
          backoffUntil: isQuota
            ? new Date(Date.now() + GEMINI_QUOTA_BACKOFF_MS).toISOString()
            : null,
        };
        persistStore(healthStore);

        recordResearchLog({
          fixtureId: fixture.id,
          matchLabel,
          dateKey: fixture.dateKey,
          stage: 'gemini_search',
          engine: `${GEMINI_MODEL} + google_search`,
          status: 'error',
          durationMs: Date.now() - searchStartMs,
          httpStatus: statusCode,
          query: shortQuery,
          message: cleanMsg,
        });

        // Keep ESPN factual watch cleanly without fabricating Gemini output
        newMovements.push({
          timestamp: nowIso,
          headline: isQuota
            ? 'Veille officielle ESPN actualisée. Quota recherche web Gemini temporairement atteint (HTTP 429).'
            : 'Actualisation ESPN effectuée. Recherche web momentanément indisponible : nouvelle tentative planifiée.',
          category: 'veille',
        });
      }
    } else if (ai && isGeminiBackedOff) {
      recordResearchLog({
        fixtureId: fixture.id,
        matchLabel,
        dateKey: fixture.dateKey,
        stage: 'gemini_search',
        engine: `${GEMINI_MODEL} + google_search`,
        status: 'fallback',
        httpStatus: 429,
        message:
          'Gemini en pause automatique (quota 429 récent) : veille officielle ESPN mise à jour sans appel inutile.',
      });
      newMovements.push({
        timestamp: nowIso,
        headline:
          espnOddsSummary.length > 0
            ? `Veille ESPN actualisée (${espnOddsSummary[0]}). Gemini en attente de quota.`
            : 'Veille officielle ESPN actualisée (Gemini en attente de quota 429).',
        category: espnOddsSummary.length > 0 ? 'marché' : 'veille',
        sourceTitle: 'Flux officiel ESPN',
      });
    } else {
      scanIncrement = 1;
      recordResearchLog({
        fixtureId: fixture.id,
        matchLabel,
        dateKey: fixture.dateKey,
        stage: 'gemini_search',
        engine: `${GEMINI_MODEL} + google_search`,
        status: 'fallback',
        message:
          'GEMINI_API_KEY absente côté serveur : veille officielle ESPN seule active.',
      });
      newMovements.push({
        timestamp: nowIso,
        headline:
          espnOddsSummary.length > 0
            ? `Veille ESPN actualisée (${espnOddsSummary[0]}).`
            : 'Veille ESPN actualisée — surveillance active avant le jour J.',
        category: espnOddsSummary.length > 0 ? 'marché' : 'veille',
        sourceTitle: 'Flux officiel ESPN',
      });
    }

    // Track market line change if ESPN pickcenter changed since last scan
    const prevOdds = existing?.marketMovementLines ?? [];
    if (
      espnOddsSummary.length > 0 &&
      JSON.stringify(espnOddsSummary) !== JSON.stringify(prevOdds)
    ) {
      newMovements.unshift({
        timestamp: nowIso,
        headline: `Mouvement de ligne marché relevé : ${espnOddsSummary[0]}`,
        category: 'marché',
        sourceTitle: 'Flux officiel ESPN',
      });
      recordResearchLog({
        fixtureId: fixture.id,
        matchLabel,
        dateKey: fixture.dateKey,
        stage: 'market_change',
        engine: 'site.web.api.espn.com',
        status: 'ok',
        message: `Changement ligne marché détecté : ${espnOddsSummary[0]}`,
      });
    }

    const prevMovements = existing?.movements ?? [];
    const mergedMovements = [...newMovements, ...prevMovements]
      .filter((m, idx, arr) =>
        idx === arr.findIndex((other) => other.headline === m.headline)
      )
      .slice(0, 10);

    const dossier: PrematchResearchDossier = {
      fixtureId: fixture.id,
      dateKey: fixture.dateKey,
      homeTeamName: fixture.homeTeamName,
      awayTeamName: fixture.awayTeamName,
      competitionName: fixture.competitionName,
      status: 'actualisé',
      scanCount: (existing?.scanCount ?? 0) + scanIncrement,
      lastRefreshedAt: nowIso,
      nextRefreshAt: nextIso,
      sourcesCheckedCount: Math.max(sources.length, existing?.sourcesCheckedCount ?? 0),
      sources,
      clubNewsSummary,
      injuriesAndAbsences,
      controversiesWatch,
      publicConsensusSummary,
      marketMovementLines:
        espnOddsSummary.length > 0 ? espnOddsSummary : prevOdds,
      sourceMentions,
      movements: mergedMovements,
      modelUsed,
    };

    const currentStore = loadStore();
    currentStore.dossiers[fixture.id] = dossier;
    persistStore(currentStore);
    return dossier;
  })();

  inflightMap.set(fixture.id, task);
  try {
    return await task;
  } finally {
    inflightMap.delete(fixture.id);
    inflightDetails.delete(fixture.id);
  }
}

export function getPrematchResearchSummary(todayParis: string): PrematchResearchSummary {
  const store = loadStore();
  const upcoming = Object.values(store.dossiers).filter(
    (d) => d.dateKey > todayParis
  );

  const activeByDate: Record<string, number> = {};
  let totalScansCompleted = 0;
  let totalSourcesIndexed = 0;
  let totalMovementsLogged = 0;
  const allMovements: PrematchResearchSummary['recentMovements'] = [];

  for (const d of upcoming) {
    activeByDate[d.dateKey] = (activeByDate[d.dateKey] ?? 0) + 1;
    totalScansCompleted += d.scanCount;
    totalSourcesIndexed += d.sourcesCheckedCount;
    totalMovementsLogged += d.movements.length;
    for (const m of d.movements.slice(0, 2)) {
      allMovements.push({
        fixtureId: d.fixtureId,
        matchLabel: `${d.homeTeamName} vs ${d.awayTeamName}`,
        dateKey: d.dateKey,
        timestamp: m.timestamp,
        headline: m.headline,
        category: m.category,
      });
    }
  }

  allMovements.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  return {
    updatedAt: store.updatedAt,
    lastCycleAt: store.lastCycleAt,
    upcomingTrackedCount: upcoming.length,
    totalScansCompleted,
    totalSourcesIndexed,
    totalMovementsLogged,
    activeByDate,
    recentMovements: allMovements.slice(0, 8),
  };
}
