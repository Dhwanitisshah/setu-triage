# triage-service

Placeholder for the Phase 9 predictive model service.

This is a separate component from the Phase 8 AI clinical summary layer
(`web/src/lib/summary/`, [docs/AI_SUMMARY_PHASE8.md](../docs/AI_SUMMARY_PHASE8.md)),
which uses Groq to generate plain-language text explaining a decision the
rules engine has already made. `triage-service` is not that, and is not
superseded by it.

This service will host a predictive model (e.g. XGBoost or LightGBM) trained
to score incoming patient reports for urgency, exposing an API the `web` app
can call. Its output is intended to populate `triage_results.model_score`,
sitting alongside the deterministic NEWS2 rules engine — it does not replace
or override the rules engine's band decision.

Not yet built.
