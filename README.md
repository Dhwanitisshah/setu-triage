# Setu

A DPDP-focused urgency triage companion for India's small and rural clinics.
Working prototype.

![Setu triage queue with patients grouped into red, yellow and green urgency bands](docs/images/queue.jpg)

_The live queue. All patients are fictional; bands and scores come from the rules engine._

## Current state

Intake → NEWS2 scoring → triage queue → doctor share link works end to end,
verified live. The AI clinical summary layer (Phase 8) is built and wired into
intake, but gated off (`AI_SUMMARY_ENABLED`) pending a data-processing
agreement with Groq. Summaries are stored with the triage result; no screen
displays them yet. See [docs/DPDP.md](docs/DPDP.md) and
[docs/AI_SUMMARY_PHASE8.md](docs/AI_SUMMARY_PHASE8.md). `tsc --noEmit` is
clean and the test suite passes (229 tests, 16 files) as of this writing.

## Running locally

You need Node.js 22.12+ or 24, the
[Supabase CLI](https://supabase.com/docs/guides/cli), and a Supabase project
used only for development. The seed script deletes and recreates its two test
clinics, so never point it at real patient data.

1. Install dependencies. The root install is needed by the scripts in `scripts/`.

   ```bash
   npm install
   cd web && npm install
   ```

2. From `web/`, copy the environment template, then fill in the Supabase URL,
   anon key and service-role key. Leave `AI_SUMMARY_ENABLED` empty.

   ```bash
   cp .env.example .env.local
   ```

   Add two passwords of your choice for the test operators:

   ```bash
   SEED_PASSWORD_A=...
   SEED_PASSWORD_B=...
   ```

3. From the repo root, apply the database migrations.

   ```bash
   supabase link --project-ref <your-project-ref>
   supabase db push
   ```

4. From `web/`, seed the test clinics and start the app. The seed script prints
   both operator passwords when it finishes.

   ```bash
   npm run db:seed
   npm run dev
   ```

5. Open <http://localhost:3000> and sign in as `operator-a@setu.test` with
   `SEED_PASSWORD_A`. Seeded patients start as "Not yet triaged"; add one
   through **New intake** to see it scored and placed in the queue.

### Checks

Run from `web/`:

```bash
npm run lint
npm run typecheck
npm test
npm run rls:check   # 32 clinic-isolation checks, run as each of the two test operators
```

## Structure

```
web/              Next.js 15 app (App Router, TypeScript, Tailwind, src/ dir, ESLint)
triage-service/   placeholder for the Phase 9 predictive model service
docs/             architecture stub, data model, NEWS2 reference, triage bands, DPDP compliance map
README.md         at root
```

## Phases

- [x] Phase 0 — Monorepo scaffolding: `web/`, `triage-service/` placeholder, `docs/`, root README.
- [x] Phase 1 — Supabase schema, RLS policies, typed client, seed data, smoke test script.
- [x] Phase 2 — Deterministic NEWS2 rules engine (`web/src/lib/triage/`).
- [x] Phase 2.5 — Made "unbanded" a representable state instead of forcing a band on patients NEWS2 doesn't cover.
- [x] Phase 3 — Supabase SSR auth, RLS verification, `security_invoker` fix on `v_queue`.
- [x] Phase 4 — Operator intake form wired to the rules engine.
- [x] Phase 4.5 — Partial NEWS2 scores treated as lower bounds: a partial red or yellow stands, a partial green is left unbanded for manual triage.
- [x] Phase 5 — Live triage queue with realtime updates, verified end to end in browser, plus app navigation.
- [x] Phase 6 — Doctor share links: single-use, expiring, service-role-only route; tokens stored only as SHA-256 hashes.
- [x] Phase 7 — DPDP consent lifecycle: consent withdrawal, two-step erasure, data export, share-link lockdown, append-only audit log.
- [x] Phase 8 — AI clinical summary layer (Groq): payload minimization, prompt-injection containment, post-decision `after()` generation; gated off behind `AI_SUMMARY_ENABLED` pending a Groq DPA.
- [ ] Phase 9 — Predictive model service in `triage-service/` (planned; see that directory's README).
- [ ] Phase 10 — Retention scheduling: run `purge_expired_share_links()` on a schedule instead of manually.
- [ ] Phase 11 — Remaining DPDP gaps: consent-form versioning, breach notification workflow, patient-facing self-service.

## Known limitations

- **AI summaries are not shown in the UI yet.** When enabled, they are generated
  and saved to `triage_results.ai_summary`, but no page renders them.
- **No signed DPA with Groq.** The AI summary layer stays disabled
  (`AI_SUMMARY_ENABLED=false`) for real patient data until one is in place.
- **Retention purge is unscheduled.** `purge_expired_share_links()` exists in
  the database but nothing calls it automatically; expired share links persist
  past their 30-day grace window unless run manually.
- **Share tokens appear in HTTP access logs by design.** Tokens are part of
  the `/d/[token]` URL path, so any reverse proxy or hosting provider access
  log will see them. Mitigated by short expiry and single-use, not eliminated.
- **DPDP actions are staff-performed only.** Consent withdrawal, export, and
  erasure are all done by clinic staff on the patient's behalf — there is no
  patient-facing login.
- **No consent-form versioning or breach-notification workflow yet.**

See [docs/DPDP.md](docs/DPDP.md) for the full compliance map, including which
of these gaps block real patient use versus which are accepted tradeoffs.
