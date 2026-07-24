// Pure classification of a share_links row's validity. No I/O, no database
// coupling -- mirrors lib/triage/rules-engine.ts's separation between the
// pure decision and the I/O that feeds it (web/src/app/d/[token]/route.ts).
//
// The caller must render the SAME generic response for every failure
// reason (docs from the Phase 6 spec: expired/used/revoked/unknown must be
// byte-identical) -- this module exists to compute the reason for the
// audit log only, never for the response body.

export type ShareLinkRejectReason = "unknown" | "revoked" | "used" | "expired";

export type ShareLinkClassification =
  | { ok: true }
  | { ok: false; reason: ShareLinkRejectReason };

export type ShareLinkValidityInput = {
  expires_at: string;
  used_at: string | null;
  revoked_at: string | null;
} | null;

/**
 * Precedence when multiple conditions hold at once: revoked > used >
 * expired. An operator-revoked link should always report as revoked even
 * if it also happens to be expired or already used, since revocation is
 * the deliberate, most recent operator action.
 */
export function classifyShareLink(link: ShareLinkValidityInput, now: Date): ShareLinkClassification {
  if (link === null) return { ok: false, reason: "unknown" };
  if (link.revoked_at !== null) return { ok: false, reason: "revoked" };
  if (link.used_at !== null) return { ok: false, reason: "used" };
  if (new Date(link.expires_at).getTime() <= now.getTime()) return { ok: false, reason: "expired" };
  return { ok: true };
}
