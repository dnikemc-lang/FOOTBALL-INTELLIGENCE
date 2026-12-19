# Security Specification — FOOTBALL INTELLIGENCE AI

## 1. Data Invariants
1. **Public Read Integrity**: Public visitors may read (`get` and `list`) only documents marked `isPublic == true` across public intelligence collections (`competitions`, `teams`, `fixtures`, `team_form`, `head_to_head`, `match_statistics`, `predictions`, `ai_analyses`, `results`, `prediction_audit`).
2. **Admin-Only Ingestion & Administration**: Only verified administrators (`isAdmin()`) with `request.auth.token.email_verified == true` may create or update `competitions`, `teams`, `fixtures`, `team_form`, `head_to_head`, `match_statistics`, `results`, `prediction_audit`, `system_settings`, and `synchronization_logs`.
3. **Prediction Immutability**: Once a document in `predictions` is created (`published`), it CANNOT be updated or deleted (`allow update: if false; allow delete: if false;`) to guarantee historical integrity and prevent retroactive score/probability tampering.
4. **No Client-Side API Secrets**: Private API-Football keys and `GEMINI_API_KEY` are never stored in `system_settings` or readable by clients; `system_settings` stores only masked previews (`maskedApiKey`) and boolean readiness (`apiConfigured`).
5. **Path ID & Payload Bounds**: Every document ID must satisfy `^[a-zA-Z0-9_\-]+$` and `<= 128` chars, and every string field has strict `.size()` bounds.

## 2. The "Dirty Dozen" Payloads (Adversarial Tests)
1. Unauthenticated write to `fixtures/1001` -> `PERMISSION_DENIED`.
2. Non-admin authenticated user attempting to create `predictions/pred_1001` -> `PERMISSION_DENIED`.
3. Admin user attempting to mutate `predictions/pred_1001` (`update` `probHome` after publication) -> `PERMISSION_DENIED`.
4. Admin user attempting to delete `predictions/pred_1001` -> `PERMISSION_DENIED`.
5. Non-admin authenticated user attempting to self-grant role in `admins/{uid}` (`role: "super_admin"`) -> `PERMISSION_DENIED`.
6. Unverified email spoof (`email: "dnikemc@gmail.com"`, `email_verified: false`) attempting admin read/write on `system_settings/main` -> `PERMISSION_DENIED`.
7. Public unauthenticated user attempting `list` on `synchronization_logs` -> `PERMISSION_DENIED`.
8. Public unauthenticated user attempting `get` on `system_settings/main` -> `PERMISSION_DENIED`.
9. Authenticated non-admin attempting `list` on `admins` -> `PERMISSION_DENIED`.
10. Admin attempting shadow-field injection (`extraShadowField: true`) on `competitions/39` -> `PERMISSION_DENIED`.
11. Admin attempting invalid document ID (`fixtures/bad$id!with/invalid`) -> `PERMISSION_DENIED`.
12. Admin attempting oversized string DoS (`name` > 200 chars) on `teams/33` -> `PERMISSION_DENIED`.
