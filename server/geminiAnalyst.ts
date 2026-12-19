import { GoogleGenAI } from '@google/genai';
import type { EngineOutput } from '../src/engine/poisson';
import type { AiAnalysis, AiGroundingSource, Fixture } from '../src/types/football';

const GEMINI_MODEL = 'gemini-helium';

export interface LiveMatchContext {
  homeRank?: number;
  awayRank?: number;
  homePoints?: number;
  awayPoints?: number;
  espnNews?: string[];
  espnOddsSummary?: string[];
  pastLessons?: string[];
  prematchNotes?: string[];
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY est absente côté serveur. Vérifiez la configuration des secrets.'
    );
  }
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
  return Array.from(byUrl.values()).slice(0, 10);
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

export async function generateMatchAiReport(
  fixture: Fixture,
  engine: EngineOutput,
  context: LiveMatchContext = {}
): Promise<AiAnalysis> {
  const ai = getGeminiClient();
  const matchDate = fixture.kickoffIso.slice(0, 10);

  // Step 1: Real-time web research via Google Search grounding
  let groundedSummary = '';
  let sources: AiGroundingSource[] = [];
  try {
    const searchPrompt = [
      `Recherche des informations récentes et vérifiées pour le match de football : ${fixture.homeTeamName} vs ${fixture.awayTeamName} (${fixture.competitionName}, date prévue : ${matchDate}).`,
      `Points précis à rechercher et synthétiser en français de façon factuelle et concise :`,
      `1. Consensus des bookmakers et des sites d'analyse sportive / pronostics (tendances, favori, over/under) si disponibles publiquement.`,
      `2. Dernières annonces officielles dans les deux clubs (conférence de presse, entraîneur, série, mercato ou tension interne).`,
      `3. Joueurs clés blessés, suspendus, incertains ou de retour.`,
      `4. Polémiques, rumeurs vérifiées ou facteurs extra-sportifs récents autour de l'une des deux équipes.`,
      `Règle absolue : si une information (polémique, cote exacte, blessure) n'est pas confirmée par une source récente, indique clairement "Aucune information confirmée" et n'invente JAMAIS rien.`,
    ].join('\n');

    const searchInteraction = await ai.interactions.create({
      model: GEMINI_MODEL,
      input: searchPrompt,
      tools: [{ type: 'google_search' }],
      store: false,
    });
    groundedSummary = extractOutputText(searchInteraction).slice(0, 4500);
    sources = extractCitations(searchInteraction);
  } catch {
    groundedSummary =
      "Recherche web en direct indisponible momentanément : l'analyse s'appuie uniquement sur les données statistiques ESPN et le moteur mathématique.";
  }

  // Step 2: Structured bookmaker-grade synthesis using Poisson stats + live web research + learning memory
  const statsPayload = {
    match: {
      competition: fixture.competitionName,
      round: fixture.round ?? '',
      kickoffIso: fixture.kickoffIso,
      homeTeam: fixture.homeTeamName,
      awayTeam: fixture.awayTeamName,
      venue: fixture.venue ?? '',
      homeRank: context.homeRank ?? null,
      awayRank: context.awayRank ?? null,
      homePoints: context.homePoints ?? null,
      awayPoints: context.awayPoints ?? null,
    },
    homeForm: {
      sampleSize: engine.homeForm.sampleSize,
      wins: engine.homeForm.wins,
      draws: engine.homeForm.draws,
      losses: engine.homeForm.losses,
      avgGoalsFor: engine.homeForm.avgGoalsFor,
      avgGoalsAgainst: engine.homeForm.avgGoalsAgainst,
      last5Codes: engine.homeForm.last5Codes,
    },
    awayForm: {
      sampleSize: engine.awayForm.sampleSize,
      wins: engine.awayForm.wins,
      draws: engine.awayForm.draws,
      losses: engine.awayForm.losses,
      avgGoalsFor: engine.awayForm.avgGoalsFor,
      avgGoalsAgainst: engine.awayForm.avgGoalsAgainst,
      last5Codes: engine.awayForm.last5Codes,
    },
    headToHead: {
      totalMatches: engine.h2h.totalMatches,
      homeWins: engine.h2h.homeWins,
      awayWins: engine.h2h.awayWins,
      draws: engine.h2h.draws,
      avgGoals: engine.h2h.avgGoals,
      trendSummary: engine.h2h.trendSummary,
    },
    indices: {
      dataReliability: engine.matchStats.dataReliability,
      homeAttackIndex: engine.matchStats.homeAttackIndex,
      homeDefenseIndex: engine.matchStats.homeDefenseIndex,
      awayAttackIndex: engine.matchStats.awayAttackIndex,
      awayDefenseIndex: engine.matchStats.awayDefenseIndex,
      restDaysHome: engine.matchStats.restDaysHome ?? null,
      restDaysAway: engine.matchStats.restDaysAway ?? null,
    },
    calculatedModel: {
      modelVersion: engine.prediction.modelVersion,
      expectedGoalsHome: engine.prediction.expectedGoalsHome,
      expectedGoalsAway: engine.prediction.expectedGoalsAway,
      probHome: engine.prediction.probHome,
      probDraw: engine.prediction.probDraw,
      probAway: engine.prediction.probAway,
      doubleChance: engine.prediction.doubleChance,
      drawNoBet: engine.prediction.drawNoBet,
      teamTotals: engine.prediction.teamTotals,
      overUnder: engine.prediction.overUnder,
      btts: engine.prediction.btts,
      indicativeScore: engine.prediction.indicativeScore,
      expertVerdict: engine.prediction.expertVerdict,
      calibrationApplied: engine.prediction.calibrationApplied ?? null,
    },
    espnLiveNews: context.espnNews ?? [],
    espnOdds: context.espnOddsSummary ?? [],
    prematchWatchDossier: context.prematchNotes ?? [],
    pastMemoryLessons: context.pastLessons ?? [],
  };

  const systemInstruction = [
    "Tu es un analyste expert bookmaker senior pour la plateforme FOOTBALL INTELLIGENT EXPERT ANALYSE.",
    "Ta mission est de produire une analyse de niveau professionnel, plus rigoureuse et lucide qu'une analyse humaine intuitive, tout en restant 100% honnête et vérifiable.",
    "RÈGLES STRICTES :",
    "1. Ne modifie JAMAIS les probabilités exactes calculées par le modèle mathématique de Poisson.",
    "2. Base ton consensus bookmakers, tes actualités/polémiques et les joueurs clés absents EXCLUSIVEMENT sur les données ESPN fournies et la recherche web en direct ci-dessous.",
    "3. N'invente JAMAIS une cote, une blessure, une polémique ou une annonce club non confirmée. Si aucune polémique ou info n'est confirmée, dis-le clairement.",
    "4. Intègre explicitement les leçons de la mémoire d'auto-apprentissage passée (pastMemoryLessons) pour éviter de répéter les erreurs du modèle.",
    "5. Ton verdict combiné doit privilégier une option à très faible risque (double chance, total de buts prudent, DNB ou but équipe) cohérente avec expertVerdict.",
    "6. Rédige en français clair, précis, structuré et professionnel. Rappelle qu'aucun résultat sportif n'est garanti.",
  ].join('\n');

  const prompt = [
    'DONNÉES STATISTIQUES ET MÉMOIRE DU MODÈLE :',
    JSON.stringify(statsPayload, null, 2),
    '',
    'SYNTHÈSE DE RECHERCHE WEB EN DIRECT (GOOGLE SEARCH) :',
    groundedSummary || 'Aucune source web retournée.',
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: GEMINI_MODEL,
    input: prompt,
    system_instruction: systemInstruction,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          matchPresentation: {
            type: 'string',
            description: 'Présentation du match, classement, enjeu et intensité selon la journée.',
          },
          formAnalysis: {
            type: 'string',
            description: 'Analyse de la forme récente et des dynamiques réelles des deux équipes.',
          },
          tacticalComparison: {
            type: 'string',
            description: 'Comparaison offensive/défensive, styles et indices de Poisson.',
          },
          h2hAnalysis: {
            type: 'string',
            description: 'Lecture nuancée des confrontations directes disponibles.',
          },
          bookmakerConsensus: {
            type: 'string',
            description: 'Synthèse honnête des tendances bookmakers / sites d analyse trouvés en ligne ou sur ESPN.',
          },
          clubNewsAndControversies: {
            type: 'string',
            description: 'Dernières annonces clubs, vestiaire, entraîneurs et polémiques éventuelles confirmées (sinon préciser aucune polémique confirmée).',
          },
          keyPlayersStatus: {
            type: 'string',
            description: 'Joueurs clés absents, blessés, suspendus ou déterminants confirmés (sinon préciser indisponible).',
          },
          combinableVerdict: {
            type: 'string',
            description: 'Verdict final Expert faible risque pour combiné, avec explication précise du choix et de ce qu il faut éviter.',
          },
          selfCritiqueNote: {
            type: 'string',
            description: 'Auto-critique : comment les erreurs/leçons passées du système influencent la prudence de cette analyse.',
          },
          favorableFactorsHome: {
            type: 'array',
            items: { type: 'string' },
            description: '2 à 4 facteurs favorables à domicile.',
          },
          favorableFactorsAway: {
            type: 'array',
            items: { type: 'string' },
            description: '2 à 4 facteurs favorables à l extérieur.',
          },
          uncertaintyFactors: {
            type: 'array',
            items: { type: 'string' },
            description: '2 à 4 risques ou facteurs d incertitude à surveiller.',
          },
          possibleScenarios: {
            type: 'array',
            items: { type: 'string' },
            description: '2 à 3 scénarios réalistes cohérents avec la matrice de Poisson.',
          },
          conclusion: {
            type: 'string',
            description: 'Conclusion synthétique Expert reprenant les chiffres clés.',
          },
        },
        required: [
          'matchPresentation',
          'formAnalysis',
          'tacticalComparison',
          'h2hAnalysis',
          'bookmakerConsensus',
          'clubNewsAndControversies',
          'keyPlayersStatus',
          'combinableVerdict',
          'selfCritiqueNote',
          'favorableFactorsHome',
          'favorableFactorsAway',
          'uncertaintyFactors',
          'possibleScenarios',
          'conclusion',
        ],
      },
    },
  });

  const rawText = extractOutputText(interaction);
  if (!rawText) {
    throw new Error('Réponse vide reçue depuis Gemini Interactions API.');
  }

  const parsed = JSON.parse(rawText) as {
    matchPresentation: string;
    formAnalysis: string;
    tacticalComparison: string;
    h2hAnalysis: string;
    bookmakerConsensus: string;
    clubNewsAndControversies: string;
    keyPlayersStatus: string;
    combinableVerdict: string;
    selfCritiqueNote: string;
    favorableFactorsHome: string[];
    favorableFactorsAway: string[];
    uncertaintyFactors: string[];
    possibleScenarios: string[];
    conclusion: string;
  };

  return {
    id: fixture.id,
    fixtureId: fixture.id,
    modelUsed: `${GEMINI_MODEL} + google_search`,
    matchPresentation: parsed.matchPresentation.slice(0, 2800),
    formAnalysis: parsed.formAnalysis.slice(0, 2800),
    tacticalComparison: parsed.tacticalComparison.slice(0, 2800),
    h2hAnalysis: parsed.h2hAnalysis.slice(0, 2800),
    bookmakerConsensus: parsed.bookmakerConsensus.slice(0, 2800),
    clubNewsAndControversies: parsed.clubNewsAndControversies.slice(0, 2800),
    keyPlayersStatus: parsed.keyPlayersStatus.slice(0, 2800),
    combinableVerdict: parsed.combinableVerdict.slice(0, 2800),
    selfCritiqueNote: parsed.selfCritiqueNote.slice(0, 2000),
    sources,
    favorableFactorsHome: (parsed.favorableFactorsHome ?? []).slice(0, 6),
    favorableFactorsAway: (parsed.favorableFactorsAway ?? []).slice(0, 6),
    uncertaintyFactors: (parsed.uncertaintyFactors ?? []).slice(0, 6),
    possibleScenarios: (parsed.possibleScenarios ?? []).slice(0, 5),
    conclusion: parsed.conclusion.slice(0, 2800),
    isPublic: true,
    generatedAt: new Date().toISOString(),
  };
}
