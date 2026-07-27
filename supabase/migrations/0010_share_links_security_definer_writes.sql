-- 0010_share_links_security_definer_writes.sql
-- Corrects 0008_dpdp_consent_lifecycle.sql further: share_links_update and
-- share_links_delete looked correct (clinic-scoped, and for update, also
-- restricted to still-live rows) but are BOTH silently non-functional,
-- verified empirically against this project.
--
-- PostgREST's UPDATE and DELETE paths require the target role to have SOME
-- applicable SELECT policy on the table in order to identify which rows
-- exist to operate on at all. share_links has none (0009 removed the only
-- one, because it conflicted with revoking -- see that migration). Without
-- any SELECT policy, an authenticated UPDATE or DELETE against share_links
-- returns success (204, no error) but silently affects ZERO rows: it is
-- indistinguishable, from the client's point of view, from "nothing
-- matched," and the row is left completely unchanged. This is worse than
-- an error -- consent withdrawal would report success while revoking
-- nothing, and DPDP erasure would report success while leaving share_links
-- rows (personal data) behind forever.
--
-- The fix: drop both RLS policies and replace every write to share_links
-- with a SECURITY DEFINER function that performs its own clinic-ownership
-- check via user_clinic_ids(), then executes the UPDATE/DELETE with
-- RETURNING as the function owner -- bypassing RLS (and therefore this
-- whole class of RETURNING-vs-SELECT-policy interaction) entirely. This is
-- the same pattern as get_patient_share_links()
-- (0008_dpdp_consent_lifecycle.sql) and user_clinic_ids() itself
-- (0001_init.sql). share_links now has NO RLS policy for `authenticated`
-- beyond the original INSERT (0007_share_link_insert_and_caveats.sql) --
-- every other interaction goes through one of these three functions.
drop policy if exists share_links_update on share_links;
drop policy if exists share_links_delete on share_links;

-- =========================================================================
-- revoke_patient_share_links -- used by consent withdrawal
-- (web/src/app/(app)/patients/[patientId]/actions.ts withdrawConsent()).
-- Revokes every still-live (unused, unrevoked) share_link across all of a
-- patient's visits in a single statement and returns exactly which rows
-- were revoked, so the caller can write one audit_log entry per link
-- without a separate prior read.
-- =========================================================================
create or replace function public.revoke_patient_share_links(p_patient_id uuid)
returns setof share_links
language sql
security definer
set search_path = public
as $$
  update share_links sl
  set revoked_at = now()
  from visits v
  where v.id = sl.visit_id
    and v.patient_id = p_patient_id
    and sl.clinic_id in (select user_clinic_ids())
    and sl.used_at is null
    and sl.revoked_at is null
  returning sl.*
$$;

grant execute on function public.revoke_patient_share_links(uuid) to authenticated;

-- =========================================================================
-- delete_patient_share_links -- used by erasure
-- (web/src/app/(app)/patients/[patientId]/actions.ts erasePatient()).
-- Deletes every share_link for a patient's visits regardless of used or
-- revoked state -- unlike revoke_patient_share_links, erasure must remove
-- ALL of them, or a used/revoked link (still personal data) would survive
-- the patient it was created for.
-- =========================================================================
create or replace function public.delete_patient_share_links(p_patient_id uuid)
returns setof share_links
language sql
security definer
set search_path = public
as $$
  delete from share_links sl
  using visits v
  where v.id = sl.visit_id
    and v.patient_id = p_patient_id
    and sl.clinic_id in (select user_clinic_ids())
  returning sl.*
$$;

grant execute on function public.delete_patient_share_links(uuid) to authenticated;
