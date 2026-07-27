# DPDP compliance map

This maps each obligation under India's Digital Personal Data Protection Act
(DPDP) to the specific file, table, or policy in this codebase that
implements it. Where nothing is implemented yet, that is stated honestly
rather than papered over.

| Obligation | Implementation |
| --- | --- |
| **Consent** | `patients.consent_given_at` is set at intake ([`web/src/app/(app)/intake/actions.ts`](../web/src/app/(app)/intake/actions.ts)) and is `not null` — a patient record cannot exist without a consent timestamp. `patients.consent_withdrawn_at` records withdrawal ([`supabase/migrations/0001_init.sql`](../supabase/migrations/0001_init.sql)). Withdrawal is a first-class server action: [`withdrawConsent`](../web/src/app/(app)/patients/[patientId]/actions.ts) sets the timestamp, audits `consent.withdraw`, and revokes every unused share link for the patient's visits. |
| **Purpose limitation** | Every clinical table is scoped to `clinic_id` and gated by Row Level Security (`user_clinic_ids()`, [`0001_init.sql`](../supabase/migrations/0001_init.sql)) — a clinic can only read or write data for patients it registered, for the purpose (triage at that clinic) the data was collected for. Doctor share links ([`web/src/lib/share/`](../web/src/lib/share/)) are scoped to one visit, expire, and are single-use, limiting disclosure to the specific purpose of a remote clinical review. |
| **Data minimisation** | Intake only collects fields the triage rules engine actually consumes ([`web/src/lib/intake/schema.ts`](../web/src/lib/intake/schema.ts)); vitals columns are nullable rather than defaulted, so no fabricated data is ever stored to satisfy a schema constraint ([`docs/DATA_MODEL.md`](DATA_MODEL.md)). Share links persist only a token hash, never the raw token. |
| **Right to access** | [`exportPatientData`](../web/src/app/(app)/patients/[patientId]/actions.ts) produces a JSON export of everything held about one patient — demographics, visits, vitals, triage results, share links, and the audit trail concerning them (built by the pure [`web/src/lib/dpdp/export.ts`](../web/src/lib/dpdp/export.ts)) — downloadable from the patient view. The export itself is audited (`patient.export`). |
| **Right to erasure** | Two-step, irreversible flow on the patient page: `requestErasure` flags `patients.erasure_requested_at` ([`0008_dpdp_consent_lifecycle.sql`](../supabase/migrations/0008_dpdp_consent_lifecycle.sql)); `erasePatient` requires the operator to type the patient's exact name, writes `patient.erasure_begin` (with a count of what will be removed) *before* deleting anything, executes the ordered deletes from the pure [`web/src/lib/dpdp/erasure.ts`](../web/src/lib/dpdp/erasure.ts) (share_links, vitals, triage_results — children of visits — before visits, visits before the patient), then writes `patient.erasure_complete`. There is no patient row left to mark `erased_at` on; the `audit_log` row is the tombstone. Erasure is a separate action from consent withdrawal and never runs implicitly as a side effect of withdrawal. |
| **Retention** | `purge_expired_share_links()` ([`0008_dpdp_consent_lifecycle.sql`](../supabase/migrations/0008_dpdp_consent_lifecycle.sql)) deletes `share_links` rows more than 30 days past `expires_at`. It is **not** scheduled via `pg_cron` — it must be invoked periodically (e.g. a daily job using the service-role key) outside this codebase. `audit_log` rows are never purged by any process; the table has no delete policy for any role. |
| **Security safeguards** | Row Level Security on every table, scoped by clinic membership ([`0001_init.sql`](../supabase/migrations/0001_init.sql), extended in [`0008_dpdp_consent_lifecycle.sql`](../supabase/migrations/0008_dpdp_consent_lifecycle.sql) with delete policies and share_links select/update). `security_invoker` is enforced on every view and structurally checked by `views_missing_security_invoker()` / `scripts/rls-check.ts`, so a view can never silently bypass RLS. Share tokens are stored only as SHA-256 hashes. |
| **Accountability** | `audit_log` is append-only — insert-only RLS, no update or delete policy for any role — and records every consent, sharing, and erasure event with actor, action, entity, and payload ([`0001_init.sql`](../supabase/migrations/0001_init.sql)). |

## Not yet implemented (honest gaps)

- **No data processing agreement / sub-processor tracking.** If a future
  phase adds a third-party ML model (explicitly out of scope for this
  phase — no Groq, no ML), DPDP will require documenting that processor and
  the legal basis for sending patient data to it. Nothing here does that yet.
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
