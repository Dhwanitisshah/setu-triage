"use client";

import { useState, useTransition } from "react";
import {
  erasePatient,
  exportPatientData,
  requestErasure,
  withdrawConsent,
} from "@/app/(app)/patients/[patientId]/actions";
import type { PatientRow } from "@/types/database";

export function PatientDpdpPanel({ patient }: { patient: PatientRow }) {
  const [consentWithdrawnAt, setConsentWithdrawnAt] = useState(patient.consent_withdrawn_at);
  const [erasureRequestedAt, setErasureRequestedAt] = useState(patient.erasure_requested_at);
  const [erased, setErased] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function handleWithdraw() {
    setError(null);
    startTransition(async () => {
      const result = await withdrawConsent(patient.id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setConsentWithdrawnAt(new Date().toISOString());
      setNotice(
        `Consent withdrawn. ${result.revokedShareLinks} unused share link(s) revoked.`,
      );
    });
  }

  function handleRequestErasure() {
    setError(null);
    startTransition(async () => {
      const result = await requestErasure(patient.id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setErasureRequestedAt(new Date().toISOString());
    });
  }

  function handleErase() {
    setError(null);
    startTransition(async () => {
      const result = await erasePatient(patient.id, confirmName);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setErased(true);
    });
  }

  async function handleExport() {
    setError(null);
    const result = await exportPatientData(patient.id);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const blob = new Blob([result.json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `patient-${patient.id}-export.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (erased) {
    return (
      <div className="rounded border border-black/[.15] p-4 text-sm dark:border-white/[.2]">
        This patient&apos;s data has been erased. The audit log retains a record that erasure
        occurred, but no clinical data survives.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 text-sm">
      <section className="rounded border border-black/[.15] p-4 dark:border-white/[.2]">
        <h2 className="font-medium">Consent</h2>
        <p className="mt-1 text-xs text-black/60 dark:text-white/60">
          Withdrawing consent stops future sharing of this patient&apos;s data and revokes any
          unused doctor share links. It does not delete any clinical record already collected —
          erasure is a separate, irreversible request below.
        </p>
        {consentWithdrawnAt ? (
          <p className="mt-2 text-xs font-medium text-yellow-800 dark:text-yellow-400">
            Consent withdrawn at {new Date(consentWithdrawnAt).toLocaleString()}.
          </p>
        ) : (
          <button
            type="button"
            onClick={handleWithdraw}
            disabled={pending}
            className="mt-2 w-fit rounded border border-black/[.15] px-3 py-1.5 text-xs font-medium disabled:opacity-50 dark:border-white/[.2]"
          >
            {pending ? "Working…" : "Withdraw consent"}
          </button>
        )}
        {notice && <p className="mt-2 text-xs text-black/60 dark:text-white/60">{notice}</p>}
      </section>

      <section className="rounded border border-red-700/40 p-4 dark:border-red-500/40">
        <h2 className="font-medium text-red-700 dark:text-red-400">Erasure</h2>
        <p className="mt-1 text-xs text-black/60 dark:text-white/60">
          Erasure permanently deletes this patient&apos;s record, visits, vitals, triage results,
          and share links. It cannot be undone. This is a different request from consent
          withdrawal above.
        </p>
        {!erasureRequestedAt ? (
          <button
            type="button"
            onClick={handleRequestErasure}
            disabled={pending}
            className="mt-2 w-fit rounded border border-red-700 px-3 py-1.5 text-xs font-medium text-red-700 disabled:opacity-50 dark:border-red-500 dark:text-red-400"
          >
            {pending ? "Working…" : "Request erasure"}
          </button>
        ) : (
          <div className="mt-2 flex flex-col gap-2">
            <p className="text-xs font-medium text-red-700 dark:text-red-400">
              Erasure requested at {new Date(erasureRequestedAt).toLocaleString()}. Type the
              patient&apos;s full name (&quot;{patient.full_name}&quot;) to confirm permanent
              deletion.
            </p>
            <input
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
              placeholder={patient.full_name}
              className="w-full max-w-xs rounded border border-black/[.15] bg-background px-2 py-1 text-xs dark:border-white/[.2]"
            />
            <button
              type="button"
              onClick={handleErase}
              disabled={pending || confirmName.trim() !== patient.full_name}
              className="w-fit rounded bg-red-700 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50 dark:bg-red-600"
            >
              {pending ? "Erasing…" : "Permanently erase patient"}
            </button>
          </div>
        )}
      </section>

      <section className="rounded border border-black/[.15] p-4 dark:border-white/[.2]">
        <h2 className="font-medium">Data export</h2>
        <p className="mt-1 text-xs text-black/60 dark:text-white/60">
          Download everything Setu holds about this patient as JSON.
        </p>
        <button
          type="button"
          onClick={handleExport}
          className="mt-2 w-fit rounded border border-black/[.15] px-3 py-1.5 text-xs font-medium dark:border-white/[.2]"
        >
          Download export
        </button>
      </section>

      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
