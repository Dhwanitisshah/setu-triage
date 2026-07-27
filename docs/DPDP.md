# DPDP compliance map

This maps each obligation under India's Digital Personal Data Protection Act
(DPDP) to the specific file, table, or policy in this codebase that
implements it. Where nothing is implemented yet, that is stated honestly
rather than papered over.

| Obligation | Implementation |
| --- | --- |
| **Consent** | `patients.consent_given_at` is set at intake ([`web/src/app/(app)/intake/actions.ts`](../web/src/app/(app)/intake/actions.ts)) and is `not null` — a patient record cannot exist without a consent timestamp. `patients.consent_withdrawn_at` records withdrawal ([`supabase/migrations/0001_init.sql`](../supabase/migrations/0001_init.sql)). Withdrawal is a first-class server action: [`withdrawConsent`](../web/src/app/(app)/patients/[patientId]/actions.ts) sets the timestamp, audits `consent.withdraw`, and revokes every unused share link for the patient's visits. |
| **Purpose limitation** | Every clinical table is scoped to `clinic_id` and gated by Row Level Security (`user_clinic_ids()`, [`0001_init.sql`](../supabase/migrations/0001_init.sql)) — a clinic can only read or write data for patients it registered, for the purpose (triage at that clinic) the data was collected for. Doctor share links ([`web/src/lib/share/`](../web/src/lib/share/)) are scoped to one visit, expire, and are single-use, limiting disclosure to the specific purpose of a remote clinical review. Clinical data collected at intake is additionally processed once, at intake, to generate a plain-language clinician-facing summary of the already-decided triage assessment ([`web/src/lib/summary/`](../web/src/lib/summary/), [`docs/AI_SUMMARY_PHASE8.md`](AI_SUMMARY_PHASE8.md)) — no other use is made of it. |
| **Data minimisation** | Intake only collects fields the triage rules engine actually consumes ([`web/src/lib/intake/schema.ts`](../web/src/lib/intake/schema.ts)); vitals columns are nullable rather than defaulted, so no fabricated data is ever stored to satisfy a schema constraint ([`docs/DATA_MODEL.md`](DATA_MODEL.md)). Share links persist only a token hash, never the raw token. The payload sent to the AI summary processor ([`buildSummaryPayload`](../web/src/lib/summary/payload.ts)) is minimized by construction and enforced by test, not review: it carries only `chief_complaint`, a coarse `age_band` (never exact age), the seven NEWS2 vitals, and the already-decided `news2_score`/`is_partial_score`/`triage_band`/`rules_triggered`. It never carries `full_name`, any row id, `clinic_id`, exact age, or any contact field — no direct identifier is transmitted. Full contract: [`docs/AI_SUMMARY_PHASE8.md`](AI_SUMMARY_PHASE8.md) §2. |
| **Right to access** | [`exportPatientData`](../web/src/app/(app)/patients/[patientId]/actions.ts) produces a JSON export of everything held about one patient — demographics, visits, vitals, triage results, share links, and the audit trail concerning them (built by the pure [`web/src/lib/dpdp/export.ts`](../web/src/lib/dpdp/export.ts)) — downloadable from the patient view. The export itself is audited (`patient.export`). |
| **Right to erasure** | Two-step, irreversible flow on the patient page: `requestErasure` flags `patients.erasure_requested_at` ([`0008_dpdp_consent_lifecycle.sql`](../supabase/migrations/0008_dpdp_consent_lifecycle.sql)); `erasePatient` requires the operator to type the patient's exact name, writes `patient.erasure_begin` (with a count of what will be removed) *before* deleting anything, executes the ordered deletes from the pure [`web/src/lib/dpdp/erasure.ts`](../web/src/lib/dpdp/erasure.ts) (share_links, vitals, triage_results — children of visits — before visits, visits before the patient), then writes `patient.erasure_complete`. There is no patient row left to mark `erased_at` on; the `audit_log` row is the tombstone. Erasure is a separate action from consent withdrawal and never runs implicitly as a side effect of withdrawal. |
| **Retention** | `purge_expired_share_links()` ([`0008_dpdp_consent_lifecycle.sql`](../supabase/migrations/0008_dpdp_consent_lifecycle.sql)) deletes `share_links` rows more than 30 days past `expires_at`. It is **not** scheduled via `pg_cron` — it must be invoked periodically (e.g. a daily job using the service-role key) outside this codebase. `audit_log` rows are never purged by any process; the table has no delete policy for any role. Setu stores only the text Groq returns, in `triage_results.ai_summary` ([`0011_ai_summary.sql`](../supabase/migrations/0011_ai_summary.sql)) — it is deleted by the same DPDP erasure flow as the rest of the row. Groq's retention of the *request* (the payload sent to it) is governed by Groq's own terms, not Setu's; see the honest gap below. |
| **Security safeguards** | Row Level Security on every table, scoped by clinic membership ([`0001_init.sql`](../supabase/migrations/0001_init.sql), extended in [`0008_dpdp_consent_lifecycle.sql`](../supabase/migrations/0008_dpdp_consent_lifecycle.sql) with delete policies and share_links select/update). `security_invoker` is enforced on every view and structurally checked by `views_missing_security_invoker()` / `scripts/rls-check.ts`, so a view can never silently bypass RLS. Share tokens are stored only as SHA-256 hashes. `GROQ_API_KEY` is a server-only environment variable, read via a static `process.env.GROQ_API_KEY` access ([`web/src/lib/summary/generate.ts`](../web/src/lib/summary/generate.ts)) — never exposed to the client, never logged. |
| **Accountability** | `audit_log` is append-only — insert-only RLS, no update or delete policy for any role — and records every consent, sharing, and erasure event with actor, action, entity, and payload ([`0001_init.sql`](../supabase/migrations/0001_init.sql)). AI summary generation is audited the same way: `summary.generated` or `summary.generation_failed` ([`web/src/lib/summary/run.ts`](../web/src/lib/summary/run.ts)), recording only that generation happened and a categorical outcome/reason — never the summary text, the patient-reported complaint, or any raw API response body. |
| **Third-party processors / cross-border transfer** | Groq (a third-party inference provider, infrastructure outside India) is a sub-processor of clinical data for the sole purpose of generating the plain-language summary above. What crosses that boundary is exactly the minimized payload described under Data minimisation — no direct identifier. This is the only third-party processor in the system; every other table and code path is Setu/Supabase-only. See the honest gap immediately below for what is *not* yet in place around this relationship. |

## Not yet implemented (honest gaps)

- **No signed Data Processing Agreement with Groq.** The AI summary layer
  ([`docs/AI_SUMMARY_PHASE8.md`](AI_SUMMARY_PHASE8.md)) sends the minimized
  payload described above to Groq's API under Groq's default terms of
  service — there is no negotiated DPA, no contractual commitment on data
  retention or deletion timelines, and no contractual guarantee that
  request data is excluded from model training beyond whatever Groq's
  standard terms provide (not independently verified here). This is
  unresolved, not merely undocumented.
  **Operational consequence: real patient data must not be processed
  through this path until it is resolved.** The feature is gated behind
  the `AI_SUMMARY_ENABLED` environment flag specifically so it can be
  exercised end-to-end against synthetic seed patients — proving the
  pipeline, the payload contract, and the prompt-injection containment
  work — without that meaning it is cleared for a real clinic's patients.
  Flipping this from "safe to demo" to "safe to use on real patients"
  requires a DPA (or equivalent contractual assurance) with Groq first.
- **No automated retention enforcement.** `purge_expired_share_links()` is
  defined but not scheduled; if nobody runs it, expired share links persist
  indefinitely past the 30-day grace window. There is no in-app reminder or
  monitoring for this.
- **No consent-versioning or purpose text shown to the patient at intake.**
  `consent_given_at` records *that* consent was given, not *what* the
  patient was told or agreed to. There is no stored consent form/version.
- **No data breach notification workflow.** DPDP requires notifying the
  Data Protection Board and affected individuals on a breach; nothing in
  this codebase detects, tracks, or notifies breaches.
- **No mechanism for a patient to withdraw consent or request
  erasure/export themselves.** All DPDP actions on this page are performed
  by clinic staff on the patient's behalf, not by the patient directly
  (there is no patient-facing login).
- **Known limitation — raw share tokens in HTTP access logs.** The raw
  share-link token is part of the URL path (`/d/[token]`,
  [`web/src/app/d/[token]/route.ts`](../web/src/app/d/[token]/route.ts)),
  so it will appear in any HTTP access log (reverse proxy, hosting
  provider, browser history) even though the database never stores it in
  the clear. Mitigations already in place: tokens expire quickly (default
  30 minutes, capped at 4 hours — [`web/src/lib/share/token.ts`](../web/src/lib/share/token.ts))
  and are single-use (`used_at` is set on first successful view, and any
  subsequent attempt is rejected and audited as `share_link.rejected`).
  This does not eliminate the exposure, only bounds its window and impact.
