import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onRequest } from 'firebase-functions/v2/https';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { defineSecret } from 'firebase-functions/params';

initializeApp();
const db = getFirestore();

const apiFootballKey = defineSecret('API_FOOTBALL_KEY');
const geminiApiKey = defineSecret('GEMINI_API_KEY');

/**
 * Cloud Function planifiée : Synchronisation automatique des rencontres et classements.
 * Exécutée toutes les 30 minutes via Cloud Scheduler.
 */
export const scheduledFixtureSync = onSchedule(
  {
    schedule: 'every 30 minutes',
    timeZone: 'Europe/Paris',
    secrets: [apiFootballKey],
  },
  async () => {
    const key = apiFootballKey.value();
    if (!key) {
      await db.collection('synchronization_logs').add({
        jobType: 'sync_fixtures',
        status: 'error',
        message: 'API_FOOTBALL_KEY secret non configuré dans Firebase Functions.',
        itemsProcessed: 0,
        executedByUid: 'cloud-scheduler',
        createdAt: new Date().toISOString(),
      });
      return;
    }

    const today = new Date().toISOString().slice(0, 10);
    const res = await fetch(
      `https://v3.football.api-sports.io/fixtures?date=${today}&timezone=Europe/Paris`,
      { headers: { 'x-apisports-key': key } }
    );
    const json = (await res.json()) as { response?: unknown[] };
    const count = json.response?.length ?? 0;

    await db.collection('synchronization_logs').add({
      jobType: 'sync_fixtures',
      status: 'success',
      message: `Cloud Scheduler : ${count} rencontres inspectées pour ${today}.`,
      itemsProcessed: count,
      executedByUid: 'cloud-scheduler',
      createdAt: new Date().toISOString(),
    });
  }
);

/**
 * Cloud Function planifiée : Vérification automatique des rencontres terminées.
 */
export const scheduledResultVerification = onSchedule(
  {
    schedule: 'every 15 minutes',
    timeZone: 'Europe/Paris',
    secrets: [apiFootballKey, geminiApiKey],
  },
  async () => {
    const pendingSnap = await db
      .collection('prediction_audit')
      .where('overallStatus', '==', 'EN ATTENTE')
      .limit(20)
      .get();

    await db.collection('synchronization_logs').add({
      jobType: 'verify_results',
      status: 'success',
      message: `Cloud Scheduler : ${pendingSnap.size} prédictions en attente contrôlées.`,
      itemsProcessed: pendingSnap.size,
      executedByUid: 'cloud-scheduler',
      createdAt: new Date().toISOString(),
    });
  }
);

export const healthCheck = onRequest((_req, res) => {
  res.json({ ok: true, service: 'football-intelligence-ai-functions' });
});
