import { describe, expect, it } from "vitest";
import { decideSummaryDisplay } from "./staleness";

const NOW = new Date("2026-07-27T10:00:00.000Z");

describe("decideSummaryDisplay", () => {
  it("shows the text when status is ok and text is present", () => {
    const result = decideSummaryDisplay({
      status: "ok",
      text: "A short summary.",
      generatedAt: "2026-07-27T09:59:00.000Z",
      createdAt: "2026-07-27T09:58:00.000Z",
      now: NOW,
    });
    expect(result).toEqual({ kind: "ready", text: "A short summary." });
  });

  it("treats an inconsistent ok row with no text as absent, never as ready or in_flight", () => {
    const result = decideSummaryDisplay({
      status: "ok",
      text: null,
      generatedAt: "2026-07-27T09:59:00.000Z",
      createdAt: "2026-07-27T09:58:00.000Z",
      now: NOW,
    });
    expect(result).toEqual({ kind: "absent" });
  });

  it("treats a fresh pending (< 2 minutes old, no generatedAt) as in_flight", () => {
    const result = decideSummaryDisplay({
      status: "pending",
      text: null,
      generatedAt: null,
      createdAt: "2026-07-27T09:59:00.000Z", // 1 minute ago
      now: NOW,
    });
    expect(result).toEqual({ kind: "in_flight" });
  });

  it("treats a pending exactly at the 2-minute boundary as absent, not in_flight", () => {
    const result = decideSummaryDisplay({
      status: "pending",
      text: null,
      generatedAt: null,
      createdAt: "2026-07-27T09:58:00.000Z", // exactly 2 minutes ago
      now: NOW,
    });
    expect(result).toEqual({ kind: "absent" });
  });

  it("treats a stale pending (> 2 minutes old, no generatedAt) as absent -- a dead after() invocation, not still coming", () => {
    const result = decideSummaryDisplay({
      status: "pending",
      text: null,
      generatedAt: null,
      createdAt: "2026-07-27T09:50:00.000Z", // 10 minutes ago
      now: NOW,
    });
    expect(result).toEqual({ kind: "absent" });
  });

  it("treats failed as absent", () => {
    const result = decideSummaryDisplay({
      status: "failed",
      text: null,
      generatedAt: null,
      createdAt: "2026-07-27T09:59:59.000Z",
      now: NOW,
    });
    expect(result).toEqual({ kind: "absent" });
  });

  it("treats skipped as absent", () => {
    const result = decideSummaryDisplay({
      status: "skipped",
      text: null,
      generatedAt: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      now: NOW,
    });
    expect(result).toEqual({ kind: "absent" });
  });
});
