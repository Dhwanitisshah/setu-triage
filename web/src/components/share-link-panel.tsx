"use client";

import { useState, useTransition } from "react";
import { createShareLink } from "@/app/(app)/queue/share-actions";

const EXPIRY_OPTIONS = [
  { minutes: 30, label: "30 minutes" },
  { minutes: 60, label: "1 hour" },
  { minutes: 120, label: "2 hours" },
  { minutes: 240, label: "4 hours" },
];

export function ShareLinkPanel({ visitId }: { visitId: string }) {
  const [open, setOpen] = useState(false);
  const [minutes, setMinutes] = useState(30);
  const [pending, startTransition] = useTransition();
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  function reset() {
    setOpen(false);
    setUrl(null);
    setError(null);
    setCopied(false);
  }

  function handleCreate() {
    setError(null);
    startTransition(async () => {
      const result = await createShareLink(visitId, minutes);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setUrl(result.url);
    });
  }

  async function handleCopy() {
    if (!url) return;
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-fit shrink-0 rounded border border-black/[.15] px-3 py-1.5 text-xs font-medium dark:border-white/[.2]"
      >
        Share with doctor
      </button>
    );
  }

  if (url) {
    return (
      <div className="flex w-full max-w-xs flex-col gap-1.5 rounded border border-black/[.15] p-2 text-xs dark:border-white/[.2]">
        <p className="font-medium">Share link created</p>
        <div className="flex items-center gap-1.5">
          <code className="min-w-0 flex-1 truncate rounded bg-black/[.04] px-1.5 py-1 dark:bg-white/[.08]">
            {url}
          </code>
          <button
            type="button"
            onClick={handleCopy}
            className="shrink-0 rounded bg-foreground px-2 py-1 font-medium text-background"
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <p className="text-red-700 dark:text-red-400">
          This link will not be shown again and can be opened only once.
        </p>
        <button type="button" onClick={reset} className="w-fit text-black/60 underline dark:text-white/60">
          Done
        </button>
      </div>
    );
  }

  return (
    <div className="flex w-fit flex-col gap-1.5 rounded border border-black/[.15] p-2 text-xs dark:border-white/[.2]">
      <label className="flex items-center gap-1.5">
        Expires in
        <select
          value={minutes}
          onChange={(e) => setMinutes(Number(e.target.value))}
          className="rounded border border-black/[.15] bg-background px-1 py-0.5 dark:border-white/[.2]"
        >
          {EXPIRY_OPTIONS.map((option) => (
            <option key={option.minutes} value={option.minutes}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <div className="flex gap-1.5">
        <button
          type="button"
          onClick={handleCreate}
          disabled={pending}
          className="rounded bg-foreground px-2 py-1 font-medium text-background disabled:opacity-50"
        >
          {pending ? "Creating…" : "Create link"}
        </button>
        <button type="button" onClick={reset} className="text-black/60 underline dark:text-white/60">
          Cancel
        </button>
      </div>
      {error && <p className="text-red-600">{error}</p>}
    </div>
  );
}
