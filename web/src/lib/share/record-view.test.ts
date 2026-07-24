import { describe, expect, it } from "vitest";
import {
  formatAge,
  formatBandLabel,
  formatCaveat,
  formatChiefComplaint,
  formatConsciousness,
  formatOxygen,
  formatPulse,
  formatRespiratoryRate,
  formatSex,
  formatSpo2,
  formatSystolicBp,
  formatTemperature,
} from "./record-view";

describe("vital formatters render 'Not measured' for null, never 0 or a dash", () => {
  it("respiratory rate", () => {
    expect(formatRespiratoryRate(null)).toBe("Not measured");
    expect(formatRespiratoryRate(0)).toBe("0 breaths/min");
    expect(formatRespiratoryRate(18)).toBe("18 breaths/min");
  });

  it("spo2", () => {
    expect(formatSpo2(null)).toBe("Not measured");
    expect(formatSpo2(97)).toBe("97%");
  });

  it("oxygen is tri-state: null, true, false all render distinctly", () => {
    expect(formatOxygen(null)).toBe("Not measured");
    expect(formatOxygen(true)).toBe("On supplemental oxygen");
    expect(formatOxygen(false)).toBe("Room air");
  });

  it("temperature", () => {
    expect(formatTemperature(null)).toBe("Not measured");
    expect(formatTemperature(37.1)).toBe("37.1°C");
  });

  it("systolic bp", () => {
    expect(formatSystolicBp(null)).toBe("Not measured");
    expect(formatSystolicBp(90)).toBe("90 mmHg");
  });

  it("pulse", () => {
    expect(formatPulse(null)).toBe("Not measured");
    expect(formatPulse(80)).toBe("80 bpm");
  });

  it("consciousness", () => {
    expect(formatConsciousness(null)).toBe("Not measured");
    expect(formatConsciousness("alert")).toBe("Alert");
    expect(formatConsciousness("unresponsive")).toBe("Unresponsive");
  });
});

describe("demographic formatters render 'Not recorded' for null (distinct wording from vitals)", () => {
  it("age", () => {
    expect(formatAge(null)).toBe("Not recorded");
    expect(formatAge(40)).toBe("40y");
  });

  it("sex", () => {
    expect(formatSex(null)).toBe("Not recorded");
    expect(formatSex("female")).toBe("Female");
  });

  it("chief complaint", () => {
    expect(formatChiefComplaint(null)).toBe("Not recorded");
    expect(formatChiefComplaint("")).toBe("Not recorded");
    expect(formatChiefComplaint("Fever")).toBe("Fever");
  });
});

describe("band label reused from lib/queue/display -- must never diverge from the queue's rules", () => {
  it("null band renders as manual triage regardless of isPartialScore", () => {
    expect(formatBandLabel(null, true)).toBe("Needs manual triage");
    expect(formatBandLabel(null, false)).toBe("Needs manual triage");
  });

  it("a partial score renders as 'At least <band>'", () => {
    expect(formatBandLabel("yellow", true)).toBe("At least Yellow");
    expect(formatBandLabel("red", false)).toBe("Red");
  });
});

describe("formatCaveat", () => {
  it("maps known caveat codes to a readable sentence", () => {
    expect(formatCaveat("paediatric")).toContain("under 16");
    expect(formatCaveat("obstetric")).toContain("pregnant");
    expect(formatCaveat("spinal-cord-injury")).toContain("Spinal cord injury");
  });

  it("falls back to a de-hyphenated string for an unrecognized code", () => {
    expect(formatCaveat("some-future-code")).toBe("some future code");
  });
});
