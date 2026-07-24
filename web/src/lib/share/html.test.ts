import { describe, expect, it } from "vitest";
import { escapeHtml } from "./html";

describe("escapeHtml", () => {
  it("escapes the five HTML-significant characters", () => {
    expect(escapeHtml(`<script>alert("x")</script> & 'quote'`)).toBe(
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;quote&#39;",
    );
  });

  it("leaves ordinary text untouched", () => {
    expect(escapeHtml("Fever, 3 days")).toBe("Fever, 3 days");
  });

  it("neutralizes an attempted tag injection so no tag survives in the output", () => {
    const out = escapeHtml('"><img src=x onerror=alert(1)>');
    expect(out).not.toContain("<img");
    expect(out).not.toContain(">");
  });
});
