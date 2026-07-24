import { describe, expect, it } from "vitest";
import { classifyShareLink } from "./validate";

const now = new Date("2026-07-24T12:00:00Z");

function link(overrides: Partial<{ expires_at: string; used_at: string | null; revoked_at: string | null }> = {}) {
  return {
    expires_at: "2026-07-24T12:30:00Z",
    used_at: null,
    revoked_at: null,
    ...overrides,
  };
}

describe("classifyShareLink", () => {
  it("is unknown when no row was found", () => {
    expect(classifyShareLink(null, now)).toEqual({ ok: false, reason: "unknown" });
  });

  it("is ok for an unexpired, unused, unrevoked link", () => {
    expect(classifyShareLink(link(), now)).toEqual({ ok: true });
  });

  it("is expired once expires_at has passed", () => {
    expect(classifyShareLink(link({ expires_at: "2026-07-24T11:59:59Z" }), now)).toEqual({
      ok: false,
      reason: "expired",
    });
  });

  it("treats expires_at exactly equal to now as expired, not valid", () => {
    expect(classifyShareLink(link({ expires_at: now.toISOString() }), now)).toEqual({
      ok: false,
      reason: "expired",
    });
  });

  it("is used once used_at is set, even if not yet expired", () => {
    expect(classifyShareLink(link({ used_at: "2026-07-24T11:00:00Z" }), now)).toEqual({
      ok: false,
      reason: "used",
    });
  });

  it("is revoked once revoked_at is set, even if not yet expired or used", () => {
    expect(classifyShareLink(link({ revoked_at: "2026-07-24T11:00:00Z" }), now)).toEqual({
      ok: false,
      reason: "revoked",
    });
  });

  it("prefers revoked over used when both are set", () => {
    expect(
      classifyShareLink(
        link({ revoked_at: "2026-07-24T11:00:00Z", used_at: "2026-07-24T11:00:00Z" }),
        now,
      ),
    ).toEqual({ ok: false, reason: "revoked" });
  });

  it("prefers used over expired when both apply", () => {
    expect(
      classifyShareLink(
        link({ used_at: "2026-07-24T11:00:00Z", expires_at: "2026-07-24T10:00:00Z" }),
        now,
      ),
    ).toEqual({ ok: false, reason: "used" });
  });
});
