// Pure builder for the audit_log row written on every /d/[token] access
// attempt (web/src/app/d/[token]/route.ts). Deliberately typed to accept
// only a token HASH -- there is no parameter here a caller could
// accidentally fill with the raw token, matching the rule in
// lib/share/token.ts that the raw token is never logged or persisted.

export type ShareLinkAuditAction = "share_link.view" | "share_link.rejected";

export type ShareLinkAuditReason =
  | "preview"
  | "consumed"
  | "unknown"
  | "revoked"
  | "used"
  | "expired";

export type ShareLinkAuditEntry = {
  clinic_id: string | null;
  actor: string;
  action: ShareLinkAuditAction;
  entity: "share_links";
  entity_id: string | null;
  payload: {
    token_hash: string;
    visit_id: string | null;
    method: "GET" | "POST";
    reason: ShareLinkAuditReason;
  };
};

export function buildShareLinkAuditEntry(params: {
  action: ShareLinkAuditAction;
  tokenHash: string;
  clinicId: string | null;
  shareLinkId: string | null;
  visitId: string | null;
  method: "GET" | "POST";
  reason: ShareLinkAuditReason;
}): ShareLinkAuditEntry {
  return {
    clinic_id: params.clinicId,
    actor: "anonymous",
    action: params.action,
    entity: "share_links",
    entity_id: params.shareLinkId,
    payload: {
      token_hash: params.tokenHash,
      visit_id: params.visitId,
      method: params.method,
      reason: params.reason,
    },
  };
}
