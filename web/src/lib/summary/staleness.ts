// Pure decision of whether/how an AI summary should be shown to a reader
// (docs/AI_SUMMARY_PHASE8.md §1, "pending is not a liveness guarantee").
//
// after() can be torn down by the platform after the response flushes but
// before it finishes, leaving triage_results.ai_summary_status stuck at
// 'pending' forever with no process ever coming back to it. A reader
// (currently the doctor share-link view) cannot distinguish "still
// generating" from "never will" by status alone -- it needs a time bound.
// This function is that time bound, kept here as its own pure/tested unit
// so the render path never has to reason about after()'s failure mode
// inline.

const STALE_PENDING_MS = 2 * 60 * 1000;

export type SummaryDisplayState =
  // ok with a stored summary: show it.
  | { kind: "ready"; text: string }
  // pending, still within the window a real after() call could plausibly
  // still be running in: the render path MAY show a transient "generating"
  // affordance here, never anywhere else.
  | { kind: "in_flight" }
  // failed, skipped, a pending stuck past the window, or an inconsistent
  // 'ok' row with no text: no AI summary, no "still coming" affordance --
  // the deterministic assessment stands on its own.
  | { kind: "absent" };

export function decideSummaryDisplay(params: {
  status: "pending" | "ok" | "failed" | "skipped";
  text: string | null;
  generatedAt: string | null;
  createdAt: string;
  now: Date;
}): SummaryDisplayState {
  if (params.status === "ok") {
    return params.text !== null ? { kind: "ready", text: params.text } : { kind: "absent" };
  }

  if (params.status === "pending" && params.generatedAt === null) {
    const ageMs = params.now.getTime() - new Date(params.createdAt).getTime();
    return ageMs < STALE_PENDING_MS ? { kind: "in_flight" } : { kind: "absent" };
  }

  return { kind: "absent" };
}
