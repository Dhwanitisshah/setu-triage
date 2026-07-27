// Pure builder for the ordered list of delete operations DPDP erasure must
// perform for one patient. No I/O -- mirrors the read-only spirit of
// lib/triage/*, lib/share/token.ts, etc. The order is load-bearing, not
// incidental: visits->patients and patients->clinics foreign keys RESTRICT
// rather than cascade by design (docs/DATA_MODEL.md), so children of a
// visit (share_links, vitals, triage_results) must be deleted before the
// visit itself, and every visit before the patient row, or the database
// rejects the delete.

export type ErasureTable = "share_links" | "vitals" | "triage_results" | "visits" | "patients";

export type ErasureOperation = {
  table: ErasureTable;
  column: "visit_id" | "id";
  ids: string[];
};

export function buildErasurePlan(patientId: string, visitIds: string[]): ErasureOperation[] {
  return [
    { table: "share_links", column: "visit_id", ids: visitIds },
    { table: "vitals", column: "visit_id", ids: visitIds },
    { table: "triage_results", column: "visit_id", ids: visitIds },
    { table: "visits", column: "id", ids: visitIds },
    { table: "patients", column: "id", ids: [patientId] },
  ];
}
