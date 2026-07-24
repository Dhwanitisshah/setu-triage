-- 0007_share_link_insert_and_caveats.sql
-- Phase 6: doctor share links.

-- share_links has never had an authenticated policy (0001_init.sql):
-- validation intentionally bypasses RLS entirely via the service-role
-- client, since an unauthenticated visitor can never be evaluated against
-- a clinic-membership predicate. But *creating* a link is an ordinary
-- clinic-scoped write made by a signed-in operator from the queue -- it
-- should go through the same RLS-active client every other write in this
-- app uses, not the service role. Add an INSERT policy scoped to the
-- operator's own clinic; no SELECT/UPDATE/DELETE policy is added, so a
-- signed-in operator still can never read back a share_links row --
-- `.insert().select()` returns the newly inserted row via the INSERT
-- statement's own RETURNING clause, which is governed by the INSERT
-- policy's WITH CHECK, not a separate SELECT grant.
create policy share_links_insert on share_links
  for insert to authenticated
  with check (clinic_id in (select user_clinic_ids()));

-- The rules engine (web/src/lib/triage/rules-engine.ts) has computed
-- per-assessment caveats (paediatric, obstetric, spinal-cord-injury) since
-- Phase 2, but nothing in the schema captured them -- the same gap
-- 0005_queue_partial_score.sql closed for is_partial_score. The doctor
-- share-link record view (Phase 6) must show these caveats verbatim
-- alongside rules_triggered, so persist them.
alter table triage_results
  add column caveats jsonb not null default '[]'::jsonb;

comment on column triage_results.caveats is
  'Rules-engine caveats (e.g. "paediatric", "obstetric", "spinal-cord-injury") from web/src/lib/triage/rules-engine.ts TriageAssessment.caveats. Existing rows default to empty since no caveats column existed before this migration.';
