// Public, unauthenticated doctor share-link route. Reached only via a URL
// an operator generated in web/src/app/(app)/queue/share-actions.ts and
// sent over WhatsApp/Signal/etc. Uses the SERVICE-ROLE client deliberately
// -- share_links has no client-safe RLS policy for reading it
// (supabase/migrations/0001_init.sql), so validation can only ever happen
// here, server-side, against the token hash.
//
// GET must be side-effect free: chat apps fetch this URL to build a link
// preview, and that fetch must not burn the single use or reveal patient
// data in a thumbnail. Only POST (the button on the GET page) consumes the
// link. See lib/share/validate.ts for the reason classification and
// lib/share/page.ts for why every rejection reason renders the identical
// response body.
import { buildShareLinkAuditEntry, type ShareLinkAuditReason } from "@/lib/share/audit";
import { renderLandingPage, renderRecordPage, renderRejectionPage } from "@/lib/share/page";
import type { RecordViewInput } from "@/lib/share/record-view";
import { hashToken } from "@/lib/share/token";
import { classifyShareLink } from "@/lib/share/validate";
import { supabaseAdmin } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const SHARE_LINK_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "Content-Type": "text/html; charset=utf-8",
};

function htmlResponse(body: string, status = 200): Response {
  return new Response(body, { status, headers: SHARE_LINK_HEADERS });
}

type ShareLinkRow = {
  id: string;
  clinic_id: string;
  visit_id: string;
  expires_at: string;
  used_at: string | null;
  revoked_at: string | null;
};

async function loadShareLink(tokenHash: string): Promise<ShareLinkRow | null> {
  const { data } = await supabaseAdmin
    .from("share_links")
    .select("id, clinic_id, visit_id, expires_at, used_at, revoked_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();
  return data ?? null;
}

async function writeAudit(params: {
  action: "share_link.view" | "share_link.rejected";
  tokenHash: string;
  link: ShareLinkRow | null;
  method: "GET" | "POST";
  reason: ShareLinkAuditReason;
}): Promise<void> {
  const entry = buildShareLinkAuditEntry({
    action: params.action,
    tokenHash: params.tokenHash,
    clinicId: params.link?.clinic_id ?? null,
    shareLinkId: params.link?.id ?? null,
    visitId: params.link?.visit_id ?? null,
    method: params.method,
    reason: params.reason,
  });
  await supabaseAdmin.from("audit_log").insert(entry);
}

async function loadRecordView(visitId: string): Promise<RecordViewInput | null> {
  const { data: visit } = await supabaseAdmin
    .from("visits")
    .select("chief_complaint, patient_id")
    .eq("id", visitId)
    .maybeSingle();
  if (!visit) return null;

  const { data: patient } = await supabaseAdmin
    .from("patients")
    .select("full_name, age, sex")
    .eq("id", visit.patient_id)
    .maybeSingle();
  if (!patient) return null;

  const { data: vitalsRow } = await supabaseAdmin
    .from("vitals")
    .select(
      "respiratory_rate, spo2, on_supplemental_oxygen, temperature_c, systolic_bp, pulse, consciousness",
    )
    .eq("visit_id", visitId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: triage } = await supabaseAdmin
    .from("triage_results")
    .select("band, news2_score, is_partial_score, rules_triggered, caveats, requires_manual_review")
    .eq("visit_id", visitId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return {
    patientName: patient.full_name,
    age: patient.age,
    sex: patient.sex,
    chiefComplaint: visit.chief_complaint,
    vitals: vitalsRow
      ? {
          respiratoryRate: vitalsRow.respiratory_rate,
          spo2: vitalsRow.spo2,
          onSupplementalOxygen: vitalsRow.on_supplemental_oxygen,
          temperatureC: vitalsRow.temperature_c === null ? null : Number(vitalsRow.temperature_c),
          systolicBp: vitalsRow.systolic_bp,
          pulse: vitalsRow.pulse,
          consciousness: vitalsRow.consciousness,
        }
      : null,
    band: triage?.band ?? null,
    isPartialScore: triage?.is_partial_score ?? false,
    news2Score: triage?.news2_score ?? null,
    rulesTriggered: (triage?.rules_triggered as string[] | undefined) ?? [],
    caveats: (triage?.caveats as string[] | undefined) ?? [],
    requiresManualReview: triage?.requires_manual_review ?? false,
  };
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
): Promise<Response> {
  const { token } = await params;
  const tokenHash = hashToken(token);
  const link = await loadShareLink(tokenHash);
  const status = classifyShareLink(link, new Date());

  if (!status.ok) {
    await writeAudit({ action: "share_link.rejected", tokenHash, link, method: "GET", reason: status.reason });
    return htmlResponse(renderRejectionPage());
  }

  const { data: clinic } = await supabaseAdmin
    .from("clinics")
    .select("name")
    .eq("id", link!.clinic_id)
    .maybeSingle();

  await writeAudit({ action: "share_link.view", tokenHash, link, method: "GET", reason: "preview" });
  return htmlResponse(renderLandingPage(clinic?.name ?? "Clinic"));
}

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
): Promise<Response> {
  const { token } = await params;
  const tokenHash = hashToken(token);
  const link = await loadShareLink(tokenHash);
  const status = classifyShareLink(link, new Date());

  if (!status.ok) {
    await writeAudit({ action: "share_link.rejected", tokenHash, link, method: "POST", reason: status.reason });
    return htmlResponse(renderRejectionPage());
  }

  // Conditional claim: the UPDATE only matches rows where used_at is still
  // null, so at most one of two simultaneous POSTs can affect a row. A
  // second, concurrent POST affects zero rows and is treated the same as
  // "already used" -- there is no separate check-then-set race window.
  const { data: claimed } = await supabaseAdmin
    .from("share_links")
    .update({ used_at: new Date().toISOString() })
    .eq("id", link!.id)
    .is("used_at", null)
    .select("id");

  if (!claimed || claimed.length === 0) {
    await writeAudit({ action: "share_link.rejected", tokenHash, link, method: "POST", reason: "used" });
    return htmlResponse(renderRejectionPage());
  }

  const record = await loadRecordView(link!.visit_id);
  if (!record) {
    await writeAudit({ action: "share_link.rejected", tokenHash, link, method: "POST", reason: "unknown" });
    return htmlResponse(renderRejectionPage());
  }

  await writeAudit({ action: "share_link.view", tokenHash, link, method: "POST", reason: "consumed" });
  return htmlResponse(renderRecordPage(record));
}
