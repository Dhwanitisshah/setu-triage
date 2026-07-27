import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  test: {
    include: [
      "src/lib/triage/**/*.test.ts",
      "src/lib/intake/**/*.test.ts",
      "src/lib/queue/**/*.test.ts",
      "src/lib/share/**/*.test.ts",
      "src/lib/dpdp/**/*.test.ts",
      "src/lib/summary/**/*.test.ts",
    ],
    coverage: {
      provider: "v8",
      include: [
        "src/lib/triage/news2.ts",
        "src/lib/triage/rules-engine.ts",
        "src/lib/intake/schema.ts",
        "src/lib/queue/display.ts",
        "src/lib/share/token.ts",
        "src/lib/share/validate.ts",
        "src/lib/share/record-view.ts",
        "src/lib/share/html.ts",
        "src/lib/share/page.ts",
        "src/lib/share/audit.ts",
        "src/lib/dpdp/erasure.ts",
        "src/lib/dpdp/export.ts",
        "src/lib/summary/payload.ts",
        "src/lib/summary/prompt.ts",
        "src/lib/summary/generate.ts",
        "src/lib/summary/staleness.ts",
      ],
      reporter: ["text", "text-summary"],
    },
  },
});
