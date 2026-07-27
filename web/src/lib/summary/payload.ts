// Pure shaping of the payload sent to the AI summary provider (Groq, Phase 8).
// No I/O. Built strictly from an already-final triage decision -- never
// recomputes news2_score, is_partial_score, or rules_triggered, so the
// summary can never disagree with the band. docs/AI_SUMMARY_PHASE8.md §2/§3
// is the contract this function implements; do not add a field here without
// adding it there first.

import type { PatientRow, TriageResultRow, VisitRow, VitalsRow } from "@/types/database";

export type SummaryVitals = {
  respiratory_rate: number | null;
  spo2: number | null;
  on_supplemental_oxygen: boolean | null;
  temperature_c: number | null;
  systolic_bp: number | null;
  pulse: number | null;
  consciousness: string | null;
};

export type SummaryTriageBand = "green" | "yellow" | "red" | "unbanded";

export type SummaryPayload = {
  chief_complaint: string | null;
  age_band?: string;
  vitals: SummaryVitals;
  news2_score: number | null;
  is_partial_score: boolean;
  triage_band: SummaryTriageBand;
  rules_triggered: string[];
};

// Fixed, coarse buckets -- never exact age. Upper bound of each bucket is
// deliberately wide (docs/AI_SUMMARY_PHASE8.md §2 re-identification note).
const AGE_BANDS: Array<{ max: number; label: string }> = [
  { max: 17, label: "0-17" },
  { max: 39, label: "18-39" },
  { max: 64, label: "40-64" },
  { max: Infinity, label: "65+" },
];

function ageBand(age: number | null): string | undefined {
  if (age === null) return undefined;
  return AGE_BANDS.find((bucket) => age <= bucket.max)?.label;
}

function summaryBand(band: TriageResultRow["band"]): SummaryTriageBand {
  return band === null ? "unbanded" : band;
}

export function buildSummaryPayload(params: {
  patient: PatientRow;
  visit: VisitRow;
  vitals: VitalsRow | null;
  triageResult: TriageResultRow;
}): SummaryPayload {
  const { patient, visit, vitals, triageResult } = params;

  const payload: SummaryPayload = {
    chief_complaint: visit.chief_complaint,
    vitals: {
      respiratory_rate: vitals?.respiratory_rate ?? null,
      spo2: vitals?.spo2 ?? null,
      on_supplemental_oxygen: vitals?.on_supplemental_oxygen ?? null,
      temperature_c: vitals?.temperature_c ?? null,
      systolic_bp: vitals?.systolic_bp ?? null,
      pulse: vitals?.pulse ?? null,
      consciousness: vitals?.consciousness ?? null,
    },
    news2_score: triageResult.news2_score,
    is_partial_score: triageResult.is_partial_score,
    triage_band: summaryBand(triageResult.band),
    rules_triggered: triageResult.rules_triggered as string[],
  };

  const band = ageBand(patient.age);
  if (band !== undefined) {
    payload.age_band = band;
  }

  return payload;
}
