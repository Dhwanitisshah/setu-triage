import { describe, expect, it } from "vitest";
import { buildSummaryPayload } from "./payload";
import type { PatientRow, TriageResultRow, VisitRow, VitalsRow } from "@/types/database";

const patient: PatientRow = {
  id: "patient-1",
  clinic_id: "clinic-1",
  full_name: "Asha Patel",
  age: 52,
  sex: "female",
  consent_given_at: "2026-07-27T09:00:00.000Z",
  consent_withdrawn_at: null,
  erasure_requested_at: null,
  erased_at: null,
  created_at: "2026-07-27T09:00:00.000Z",
};

const visit: VisitRow = {
  id: "visit-1",
  clinic_id: "clinic-1",
  patient_id: "patient-1",
  arrived_at: "2026-07-27T09:05:00.000Z",
  chief_complaint: "Chest pain and shortness of breath",
  status: "waiting",
  pregnancy_weeks: null,
  has_spinal_cord_injury: null,
  created_at: "2026-07-27T09:05:00.000Z",
};

const vitals: VitalsRow = {
  id: "vitals-1",
  clinic_id: "clinic-1",
  visit_id: "visit-1",
  respiratory_rate: 26,
  spo2: 91,
  on_supplemental_oxygen: false,
  temperature_c: 38.7,
  systolic_bp: 92,
  pulse: 118,
  consciousness: "alert",
  recorded_at: "2026-07-27T09:06:00.000Z",
  created_at: "2026-07-27T09:06:00.000Z",
};

const triageResult: TriageResultRow = {
  id: "triage-1",
  clinic_id: "clinic-1",
  visit_id: "visit-1",
  band: "red",
  decided_by: "rules",
  news2_score: 9,
  is_partial_score: false,
  rules_triggered: ["aggregate 9 >= 7 => red"],
  caveats: [],
  model_score: null,
  model_version: null,
  rationale: null,
  requires_manual_review: false,
  ai_summary: null,
  ai_summary_status: "skipped",
  ai_generated_at: null,
  created_at: "2026-07-27T09:07:00.000Z",
};

describe("buildSummaryPayload - data minimization (negative space)", () => {
  it("never includes the patient's name, any row id, exact age, or clinic id", () => {
    const payload = buildSummaryPayload({ patient, visit, vitals, triageResult });
    const serialized = JSON.stringify(payload);

    expect(serialized).not.toContain(patient.full_name);
    expect(serialized).not.toContain(patient.id);
    expect(serialized).not.toContain(visit.id);
    expect(serialized).not.toContain(triageResult.id);
    expect(serialized).not.toContain(patient.clinic_id);
    expect(String(patient.age)).not.toBe(""); // sanity: age is set on the fixture
    expect(serialized).not.toContain(`${patient.age}`);

    const keys = Object.keys(payload);
    expect(keys).not.toContain("full_name");
    expect(keys).not.toContain("id");
    expect(keys).not.toContain("patient_id");
    expect(keys).not.toContain("visit_id");
    expect(keys).not.toContain("clinic_id");
    expect(keys).not.toContain("age");
    expect(keys).not.toContain("sex");
    expect(keys).not.toContain("model_score");
  });

  it("never includes diastolic_bp, which does not exist in the vitals schema", () => {
    const payload = buildSummaryPayload({ patient, visit, vitals, triageResult });
    expect(payload.vitals).not.toHaveProperty("diastolic_bp");
  });
});

describe("buildSummaryPayload - contract", () => {
  it("bands age coarsely instead of sending the exact value", () => {
    const payload = buildSummaryPayload({ patient, visit, vitals, triageResult });
    expect(payload.age_band).toBe("40-64");
  });

  it("omits age_band entirely when age is unknown, rather than guessing", () => {
    const payload = buildSummaryPayload({
      patient: { ...patient, age: null },
      visit,
      vitals,
      triageResult,
    });
    expect(payload).not.toHaveProperty("age_band");
  });

  it("maps a null band to the explicit 'unbanded' token, never a severity word", () => {
    const payload = buildSummaryPayload({
      patient,
      visit,
      vitals,
      triageResult: { ...triageResult, band: null },
    });
    expect(payload.triage_band).toBe("unbanded");
  });

  it("passes green/yellow/red through unchanged", () => {
    for (const band of ["green", "yellow", "red"] as const) {
      const payload = buildSummaryPayload({
        patient,
        visit,
        vitals,
        triageResult: { ...triageResult, band },
      });
      expect(payload.triage_band).toBe(band);
    }
  });

  it("copies news2_score, is_partial_score, and rules_triggered verbatim from the triage result, never recomputing them", () => {
    const partial: TriageResultRow = {
      ...triageResult,
      news2_score: 3,
      is_partial_score: true,
      rules_triggered: ["missing parameter(s) [pulse]: not scored as normal, requires manual review"],
    };
    const payload = buildSummaryPayload({ patient, visit, vitals, triageResult: partial });
    expect(payload.news2_score).toBe(3);
    expect(payload.is_partial_score).toBe(true);
    expect(payload.rules_triggered).toEqual(partial.rules_triggered);
  });

  it("preserves missing vitals as null rather than fabricating 0", () => {
    const payload = buildSummaryPayload({
      patient,
      visit,
      vitals: null,
      triageResult,
    });
    expect(payload.vitals).toEqual({
      respiratory_rate: null,
      spo2: null,
      on_supplemental_oxygen: null,
      temperature_c: null,
      systolic_bp: null,
      pulse: null,
      consciousness: null,
    });
  });

  it("carries the untrusted chief_complaint through as-is for the caller to fence/label", () => {
    const payload = buildSummaryPayload({ patient, visit, vitals, triageResult });
    expect(payload.chief_complaint).toBe(visit.chief_complaint);
  });
});
