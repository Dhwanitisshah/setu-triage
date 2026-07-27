// The one side-effecting call in the AI summary seam
// (docs/AI_SUMMARY_PHASE8.md §9): plain fetch against Groq's OpenAI-
// compatible chat-completions endpoint, deliberately with no SDK. That
// keeps this file swappable for another provider or a local model with a
// change to BASE_URL/MODEL only -- prompt.ts and payload.ts never change.
//
// This runs inside after() (once wired into intake), so every failure mode
// -- missing key, timeout, 4xx, 5xx, garbage output -- must resolve to a
// plain result object, never a thrown error: there is no request left to
// catch it and nothing downstream should render an error page over a
// best-effort summary.

import type { SummaryPayload } from "./payload";
import { buildSummaryPrompt } from "./prompt";

const GROQ_CHAT_COMPLETIONS_URL = "https://api.groq.com/openai/v1/chat/completions";
const MODEL = "llama-3.3-70b-versatile";
const MODEL_VERSION = `groq:${MODEL}/setu-sum-v1`;

const PER_ATTEMPT_TIMEOUT_MS = 6000;
const MAX_ATTEMPTS = 2;
const RETRY_BACKOFF_MS = 250;
const MAX_OUTPUT_CHARS = 600;

export type SummaryFailureReason =
  | "no_api_key"
  | "timeout"
  | "network_error"
  | "invalid_output"
  | "empty_output"
  | `http_${number}`;

export type GenerateSummaryResult =
  | { ok: true; text: string; modelVersion: string }
  | { ok: false; reason: SummaryFailureReason };

type FetchLike = typeof fetch;

function isRetryableHttpStatus(status: number): boolean {
  // 429 and 5xx are transient; every other 4xx (400 malformed request, 401
  // bad/expired key, etc.) will not improve on a second identical call, so
  // fail fast rather than doubling the latency of a failure.
  return status === 429 || status >= 500;
}

function validateOutput(raw: string): { ok: true; text: string } | { ok: false; reason: SummaryFailureReason } {
  const text = raw.trim();
  if (text.length === 0) {
    return { ok: false, reason: "empty_output" };
  }
  if (text.length > MAX_OUTPUT_CHARS) {
    return { ok: false, reason: "invalid_output" };
  }
  if (text.includes("{") || text.includes("}")) {
    return { ok: false, reason: "invalid_output" };
  }
  // A model that got confused and parroted the fence back is not a summary.
  if (text.includes("patient_reported_complaint")) {
    return { ok: false, reason: "invalid_output" };
  }
  return { ok: true, text };
}

async function callOnce(
  fetchImpl: FetchLike,
  apiKey: string,
  payload: SummaryPayload,
): Promise<{ ok: true; text: string } | { ok: false; reason: SummaryFailureReason; retryable: boolean }> {
  const prompt = buildSummaryPrompt(payload);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PER_ATTEMPT_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetchImpl(GROQ_CHAT_COMPLETIONS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0.2,
        max_tokens: 200,
        messages: [
          { role: "system", content: prompt.system },
          { role: "user", content: prompt.data },
        ],
      }),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return { ok: false, reason: "timeout", retryable: true };
    }
    return { ok: false, reason: "network_error", retryable: true };
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const reason = `http_${response.status}` as const;
    return { ok: false, reason, retryable: isRetryableHttpStatus(response.status) };
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { ok: false, reason: "invalid_output", retryable: false };
  }

  const content = (body as { choices?: Array<{ message?: { content?: unknown } }> })?.choices?.[0]?.message
    ?.content;
  if (typeof content !== "string") {
    return { ok: false, reason: "invalid_output", retryable: false };
  }

  const validated = validateOutput(content);
  if (!validated.ok) {
    return { ...validated, retryable: false };
  }
  return { ok: true, text: validated.text };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function generateSummary(
  payload: SummaryPayload,
  opts?: { fetchImpl?: FetchLike },
): Promise<GenerateSummaryResult> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return { ok: false, reason: "no_api_key" };
  }

  const fetchImpl = opts?.fetchImpl ?? fetch;

  let lastFailure: { reason: SummaryFailureReason } = { reason: "network_error" };
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const result = await callOnce(fetchImpl, apiKey, payload);
    if (result.ok) {
      return { ok: true, text: result.text, modelVersion: MODEL_VERSION };
    }
    lastFailure = { reason: result.reason };
    if (!result.retryable || attempt === MAX_ATTEMPTS) {
      break;
    }
    await sleep(RETRY_BACKOFF_MS);
  }
  return { ok: false, reason: lastFailure.reason };
}
