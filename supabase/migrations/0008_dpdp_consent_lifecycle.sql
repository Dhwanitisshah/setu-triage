-- 0008_dpdp_consent_lifecycle.sql
-- Phase 7: consent lifecycle and DPDP data rights (docs/DPDP.md).

-- =========================================================================
-- patients: erasure lifecycle markers
-- =========================================================================
alter table patients
  add column erasure_requested_at timestamptz,
  add column erased_at timestamptz;

comment on column patients.erasure_requested_at is
  'DPDP right to erasure: set when the patient/caregiver has asked for their data to be permanently deleted, before the irreversible deletion itself runs. Lets staff see an erasure is pending on a still-intact record. Nullable: most patients never request erasure. Distinct from consent_withdrawn_at, which stops future sharing without deleting anything (docs/DPDP.md).';

comment on column patients.erased_at is
  'DPDP right to erasure: documents the obligation to record when erasure completed. In this schema it can never actually be observed non-null -- web/src/app/(app)/patients/[patientId]/actions.ts erasePatient() deletes the patient row itself as the last step (visits->patients and patients->clinics foreign keys RESTRICT rather than cascade, by design, so nothing else removes the row for us), so there is no surviving row to set this column on. Kept for schema documentation of the DPDP obligation; the actual tombstone is the audit_log "patient.erasure_complete" row, which outlives the patient by design since audit_log has no delete policy for any role.';

create index idx_patients_clinic_consent_withdrawn on patients (clinic_id, consent_withdrawn_at);

-- =========================================================================
-- v_queue -- recreated to flag rows whose patient has withdrawn consent.
-- A withdrawn consent does not make someone stop being a patient in the
-- waiting room (docs/DATA_MODEL.md), so the row must still appear; staff
-- just need to know consent was withdrawn. patient_id is also added so the
-- UI can link a queue row to the new patient detail/DPDP page -- previously
-- there was no way to navigate from a visit to its patient at all.
-- =========================================================================
drop view if exists v_queue;

create view v_queue as
select
  v.id as visit_id,
  v.clinic_id,
  p.id as patient_id,
  p.full_name,
  p.age,
  p.sex,
  v.chief_complaint,
  v.arrived_at,
  t.band,
  t.news2_score,
  t.is_partial_score,
  t.requires_manual_review,
  (t.id is not null) as triaged,
  (p.consent_withdrawn_at is not null) as consent_withdrawn
from visits v
join patients p on p.id = v.patient_id
left join lateral (
  select tr.id, tr.band, tr.news2_score, tr.is_partial_score, tr.requires_manual_review
  from triage_results tr
  where tr.visit_id = v.id
  order by tr.created_at desc
  limit 1
) t on true
where v.status = 'waiting'
order by
  case
    when t.band = 'red' then 0
    when t.id is not null and t.band is null then 1 -- unbanded: triaged, NEWS2 does not apply
    when t.band = 'yellow' then 2
    when t.band = 'green' then 3
    else 4 -- never triaged: no triage_results row exists yet
  end,
  v.arrived_at asc;

-- Views don't inherit security_invoker across drop/create -- must be set
-- again every time this view is recreated, or it silently reintroduces the
-- RLS bypass fixed in 0003_queue_security_invoker.sql.
alter view public.v_queue set (security_invoker = on);

-- =========================================================================
-- DELETE policies -- no table has ever had one (0001_init.sql only ever
-- granted select/insert/update). DPDP erasure is the first legitimate
-- reason a client needs to delete clinical rows at all, and every erasure
-- write must go through the same RLS-active client as every other server
-- action in this app (web/src/lib/dpdp/erasure.ts), not the service role.
-- Scoped identically to every other policy on these tables: a clinic
-- member can only ever delete rows belonging to their own clinic.
-- =========================================================================
create policy vitals_delete on vitals
  for delete to authenticated
  using (clinic_id in (select user_clinic_ids()));

create policy triage_results_delete on triage_results
  for delete to authenticated
  using (clinic_id in (select user_clinic_ids()));

create policy visits_delete on visits
  for delete to authenticated
  using (clinic_id in (select user_clinic_ids()));

create policy patients_delete on patients
  for delete to authenticated
  using (clinic_id in (select user_clinic_ids()));

-- =========================================================================
-- share_links: UPDATE policy -- 0007_share_link_insert_and_caveats.sql
-- deliberately added INSERT only, reasoning that a signed-in operator never
-- needed to read a share_links row back. Consent withdrawal changes that: a
-- withdrawal must revoke every still-live (unused, unrevoked) share_link
-- for the patient's visits, which requires updating those rows (to set
-- revoked_at).
--
-- This policy is deliberately narrower than "writable by the owning
-- clinic": the USING clause also requires used_at is null and revoked_at
-- is null. An operator can revoke a link that is still live, but can never
-- touch a link once it has been used or revoked, even within their own
-- clinic.
--
-- No matching SELECT policy is added here (an earlier version of this
-- migration added one scoped identically, and 0009_share_links_select_unworkable.sql
-- removes it again -- see that migration for why: any SELECT policy on
-- this table conflicts with revoking via UPDATE, since PostgreSQL/PostgREST
-- validate the row's POST-update state against the table's SELECT
-- policy even without an explicit RETURNING, and a policy requiring
-- `revoked_at is null` can never be satisfied by the very update that sets
-- it). share_links remains unreadable by any authenticated client via a
-- bare select, exactly as Phase 6 intended -- consent withdrawal, erasure's
-- pre-delete count, and the right-to-access export all read via
-- get_patient_share_links() below instead.
--
-- None of this changes the earlier reasoning about anonymous token
-- validation, which still bypasses RLS entirely via the service-role client
-- (web/src/app/d/[token]/route.ts) -- this policy only ever applies to
-- `authenticated`, never `anon`.
-- =========================================================================
create policy share_links_update on share_links
  for update to authenticated
  using (
    clinic_id in (select user_clinic_ids())
    and used_at is null
    and revoked_at is null
  )
  with check (clinic_id in (select user_clinic_ids()));

-- Deliberately NOT scoped to used_at/revoked_at like select/update above:
-- erasure must delete every share_link for the patient's visits regardless
-- of whether it was ever used, or DPDP erasure would leave used share-link
-- rows (still personal data) behind forever.
create policy share_links_delete on share_links
  for delete to authenticated
  using (clinic_id in (select user_clinic_ids()));

-- =========================================================================
-- get_patient_share_links -- narrow SECURITY DEFINER accessor for every
-- caller that needs a patient's full share_links history (used, unused,
-- and revoked alike), since share_links has no SELECT policy at all
-- (see the note above share_links_update, and 0009_share_links_select_unworkable.sql):
-- consent withdrawal's search for links to revoke (withdrawConsent()),
-- erasure's pre-delete count (erasePatient()), and the right-to-access
-- export (exportPatientData()), all in
-- web/src/app/(app)/patients/[patientId]/actions.ts. Bypasses RLS
-- internally, but performs the same clinic-membership check share_links'
-- own policies would, via user_clinic_ids() -- same pattern as
-- user_clinic_ids() itself. This is the ONLY read path to share_links for
-- any authenticated client.
-- =========================================================================
create or replace function public.get_patient_share_links(p_patient_id uuid)
returns setof share_links
language sql
stable
security definer
set search_path = public
as $$
  select sl.*
  from share_links sl
  join visits v on v.id = sl.visit_id
  where v.patient_id = p_patient_id
    and sl.clinic_id in (select user_clinic_ids())
$$;

grant execute on function public.get_patient_share_links(uuid) to authenticated;

-- =========================================================================
-- purge_expired_share_links -- retention (docs/DPDP.md). Removes
-- share_links rows 30 days after expiry, not at expiry itself, so a
-- recently-expired link's context (e.g. investigating an "expired" access
-- attempt) remains queryable for a short grace window. Deliberately NOT
-- scheduled via pg_cron here -- this function only defines the operation;
-- it must be invoked periodically (e.g. a daily ops job using the
-- service-role key) by something outside this migration. No grant to
-- `authenticated` or `anon` is added, so only the service role (or a
-- superuser) can call it -- this is retention housekeeping, not a
-- clinic-scoped user action. audit_log rows are never purged by this or
-- any function: audit_log has no delete policy for any role.
-- =========================================================================
create or replace function public.purge_expired_share_links()
returns bigint
language sql
security definer
set search_path = public
as $$
  with deleted as (
    delete from share_links
    where expires_at < now() - interval '30 days'
    returning id
  )
  select count(*) from deleted
$$;
