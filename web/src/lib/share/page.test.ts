import { describe, expect, it } from "vitest";
import { renderLandingPage, renderRecordPage, renderRejectionPage } from "./page";
import type { RecordViewInput } from "./record-view";

describe("renderRejectionPage", () => {
  it("takes no arguments and is byte-identical across calls -- expired, used, revoked and unknown must all render this same page", () => {
    expect(renderRejectionPage()).toBe(renderRejectionPage());
  });

  it("does not name which specific reason applies to this token", () => {
    // The copy may mention the *set* of possible reasons generically, but
    // must never single one out -- that would let a caller distinguish an
    // unknown token from an already-used one by diffing responses.
    const body = renderRejectionPage();
    expect(body).not.toMatch(/this (link|token) (has |is )?(expired|been used|been revoked)\b/i);
  });
});

describe("renderLandingPage", () => {
  it("includes the clinic name and a submit button, but no patient data", () => {
    const body = renderLandingPage("Setu Seed Clinic A");
    expect(body).toContain("Setu Seed Clinic A");
    expect(body).toContain("Patient record ready");
    expect(body).toContain('method="POST"');
    for (const leak of ["Chief complaint", "NEWS2 score", "Rules triggered", "Not measured"]) {
      expect(body).not.toContain(leak);
    }
  });

  it("escapes an untrusted clinic name", () => {
    const body = renderLandingPage('<script>alert(1)</script>');
    expect(body).not.toContain("<script>alert(1)</script>");
  });
});

const baseInput: RecordViewInput = {
  patientName: "Asha Verma",
  age: 34,
  sex: "female",
  chiefComplaint: "Fever, 3 days",
  vitals: {
    respiratoryRate: 18,
    spo2: 97,
    onSupplementalOxygen: false,
    temperatureC: 37.2,
    systolicBp: 118,
    pulse: 82,
    consciousness: "alert",
  },
  band: "green",
  isPartialScore: false,
  news2Score: 1,
  rulesTriggered: ["aggregate 1 in 0-4 with no single parameter scoring 3 => green"],
  caveats: [],
  requiresManualReview: false,
};

describe("renderRecordPage", () => {
  it("renders patient demographics, vitals, band, NEWS2 score, rules and the disclaimer", () => {
    const body = renderRecordPage(baseInput);
    expect(body).toContain("Asha Verma");
    expect(body).toContain("34y");
    expect(body).toContain("Female");
    expect(body).toContain("Fever, 3 days");
    expect(body).toContain("18 breaths/min");
    expect(body).toContain("Green");
    expect(body).toContain(">1<");
    expect(body).toContain("urgency aid, not a diagnosis");
  });

  it("renders null vitals as 'Not measured'", () => {
    const body = renderRecordPage({ ...baseInput, vitals: null });
    expect(body).toContain("Not measured");
  });

  it("renders a null band as manual triage, never as a severity", () => {
    const body = renderRecordPage({ ...baseInput, band: null, requiresManualReview: true });
    expect(body).toContain("Needs manual triage");
    expect(body).not.toContain("band-null");
  });

  it("renders a partial score as 'At least <band>'", () => {
    const body = renderRecordPage({ ...baseInput, band: "yellow", isPartialScore: true });
    expect(body).toContain("At least Yellow");
  });

  it("lists caveats when present", () => {
    const body = renderRecordPage({ ...baseInput, caveats: ["paediatric"] });
    expect(body).toContain("under 16");
  });

  it("escapes patient-supplied text (name, complaint, rules) to prevent injection", () => {
    const body = renderRecordPage({
      ...baseInput,
      patientName: '<img src=x onerror=alert(1)>',
      chiefComplaint: "<script>steal()</script>",
      rulesTriggered: ["<b>bold rule</b>"],
    });
    expect(body).not.toContain("<img src=x onerror=alert(1)>");
    expect(body).not.toContain("<script>steal()</script>");
    expect(body).not.toContain("<b>bold rule</b>");
  });

  it("never links back into the app", () => {
    const body = renderRecordPage(baseInput);
    expect(body).not.toContain("/queue");
    expect(body).not.toContain("/intake");
    expect(body).not.toContain("<a ");
  });
});
