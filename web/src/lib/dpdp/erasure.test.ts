import { describe, expect, it } from "vitest";
import { buildErasurePlan } from "./erasure";

describe("buildErasurePlan", () => {
  const patientId = "patient-1";
  const visitIds = ["visit-1", "visit-2"];

  it("orders visit children (share_links, vitals, triage_results) before visits", () => {
    const plan = buildErasurePlan(patientId, visitIds);
    const tableOrder = plan.map((op) => op.table);
    const visitsIndex = tableOrder.indexOf("visits");

    for (const child of ["share_links", "vitals", "triage_results"] as const) {
      expect(tableOrder.indexOf(child)).toBeLessThan(visitsIndex);
    }
  });

  it("orders visits before patients", () => {
    const plan = buildErasurePlan(patientId, visitIds);
    const tableOrder = plan.map((op) => op.table);
    expect(tableOrder.indexOf("visits")).toBeLessThan(tableOrder.indexOf("patients"));
  });

  it("is deterministic for the same inputs", () => {
    const first = buildErasurePlan(patientId, visitIds);
    const second = buildErasurePlan(patientId, visitIds);
    expect(second).toEqual(first);
  });

  it("scopes visit-keyed operations to the given visit ids and the patient operation to the patient id", () => {
    const plan = buildErasurePlan(patientId, visitIds);

    for (const op of plan) {
      if (op.table === "patients") {
        expect(op.column).toBe("id");
        expect(op.ids).toEqual([patientId]);
      } else if (op.table === "visits") {
        expect(op.column).toBe("id");
        expect(op.ids).toEqual(visitIds);
      } else {
        expect(op.column).toBe("visit_id");
        expect(op.ids).toEqual(visitIds);
      }
    }
  });

  it("produces the same table ordering even with no visits", () => {
    const plan = buildErasurePlan(patientId, []);
    expect(plan.map((op) => op.table)).toEqual([
      "share_links",
      "vitals",
      "triage_results",
      "visits",
      "patients",
    ]);
  });
});
