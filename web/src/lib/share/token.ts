// Pure token generation/hashing for doctor share links. No I/O beyond
// node:crypto -- mirrors the read-only spirit of lib/triage/* and
// lib/queue/display.ts.
//
// Only the hash is ever persisted (supabase/migrations/0001_init.sql,
// share_links.token_hash). The raw token exists in exactly one place: the
// URL handed to the operator once at creation. Never log it, never store
// it, never return it from any query.

import { createHash, randomBytes } from "node:crypto";

export const DEFAULT_EXPIRY_MINUTES = 30;
export const MAX_EXPIRY_MINUTES = 4 * 60;
const MIN_EXPIRY_MINUTES = 1;

const TOKEN_BYTES = 32;

export function generateToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

export function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

/** Clamps an operator-supplied expiry to (0, 4 hours]; non-finite input falls back to the default. */
export function clampExpiryMinutes(minutes: number): number {
  if (!Number.isFinite(minutes)) return DEFAULT_EXPIRY_MINUTES;
  return Math.min(MAX_EXPIRY_MINUTES, Math.max(MIN_EXPIRY_MINUTES, Math.round(minutes)));
}
