// Pure display formatting for the doctor share-link record view
// (web/src/app/d/[token]/route.ts). No I/O, no database coupling -- mirrors
// lib/queue/display.ts, and reuses its band/score formatting so the record
// view and the live queue never disagree about what a band or a partial
// score means.

import { formatBandLabel, formatNews2Score } from "@/lib/queue/display";
import type { Consciousness, Sex, TriageBand } from "@/types/database";

export { formatBandLabel, formatNews2Score };

const NOT_MEASURED = "Not measured";
const NOT_RECORDED = "Not recorded";

export type RecordViewVitals = {
  respiratoryRate: number | null;
  spo2: number | null;
  onSupplementalOxygen: boolean | null;
  temperatureC: number | null;
  systolicBp: number | null;
  pulse: number | null;
  consciousness: Consciousness | null;
};

export type RecordViewInput = {
  patientName: string;
  age: number | null;
  sex: Sex | null;
  chiefComplaint: string | null;
  vitals: RecordViewVitals | null;
  band: TriageBand | null;
  isPartialScore: boolean;
  news2Score: number | null;
  rulesTriggered: string[];
  caveats: string[];
  requiresManualReview: boolean;
};

const CONSCIOUSNESS_LABELS: Record<Consciousness, string> = {
  alert: "Alert",
  confusion: "Confusion",
  voice: "Responds to voice",
  pain: "Responds to pain",
  unresponsive: "Unresponsive",
};

const CAVEAT_LABELS: Record<string, string> = {
  paediatric: "Patient is under 16 -- NEWS2 is not validated for children.",
  obstetric: "20+ weeks pregnant -- NEWS2 is not valid past 20 weeks of pregnancy.",
  "spinal-cord-injury": "Spinal cord injury recorded -- NEWS2 may be unreliable.",
};

export function formatSex(sex: Sex | null): string {
  if (sex === null) return NOT_RECORDED;
  return sex.charAt(0).toUpperCase() + sex.slice(1);
}

export function formatAge(age: number | null): string {
  return age === null ? NOT_RECORDED : `${age}y`;
}

export function formatChiefComplaint(complaint: string | null): string {
  return complaint === null || complaint.trim() === "" ? NOT_RECORDED : complaint;
}

export function formatRespiratoryRate(value: number | null): string {
  return value === null ? NOT_MEASURED : `${value} breaths/min`;
}

export function formatSpo2(value: number | null): string {
  return value === null ? NOT_MEASURED : `${value}%`;
}

export function formatOxygen(value: boolean | null): string {
  if (value === null) return NOT_MEASURED;
  return value ? "On supplemental oxygen" : "Room air";
}

export function formatTemperature(value: number | null): string {
  return value === null ? NOT_MEASURED : `${value}°C`;
}

export function formatSystolicBp(value: number | null): string {
  return value === null ? NOT_MEASURED : `${value} mmHg`;
}

export function formatPulse(value: number | null): string {
  return value === null ? NOT_MEASURED : `${value} bpm`;
}

export function formatConsciousness(value: Consciousness | null): string {
  return value === null ? NOT_MEASURED : CONSCIOUSNESS_LABELS[value];
}

export function formatCaveat(caveat: string): string {
  return CAVEAT_LABELS[caveat] ?? caveat.replace(/-/g, " ");
}
