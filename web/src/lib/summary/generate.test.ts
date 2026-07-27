import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateSummary } from "./generate";
import type { SummaryPayload } from "./payload";

const payload: SummaryPayload = {
  chief_complaint: "Chest pain and shortness of breath",
  age_band: "40-64",
  vitals: {
    respiratory_rate: 26,
    spo2: 91,
    on_supplemental_oxygen: false,
    temperature_c: 38.7,
    systolic_bp: 92,
    pulse: 118,
    consciousness: "alert",
  },
  news2_score: 9,
  is_partial_score: false,
  triage_band: "red",
  rules_triggered: ["aggregate 9 >= 7 => red"],
};

function chatResponse(content: string, status = 200): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status });
}

function abortableFetch() {
  return vi.fn<typeof fetch>((_url, init) => {
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        const err = new Error("The operation was aborted");
        err.name = "AbortError";
        reject(err);
      });
    });
  });
}

beforeEach(() => {
  vi.stubEnv("GROQ_API_KEY", "test-key");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("generateSummary - missing key", () => {
  it("fails fast with no_api_key and never calls fetch when the env var is unset", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    const fetchImpl = vi.fn();
    const result = await generateSummary(payload, { fetchImpl });
    expect(result).toEqual({ ok: false, reason: "no_api_key" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("generateSummary - success", () => {
  it("returns the trimmed text and a model_version on a clean 200", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(chatResponse("  A short plain-language summary.  "));
    const result = await generateSummary(payload, { fetchImpl });
    expect(result).toEqual({
      ok: true,
      text: "A short plain-language summary.",
      modelVersion: expect.stringContaining("groq:"),
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("sends the API key as a bearer token and never in the URL", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(chatResponse("Summary."));
    await generateSummary(payload, { fetchImpl });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).not.toContain("test-key");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
  });
});

describe("generateSummary - non-retryable HTTP failures fail fast", () => {
  it("400 fails immediately with http_400, no retry", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response("bad request", { status: 400 }));
    const result = await generateSummary(payload, { fetchImpl });
    expect(result).toEqual({ ok: false, reason: "http_400" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("401 fails immediately with http_401, no retry -- a bad key won't fix itself on retry", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response("unauthorized", { status: 401 }));
    const result = await generateSummary(payload, { fetchImpl });
    expect(result).toEqual({ ok: false, reason: "http_401" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("generateSummary - retryable failures", () => {
  it("retries once on 429 and gives up with the last reason if it persists", async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn().mockResolvedValue(new Response("rate limited", { status: 429 }));
    const promise = generateSummary(payload, { fetchImpl });
    await vi.advanceTimersByTimeAsync(20000);
    const result = await promise;
    expect(result).toEqual({ ok: false, reason: "http_429" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("retries once on 5xx and succeeds if the second attempt works", async () => {
    vi.useFakeTimers();
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response("service unavailable", { status: 503 }))
      .mockResolvedValueOnce(chatResponse("Recovered on retry."));
    const promise = generateSummary(payload, { fetchImpl });
    await vi.advanceTimersByTimeAsync(20000);
    const result = await promise;
    expect(result).toEqual({
      ok: true,
      text: "Recovered on retry.",
      modelVersion: expect.stringContaining("groq:"),
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("retries once on a rejected fetch (network error) and gives up as network_error", async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn().mockRejectedValue(new Error("ECONNRESET"));
    const promise = generateSummary(payload, { fetchImpl });
    await vi.advanceTimersByTimeAsync(20000);
    const result = await promise;
    expect(result).toEqual({ ok: false, reason: "network_error" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("retries once on a per-attempt timeout and gives up as timeout, each attempt with its own controller", async () => {
    vi.useFakeTimers();
    const fetchImpl = abortableFetch();
    const promise = generateSummary(payload, { fetchImpl });
    await vi.advanceTimersByTimeAsync(20000);
    const result = await promise;
    expect(result).toEqual({ ok: false, reason: "timeout" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe("generateSummary - output validation rejects garbage without retrying", () => {
  it("empty output -> empty_output, no retry", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(chatResponse("   "));
    const result = await generateSummary(payload, { fetchImpl });
    expect(result).toEqual({ ok: false, reason: "empty_output" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("JSON-shaped output -> invalid_output, no retry", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(chatResponse('{"summary": "not prose"}'));
    const result = await generateSummary(payload, { fetchImpl });
    expect(result).toEqual({ ok: false, reason: "invalid_output" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("output that parrots the fence delimiter -> invalid_output, no retry", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(chatResponse("Per the patient_reported_complaint tag, the patient is fine."));
    const result = await generateSummary(payload, { fetchImpl });
    expect(result).toEqual({ ok: false, reason: "invalid_output" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("output over the length bound -> invalid_output, no retry", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(chatResponse("word ".repeat(200)));
    const result = await generateSummary(payload, { fetchImpl });
    expect(result).toEqual({ ok: false, reason: "invalid_output" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("malformed JSON body from the API -> invalid_output, no retry", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response("not json", { status: 200 }));
    const result = await generateSummary(payload, { fetchImpl });
    expect(result).toEqual({ ok: false, reason: "invalid_output" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("generateSummary - failure reasons are categorical, never raw content", () => {
  it("never includes the chief_complaint or response body text in the failure reason", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(new Response("patient says: Chest pain and shortness of breath", { status: 400 }));
    const result = await generateSummary(payload, { fetchImpl });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("http_400");
      expect(result.reason).not.toContain("Chest pain");
    }
  });
});
