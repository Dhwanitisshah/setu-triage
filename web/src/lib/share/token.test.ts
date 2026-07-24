import { describe, expect, it } from "vitest";
import {
  clampExpiryMinutes,
  DEFAULT_EXPIRY_MINUTES,
  generateToken,
  hashToken,
  MAX_EXPIRY_MINUTES,
} from "./token";

describe("generateToken", () => {
  it("produces a base64url string with no padding or unsafe characters", () => {
    const token = generateToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(token).not.toContain("=");
  });

  it("never repeats across calls", () => {
    const tokens = new Set(Array.from({ length: 50 }, () => generateToken()));
    expect(tokens.size).toBe(50);
  });
});

describe("hashToken", () => {
  it("is deterministic for the same input", () => {
    const token = generateToken();
    expect(hashToken(token)).toBe(hashToken(token));
  });

  it("produces a 64-character lowercase hex string (SHA-256)", () => {
    expect(hashToken("anything")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("differs for different tokens", () => {
    expect(hashToken(generateToken())).not.toBe(hashToken(generateToken()));
  });

  it("never contains the raw token as a substring of its hash", () => {
    const token = generateToken();
    expect(hashToken(token)).not.toContain(token);
  });
});

describe("clampExpiryMinutes", () => {
  it("passes through values inside the allowed range", () => {
    expect(clampExpiryMinutes(45)).toBe(45);
  });

  it("clamps above the 4-hour maximum", () => {
    expect(clampExpiryMinutes(10000)).toBe(MAX_EXPIRY_MINUTES);
  });

  it("clamps at or below zero up to the 1-minute floor", () => {
    expect(clampExpiryMinutes(0)).toBe(1);
    expect(clampExpiryMinutes(-30)).toBe(1);
  });

  it("falls back to the default for non-finite input", () => {
    expect(clampExpiryMinutes(NaN)).toBe(DEFAULT_EXPIRY_MINUTES);
    expect(clampExpiryMinutes(Infinity)).toBe(DEFAULT_EXPIRY_MINUTES);
  });

  it("rounds fractional minutes", () => {
    expect(clampExpiryMinutes(30.6)).toBe(31);
  });
});
