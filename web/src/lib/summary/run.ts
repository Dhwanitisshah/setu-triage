import "server-only";
// Orchestrates one AI summary generation, invoked from inside Next's
// after() (web/src/app/(app)/intake/actions.ts) once triage_results is
// already committed. docs/AI_SUMMARY_PHASE8.md §1 is the contract:
//
// - Own client: after() runs post-response, so this never reuses the RSC
//   client from the request that scheduled it -- it uses the service-role
//   client directly, the same way the public share-link route does.
// - Own containment: an unhandled throw in after() has nowhere to surface
//   (the operator already has their response), so the entire body is
//   wrapped and any failure resolves to ai_summary_status = 'failed' plus
//   an audit row, never an uncaught rejection.
// - One-way state machine: the only writes this function makes are the
//   terminal ones, 'ok' or 'failed'. It never writes 'pending' -- that is
//   written by the intake action itself, before after() is scheduled, so a
//   record viewed in the gap reads 'pending' honestly.
import { buildSummaryPayload } from "@/lib/summary/payload";
import { generateSummary, type SummaryFailureReason } from "@/lib/summary/generate";
import { supabaseAdmin } from "@/lib/supabase/server";

export type SummaryGenerationIds = {
  clinicId: string;
  patientId: string;
  visitId: string;
  triageResultId: string;
};

async function markFailed(ids: SummaryGenerationIds, reason: SummaryFailureReason | "missing_row"): Promise<void> {
  try {
    await supabaseAdmin
      .from("triage_results")
      .update({ ai_summary_status: "failed" })
      .eq("id", ids.triageResultId);

    await supabaseAdmin.from("audit_log").insert({
      clinic_id: ids.clinicId,
      actor: "system",
      action: "summary.generation_failed",
      entity: "triage_results",
      entity_id: ids.triageResultId,
      // Categorical reason only -- never the raw payload/complaint/response
      // body, which could contain patient-reported text.
      payload: { reason },
    });
  } catch {
    // Best-effort: even the failure write must not throw back into after().
  }
}

export async function generateAndStoreSummary(ids: SummaryGenerationIds): Promise<void> {
  try {
    const [{ data: patient }, { data: visit }, { data: vitals }, { data: triageResult }] = await Promise.all([
      supabaseAdmin.from("patients").select("*").eq("id", ids.patientId).maybeSingle(),
      supabaseAdmin.from("visits").select("*").eq("id", ids.visitId).maybeSingle(),
      supabaseAdmin
        .from("vitals")
        .select("*")
        .eq("visit_id", ids.visitId)
        .order("recorded_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabaseAdmin.from("triage_results").select("*").eq("id", ids.triageResultId).maybeSingle(),
    ]);

    if (!patient || !visit || !triageResult) {
      await markFailed(ids, "missing_row");
      return;
    }

    const payload = buildSummaryPayload({ patient, visit, vitals: vitals ?? null, triageResult });
    const result = await generateSummary(payload);

    if (!result.ok) {
      await markFailed(ids, result.reason);
      return;
    }

    await supabaseAdmin
      .from("triage_results")
      .update({
        ai_summary: result.text,
        ai_summary_status: "ok",
        ai_generated_at: new Date().toISOString(),
        model_version: result.modelVersion,
      })
      .eq("id", ids.triageResultId);

    await supabaseAdmin.from("audit_log").insert({
      clinic_id: ids.clinicId,
      actor: "system",
      action: "summary.generated",
      entity: "triage_results",
      entity_id: ids.triageResultId,
      payload: { model_version: result.modelVersion },
    });
  } catch {
    // Anything unexpected -- a thrown error anywhere above -- still
    // resolves to the same terminal write. This function must never throw:
    // after() has no caller left to catch it. markFailed contains its own
    // failures, so nothing further to catch here.
    await markFailed(ids, "network_error");
  }
}
