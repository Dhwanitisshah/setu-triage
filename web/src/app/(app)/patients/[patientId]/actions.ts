"use server";

// Server actions for the DPDP consent lifecycle and data rights on a single
// patient. Uses the RLS-active rsc client exclusively -- never the
// service-role client -- so every read/write here is still constrained by
// clinic-membership policies (see web/src/app/(app)/queue/actions.ts for the
// same convention).
//
// Consent withdrawal and erasure are different DPDP requests and must stay
// separate actions (docs/DPDP.md): withdrawal never deletes clinical data,
// it only stops future sharing. Erasure is the only action here that
// deletes anything, and it is irreversible.
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { buildErasurePlan } from "@/lib/dpdp/erasure";
import { buildPatientExport } from "@/lib/dpdp/export";
import { createSupabaseRscClient } from "@/lib/supabase/rsc";
import type { ShareLinkRow, TriageResultRow, VitalsRow } from "@/types/database";

type Supabase = Awaited<ReturnType<typeof createSupabaseRscClient>>;

export type WithdrawConsentResult =
  | { ok: true; revokedShareLinks: number }
  | { ok: false; error: string };

export async function withdrawConsent(patientId: string): Promise<WithdrawConsentResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "You must be signed in." };

  const supabase = await createSupabaseRscClient();

  const { data: patient, error: patientError } = await supabase
    .from("patients")
    .select("id, clinic_id, consent_withdrawn_at")
    .eq("id", patientId)
    .maybeSingle();

  if (patientError) return { ok: false, error: patientError.message };
  if (!patient) return { ok: false, error: "Patient not found." };
  if (patient.consent_withdrawn_at) return { ok: false, error: "Consent was already withdrawn." };

  const withdrawnAt = new Date().toISOString();
  const { error: updateError } = await supabase
    .from("patients")
    .update({ consent_withdrawn_at: withdrawnAt })
    .eq("id", patientId);

  if (updateError) return { ok: false, error: updateError.message };

  const { error: withdrawAuditError } = await supabase.from("audit_log").insert({
    clinic_id: patient.clinic_id,
    actor: user.id,
    action: "consent.withdraw",
    entity: "patients",
    entity_id: patientId,
    payload: { withdrawn_at: withdrawnAt },
  });

  if (withdrawAuditError) {
    await supabase.from("patients").update({ consent_withdrawn_at: null }).eq("id", patientId);
    return { ok: false, error: withdrawAuditError.message };
  }

  // share_links has no UPDATE (or SELECT) policy for authenticated at all
  // (0009_share_links_select_unworkable.sql, 0010_share_links_security_definer_writes.sql:
  // a bare UPDATE would silently affect zero rows without one). This single
  // SECURITY DEFINER call atomically revokes every unused, unrevoked
  // share_link across the patient's visits and returns exactly which rows
  // it revoked -- no prior read, no per-row update. "Unused" means used_at
  // is null -- a link that was already opened has already done its
  // disclosure, so revoking it now would not undo that access. Its audit
  // trail (share_link.view) is left untouched: withdrawal must never
  // rewrite or delete prior audit history.
  const { data: revokedLinks, error: revokeError } = await supabase.rpc("revoke_patient_share_links", {
    p_patient_id: patientId,
  });

  if (revokeError) return { ok: false, error: revokeError.message };

  let revokedCount = 0;
  for (const link of revokedLinks ?? []) {
    const { error: revokeAuditError } = await supabase.from("audit_log").insert({
      clinic_id: patient.clinic_id,
      actor: user.id,
      action: "share_link.revoke",
      entity: "share_links",
      entity_id: link.id,
      payload: { reason: "consent_withdrawn", visit_id: link.visit_id, revoked_at: link.revoked_at },
    });

    if (revokeAuditError) return { ok: false, error: revokeAuditError.message };
    revokedCount++;
  }

  revalidatePath(`/patients/${patientId}`);
  return { ok: true, revokedShareLinks: revokedCount };
}

export type RequestErasureResult = { ok: true } | { ok: false; error: string };

export async function requestErasure(patientId: string): Promise<RequestErasureResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "You must be signed in." };

  const supabase = await createSupabaseRscClient();

  const { data: patient, error: patientError } = await supabase
    .from("patients")
    .select("id, clinic_id, erasure_requested_at")
    .eq("id", patientId)
    .maybeSingle();

  if (patientError) return { ok: false, error: patientError.message };
  if (!patient) return { ok: false, error: "Patient not found." };
  if (patient.erasure_requested_at) {
    return { ok: false, error: "Erasure was already requested for this patient." };
  }

  const requestedAt = new Date().toISOString();
  const { error: updateError } = await supabase
    .from("patients")
    .update({ erasure_requested_at: requestedAt })
    .eq("id", patientId);

  if (updateError) return { ok: false, error: updateError.message };

  const { error: auditError } = await supabase.from("audit_log").insert({
    clinic_id: patient.clinic_id,
    actor: user.id,
    action: "patient.erasure_request",
    entity: "patients",
    entity_id: patientId,
    payload: { requested_at: requestedAt },
  });

  if (auditError) {
    await supabase.from("patients").update({ erasure_requested_at: null }).eq("id", patientId);
    return { ok: false, error: auditError.message };
  }

  revalidatePath(`/patients/${patientId}`);
  return { ok: true };
}

async function countRows(
  supabase: Supabase,
  table: "vitals" | "triage_results",
  visitIds: string[],
): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  if (visitIds.length === 0) return { ok: true, count: 0 };
  const { count, error } = await supabase
    .from(table)
    .select("id", { count: "exact", head: true })
    .in("visit_id", visitIds);
  if (error) return { ok: false, error: error.message };
  return { ok: true, count: count ?? 0 };
}

export type ErasePatientResult = { ok: true } | { ok: false; error: string };

export async function erasePatient(
  patientId: string,
  confirmedName: string,
): Promise<ErasePatientResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "You must be signed in." };

  const supabase = await createSupabaseRscClient();

  const { data: patient, error: patientError } = await supabase
    .from("patients")
    .select("id, clinic_id, full_name")
    .eq("id", patientId)
    .maybeSingle();

  if (patientError) return { ok: false, error: patientError.message };
  if (!patient) return { ok: false, error: "Patient not found." };

  if (confirmedName.trim() !== patient.full_name) {
    return {
      ok: false,
      error: "Typed name does not match the patient's name exactly. Erasure was not performed.",
    };
  }

  const { data: visits, error: visitsError } = await supabase
    .from("visits")
    .select("id")
    .eq("patient_id", patientId);

  if (visitsError) return { ok: false, error: visitsError.message };
  const visitIds = (visits ?? []).map((v) => v.id);

  // share_links has no policy for authenticated beyond INSERT
  // (0009_share_links_select_unworkable.sql, 0010_share_links_security_definer_writes.sql),
  // so a plain count against the table would return zero regardless of how
  // many links actually exist. get_patient_share_links() is the SECURITY
  // DEFINER accessor that sees the full history instead.
  const [shareLinksRes, vitalsCount, triageResultsCount] = await Promise.all([
    supabase.rpc("get_patient_share_links", { p_patient_id: patientId }),
    countRows(supabase, "vitals", visitIds),
    countRows(supabase, "triage_results", visitIds),
  ]);
  if (shareLinksRes.error) return { ok: false, error: shareLinksRes.error.message };
  const shareLinksCount = shareLinksRes.data?.length ?? 0;
  for (const result of [vitalsCount, triageResultsCount]) {
    if (!result.ok) return { ok: false, error: result.error };
  }

  // 1. Audit BEFORE deleting anything -- the audit entry must survive the
  // data it describes. If this insert fails, abort before touching any
  // clinical row.
  const { error: beginAuditError } = await supabase.from("audit_log").insert({
    clinic_id: patient.clinic_id,
    actor: user.id,
    action: "patient.erasure_begin",
    entity: "patients",
    entity_id: patientId,
    payload: {
      visit_count: visitIds.length,
      share_links_count: shareLinksCount,
      vitals_count: vitalsCount.ok ? vitalsCount.count : 0,
      triage_results_count: triageResultsCount.ok ? triageResultsCount.count : 0,
    },
  });

  if (beginAuditError) return { ok: false, error: beginAuditError.message };

  // 2. Execute the ordered deletes (web/src/lib/dpdp/erasure.ts): children
  // of a visit before the visit, every visit before the patient. share_links
  // has no delete policy for authenticated at all (a bare delete would
  // silently affect zero rows -- see the migrations cited above), so that
  // one step goes through delete_patient_share_links() instead of a table
  // delete; every other table still uses the ordinary RLS-active delete.
  const plan = buildErasurePlan(patientId, visitIds);
  for (const op of plan) {
    if (op.ids.length === 0) continue;

    if (op.table === "share_links") {
      const { error: shareLinksDeleteError } = await supabase.rpc("delete_patient_share_links", {
        p_patient_id: patientId,
      });
      if (shareLinksDeleteError) {
        return {
          ok: false,
          error: `Erasure failed partway through, at table "share_links": ${shareLinksDeleteError.message}`,
        };
      }
      continue;
    }

    const { error: deleteError } = await supabase.from(op.table).delete().in(op.column, op.ids);

    if (deleteError) {
      // Rows already deleted are NOT restored: the begin-audit row above
      // already recorded what was going to be removed, and a partial
      // erasure is safer to leave in place (and investigate) than to
      // resurrect deleted clinical data -- which erasure itself renders
      // pointless to attempt anyway.
      return {
        ok: false,
        error: `Erasure failed partway through, at table "${op.table}": ${deleteError.message}`,
      };
    }
  }

  // 3. No patient row survives to set erased_at on -- this audit_log row IS
  // the tombstone. audit_log is append-only with no delete policy for any
  // role (supabase/migrations/0001_init.sql), so it outlives the erasure it
  // describes by design.
  const { error: completeAuditError } = await supabase.from("audit_log").insert({
    clinic_id: patient.clinic_id,
    actor: user.id,
    action: "patient.erasure_complete",
    entity: "patients",
    entity_id: patientId,
    payload: { visit_count: visitIds.length },
  });

  if (completeAuditError) return { ok: false, error: completeAuditError.message };

  revalidatePath(`/patients/${patientId}`);
  return { ok: true };
}

export type ExportPatientDataResult = { ok: true; json: string } | { ok: false; error: string };

export async function exportPatientData(patientId: string): Promise<ExportPatientDataResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "You must be signed in." };

  const supabase = await createSupabaseRscClient();

  const { data: patient, error: patientError } = await supabase
    .from("patients")
    .select("*")
    .eq("id", patientId)
    .maybeSingle();

  if (patientError) return { ok: false, error: patientError.message };
  if (!patient) return { ok: false, error: "Patient not found." };

  const { data: visits, error: visitsError } = await supabase
    .from("visits")
    .select("*")
    .eq("patient_id", patientId);

  if (visitsError) return { ok: false, error: visitsError.message };
  const visitIds = (visits ?? []).map((v) => v.id);

  // share_links_select only exposes still-live (unused, unrevoked) rows
  // (0008_dpdp_consent_lifecycle.sql) -- a right-to-access export must
  // include the patient's full share-link history, used and revoked links
  // included, so this goes through get_patient_share_links() rather than a
  // bare table select.
  const [vitalsRes, triageRes, shareLinksRes] =
    visitIds.length > 0
      ? await Promise.all([
          supabase.from("vitals").select("*").in("visit_id", visitIds),
          supabase.from("triage_results").select("*").in("visit_id", visitIds),
          supabase.rpc("get_patient_share_links", { p_patient_id: patientId }),
        ])
      : [
          { data: [] as VitalsRow[], error: null },
          { data: [] as TriageResultRow[], error: null },
          { data: [] as ShareLinkRow[], error: null },
        ];

  if (vitalsRes.error) return { ok: false, error: vitalsRes.error.message };
  if (triageRes.error) return { ok: false, error: triageRes.error.message };
  if (shareLinksRes.error) return { ok: false, error: shareLinksRes.error.message };

  const vitals = vitalsRes.data ?? [];
  const triageResults = triageRes.data ?? [];
  const shareLinks = shareLinksRes.data ?? [];

  const entityIds = [
    patientId,
    ...visitIds,
    ...triageResults.map((t) => t.id),
    ...shareLinks.map((s) => s.id),
  ];

  const { data: auditRows, error: auditError } = await supabase
    .from("audit_log")
    .select("*")
    .in("entity_id", entityIds);

  if (auditError) return { ok: false, error: auditError.message };

  const exportedAt = new Date().toISOString();
  const payload = buildPatientExport({
    patient,
    visits: visits ?? [],
    vitals,
    triageResults,
    shareLinks,
    auditLog: auditRows ?? [],
    exportedAt,
  });

  const { error: exportAuditError } = await supabase.from("audit_log").insert({
    clinic_id: patient.clinic_id,
    actor: user.id,
    action: "patient.export",
    entity: "patients",
    entity_id: patientId,
    payload: {
      exported_at: exportedAt,
      record_counts: {
        visits: visitIds.length,
        vitals: vitals.length,
        triage_results: triageResults.length,
        share_links: shareLinks.length,
        audit_log: (auditRows ?? []).length,
      },
    },
  });

  if (exportAuditError) return { ok: false, error: exportAuditError.message };

  return { ok: true, json: JSON.stringify(payload, null, 2) };
}
