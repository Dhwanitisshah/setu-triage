-- 0011_ai_summary.sql
-- Phase 8: AI clinical summary columns on triage_results
-- (docs/AI_SUMMARY_PHASE8.md). No RLS changes: these are new columns on an
-- existing table already covered by triage_results' row-level select/
-- insert/update policies (0001_init.sql) -- Postgres RLS is row-scoped, not
-- column-scoped, so a clinic member who can already see/update a
-- triage_results row can see/update these columns too, same as
-- model_version and rationale before them.

alter table triage_results
  add column ai_summary text,
  add column ai_summary_status text not null default 'skipped'
    check (ai_summary_status in ('pending', 'ok', 'failed', 'skipped')),
  add column ai_generated_at timestamptz;

comment on column triage_results.ai_summary is
  'LLM-generated plain-language readback of this row''s band/rules_triggered, produced by web/src/lib/summary/generate.ts. Kept separate from rationale (the deterministic rules-derived explanation): the two have different trust levels, and rationale must stay available even when this is null or wrong. Never treat as authoritative -- the band and rules_triggered columns are always the source of truth.';

comment on column triage_results.ai_summary_status is
  'pending / ok / failed / skipped. Default ''skipped'' covers every row from before this feature and every row where AI summary generation is disabled -- no summary was ever attempted. ''pending'' is written by the intake action before scheduling the summary generation via Next.js after(), which runs post-response in the same invocation with no queue behind it. IMPORTANT: pending is NOT a liveness guarantee -- the platform can tear the invocation down after the response flushes but before after() finishes, leaving a row stuck at pending forever with no process ever coming back to it. Any reader (the doctor share-link view) must treat a stale pending (ai_generated_at still null, row older than ~2 minutes) identically to skipped/absent: render the deterministic assessment, never an indefinite "still coming" affordance. The terminal states are ok and failed; a row never transitions back to pending once it leaves that state (see web/src/lib/summary/staleness.ts).';

comment on column triage_results.ai_generated_at is
  'Set only when ai_summary_status transitions to ok. Used both for staleness detection (with created_at, lets a reader tell a permanently-stuck pending from one still legitimately in flight) and to detect a summary describing now-superseded vitals if the triage result is ever regenerated.';
