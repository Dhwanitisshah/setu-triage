// Pure shaping of the DPDP right-to-access export payload. No I/O -- the
// server action (web/src/app/(app)/patients/[patientId]/actions.ts) fetches
// every row, then hands them here to be assembled into the exact shape
// downloaded by the patient view. Keeping the shape pure and separate from
// the fetch makes it possible to assert "every table holding data about the
// patient is present" without a database.

import type {
  AuditLogRow,
  PatientRow,
  ShareLinkRow,
  TriageResultRow,
  VisitRow,
  VitalsRow,
} from "@/types/database";

export type PatientExport = {
  exported_at: string;
  patient: PatientRow;
  visits: VisitRow[];
  vitals: VitalsRow[];
  triage_results: TriageResultRow[];
  share_links: ShareLinkRow[];
  audit_log: AuditLogRow[];
};

export function buildPatientExport(params: {
  patient: PatientRow;
  visits: VisitRow[];
  vitals: VitalsRow[];
  triageResults: TriageResultRow[];
  shareLinks: ShareLinkRow[];
  auditLog: AuditLogRow[];
  exportedAt: string;
}): PatientExport {
  return {
    exported_at: params.exportedAt,
    patient: params.patient,
    visits: params.visits,
    vitals: params.vitals,
    triage_results: params.triageResults,
    share_links: params.shareLinks,
    audit_log: params.auditLog,
  };
}
