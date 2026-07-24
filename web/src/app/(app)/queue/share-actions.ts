"use server";

// Server action for creating a doctor share link from a queue row. Uses
// the RLS-active rsc client exclusively -- never the service-role client
// -- so an operator can only ever create a share link for a visit in
// their own clinic (see web/src/app/(app)/queue/actions.ts and
// web/src/app/(app)/intake/actions.ts for the same convention).
//
// The raw token is generated here, handed back to the caller once in the
// returned URL, and never stored or logged again -- only its SHA-256 hash
// is persisted (web/src/lib/share/token.ts).
import { headers } from "next/headers";
import { getCurrentUser } from "@/lib/auth";
import { clampExpiryMinutes, DEFAULT_EXPIRY_MINUTES, generateToken, hashToken } from "@/lib/share/token";
import { createSupabaseRscClient } from "@/lib/supabase/rsc";

export type CreateShareLinkResult =
  | { ok: true; url: string; expiresAt: string }
  | { ok: false; error: string };

async function resolveOrigin(): Promise<string> {
  const h = await headers();
  const proto = h.get("x-forwarded-proto") ?? "https";
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (!host) throw new Error("Could not resolve the request host.");
  return `${proto}://${host}`;
}

export async function createShareLink(
  visitId: string,
  expiryMinutes: number = DEFAULT_EXPIRY_MINUTES,
): Promise<CreateShareLinkResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "You must be signed in." };

  const supabase = await createSupabaseRscClient();

  const { data: visit, error: visitError } = await supabase
    .from("visits")
    .select("id, clinic_id")
    .eq("id", visitId)
    .maybeSingle();

  if (visitError) return { ok: false, error: visitError.message };
  if (!visit) return { ok: false, error: "Visit not found." };

  const minutes = clampExpiryMinutes(expiryMinutes);
  const rawToken = generateToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + minutes * 60_000).toISOString();

  const { data: link, error: insertError } = await supabase
    .from("share_links")
    .insert({
      clinic_id: visit.clinic_id,
      visit_id: visit.id,
      token_hash: tokenHash,
      expires_at: expiresAt,
      created_by: user.id,
    })
    .select("id")
    .single();

  if (insertError || !link) {
    return { ok: false, error: insertError?.message ?? "Failed to create the share link." };
  }

  const { error: auditError } = await supabase.from("audit_log").insert({
    clinic_id: visit.clinic_id,
    actor: user.id,
    action: "share_link.create",
    entity: "share_links",
    entity_id: link.id,
    // Never the token: only the visit and the expiry it was created with.
    payload: { visit_id: visit.id, expires_at: expiresAt },
  });

  if (auditError) {
    await supabase.from("share_links").delete().eq("id", link.id);
    return { ok: false, error: auditError.message };
  }

  const origin = await resolveOrigin();
  return { ok: true, url: `${origin}/d/${rawToken}`, expiresAt };
}
