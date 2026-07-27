import { describe, expect, it } from "vitest";
import { buildPatientExport } from "./export";
import type {
  AuditLogRow,
  PatientRow,
  ShareLinkRow,
  TriageResultRow,
  VisitRow,
  VitalsRow,
} from "@/types/database";

const patient: PatientRow = {
  id: "patient-1",
  clinic_id: "clinic-1",
  full_name: "Test Patient",
  age: 40,
  sex: "female",
  consent_given_at: "2026-01-01T00:00:00.000Z",
  consent_withdrawn_at: null,
  erasure_requested_at: null,
  erased_at: null,
  created_at: "2026-01-01T00:00:00.000Z",
};

const visit: VisitRow = {
  id: "visit-1",
  clinic_id: "clinic-1",
  patient_id: "patient-1",
  arrived_at: "2026-01-02T00:00:00.000Z",
  chief_complaint: "fever",
  status: "waiting",
  pregnancy_weeks: null,
  has_spinal_cord_injury: null,
  created_at: "2026-01-02T00:00:00.000Z",
};

const vitals: VitalsRow = {
  id: "vitals-1",
  clinic_id: "clinic-1",
  visit_id: "visit-1",
  respiratory_rate: 18,
  spo2: 97,
  on_supplemental_oxygen: false,
  temperature_c: 37.1,
  systolic_bp: 120,
  pulse: 80,
  consciousness: "alert",
  recorded_at: "2026-01-02T00:05:00.000Z",
  created_at: "2026-01-02T00:05:00.000Z",
};

const triageResult: TriageResultRow = {
  id: "triage-1",
  clinic_id: "clinic-1",
  visit_id: "visit-1",
  band: "green",
  decided_by: "rules",
  news2_score: 1,
  is_partial_score: false,
  rules_triggered: [],
  caveats: [],
  model_score: null,
  model_version: null,
  rationale: null,
  requires_manual_review: false,
  ai_summary: null,
  ai_summary_status: "skipped",
  ai_generated_at: null,
  created_at: "2026-01-02T00:06:00.000Z",
};

const shareLink: ShareLinkRow = {
  id: "share-1",
  clinic_id: "clinic-1",
  visit_id: "visit-1",
  token_hash: "abc123",
  expires_at: "2026-01-02T01:00:00.000Z",
  used_at: null,
  revoked_at: null,
  created_by: "operator-1",
  created_at: "2026-01-02T00:10:00.000Z",
};

const auditRow: AuditLogRow = {
  id: "audit-1",
  clinic_id: "clinic-1",
  actor: "operator-1",
  action: "triage.assess",
  entity: "triage_results",
  entity_id: "triage-1",
  payload: {},
  created_at: "2026-01-02T00:06:00.000Z",
};

describe("buildPatientExport", () => {
  it("includes every table holding data about the patient", () => {
    const result = buildPatientExport({
      patient,
      visits: [visit],
      vitals: [vitals],
      triageResults: [triageResult],
      shareLinks: [shareLink],
      auditLog: [auditRow],
      exportedAt: "2026-01-03T00:00:00.000Z",
    });

    expect(result.patient).toEqual(patient);
    expect(result.visits).toEqual([visit]);
    expect(result.vitals).toEqual([vitals]);
    expect(result.triage_results).toEqual([triageResult]);
    expect(result.share_links).toEqual([shareLink]);
    expect(result.audit_log).toEqual([auditRow]);
    expect(result.exported_at).toBe("2026-01-03T00:00:00.000Z");
  });

  it("produces empty arrays rather than omitting keys when a patient has no visits", () => {
    const result = buildPatientExport({
      patient,
      visits: [],
      vitals: [],
      triageResults: [],
      shareLinks: [],
      auditLog: [],
      exportedAt: "2026-01-03T00:00:00.000Z",
    });

    expect(Object.keys(result).sort()).toEqual(
      ["audit_log", "exported_at", "patient", "share_links", "triage_results", "vitals", "visits"].sort(),
    );
    expect(result.visits).toEqual([]);
    expect(result.vitals).toEqual([]);
    expect(result.triage_results).toEqual([]);
    expect(result.share_links).toEqual([]);
    expect(result.audit_log).toEqual([]);
  });
});
