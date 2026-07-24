import { describe, expect, it } from "vitest";
import { generateToken, hashToken } from "./token";
import { buildShareLinkAuditEntry } from "./audit";

describe("buildShareLinkAuditEntry", () => {
  it("stores the token hash, never a value that could be the raw token", () => {
    const rawToken = generateToken();
    const tokenHash = hashToken(rawToken);

    const entry = buildShareLinkAuditEntry({
      action: "share_link.rejected",
      tokenHash,
      clinicId: "11111111-1111-1111-1111-111111111111",
      shareLinkId: null,
      visitId: null,
      method: "GET",
      reason: "unknown",
    });

    expect(entry.payload.token_hash).toBe(tokenHash);
    expect(JSON.stringify(entry)).not.toContain(rawToken);
    // The hash is a fixed 64-char hex digest -- a raw base64url token
    // (43 chars, may contain '-'/'_') cannot pass through unnoticed as one.
    expect(entry.payload.token_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("carries clinic/entity/visit identifiers and the reason through untouched", () => {
    const entry = buildShareLinkAuditEntry({
      action: "share_link.view",
      tokenHash: "a".repeat(64),
      clinicId: "clinic-1",
      shareLinkId: "link-1",
      visitId: "visit-1",
      method: "POST",
      reason: "consumed",
    });

    expect(entry).toEqual({
      clinic_id: "clinic-1",
      actor: "anonymous",
      action: "share_link.view",
      entity: "share_links",
      entity_id: "link-1",
      payload: {
        token_hash: "a".repeat(64),
        visit_id: "visit-1",
        method: "POST",
        reason: "consumed",
      },
    });
  });
});
