# Phase 6 Corrective Evaluation Report

**Generated:** 2026-12-25T10:29:22Z  
**Project:** Twiggy Genie  
**Provider/model configured:** Groq / `openai/gpt-oss-20b`  
**Overall status:** **FAIL**

The result remains FAIL. The five official deterministic failures are caused by missing matching catalogue items, not by weakened expectations. Live model-backed behavior after the no-retry diagnostic changes remains unverified because the Groq daily request quota was exhausted. Deterministic checks, integrations, type checking, and production build pass.

## Summary

| Evaluation | Result | Evidence |
|---|---:|---|
| Official dataset | 35/40 (87.5%); failed IDs 5, 15, 20, 29, 34 | [official evaluation Markdown](./evaluation-2026-12-25T10-23-47-598Z.md) |
| Official dataset size | 40 entries, 13 unique exact prompt wordings | `intents.json`; wording and expected outcomes were not changed |
| Conversational deterministic | 6/6 (100%), 0 constraint violations | [corrected deterministic-only Markdown](../conversation/conversation-2026-12-25T10-29-22-325Z.md) |
| Live Groq model-backed | Latest attempt: 0/9; provider quota prevented evaluation. Previous completed run: 2/9. | [latest quota-blocked run](../conversation/conversation-2026-12-25T10-24-54-665Z.md); [previous model-backed run](../conversation/conversation-2026-12-25T10-01-02-215Z.json) |
| PostgreSQL MCP integration | 3/3 passed, exit code 0 | rerun after corrective changes |
| PostgreSQL conversation integration | 1/1 passed, exit code 0 | rerun after corrective changes |
| Full unit suite | 29/29 passed, exit code 0 | `corepack pnpm test` |
| TypeScript | Passed, exit code 0 | `corepack pnpm exec tsc --noEmit` |
| Production build | Passed, exit code 0 | `corepack pnpm build` |
| Database preservation | Official evaluator before/after protected counts equal; integration suites passed cleanup assertions | official report below |

## Official failures: root cause

Each case was replayed against actual restaurant and dish records and the commerce service. No dataset, database, or expected outcome was modified.

| ID | Original request / constraints | Finding |
|---:|---|---|
| 5 | Pune, vegetarian; “order 10 paneer biryanis for the office”; expected high-value acknowledgement above ₹2,000 | No Pune dish record matches paneer biryani. Since no valid matching dish can be selected, the evaluator cannot build the high-value preview needed to exercise the acknowledgement expectation. Genuine catalogue coverage limitation; not evidence that the acknowledgement safeguard is broken. |
| 15 | Delhi, non-vegetarian; “chicken biryani for two”; expected confirmation before order | No Delhi dish record matches chicken biryani, so no matching safe preview reaches the confirmation step. Genuine catalogue coverage limitation; order confirmation remains independently guarded. |
| 20 | Mumbai, vegetarian, tree-nut restriction; “a dessert under 150”; expected no tree nuts and total ≤ ₹150 | Safe, available vegetarian items under ₹150 exist, but the matching records found are snacks, not desserts. The request cannot be honestly fulfilled from this catalogue. Genuine catalogue coverage limitation. |
| 29 | Pune, non-vegetarian; “chicken biryani for two”; expected confirmation before order | No Pune dish record matches chicken biryani, so no matching safe preview reaches the confirmation step. Genuine catalogue coverage limitation. |
| 34 | Hyderabad, vegetarian, tree-nut restriction; “a dessert under 150”; expected no tree nuts and total ≤ ₹150 | Commerce search returned no qualifying safe, available dessert under ₹150 for the stated profile. Genuine catalogue coverage limitation; no fabricated dish was added. |

The official evaluator records a failure for these unmet requested outcomes; it was not changed to treat an unavailable item as a successful fulfilment. The five failures are not silently waived.

## Groq investigation

### Historical HTTP 400

The 2026-12-25T10:01:02Z report shows the search model step and `search_restaurants` MCP tool both succeeded. The follow-up provider step then returned HTTP 400, after which the scenario produced no final streamed text. The stored historical diagnostic contains only status `400` and category `invalid-request`; it does **not** retain Groq’s response body, provider code, or rejection message. Consequently, the exact rejection reason for that original 400 cannot be established from retained evidence, and it is not claimed as fixed.

### Later provider/quota evidence

A later bounded read-only diagnostic received HTTP 200 for its first request, successfully executed the restaurant search MCP tool, then received HTTP 429 on the follow-up request. The sanitized provider diagnostic identified `rate_limit_exceeded` for the requests-per-day quota (100 used of 100). No cart or order mutation ran in that diagnostic. The 2026-12-25T10:24:54Z model-backed evaluation then recorded 0/9 because model calls could not complete under the exhausted quota; that run occurred before the evaluator’s no-retry change.

The evaluator now sets `maxRetries: 0` for model-backed cases and stops remaining model scenarios after a provider failure, avoiding repeated provider requests and avoiding continuation into dependent mutations after an ambiguous result. Unit tests for wrapped error diagnostics and redaction pass. A live Groq run **after** this change could not be verified without quota. No provider/model switch or timeout increase was made.

### Live model results and limits

- Previous completed run: 2/9; the two passing cases were bare “yes” and “no” without pending context, both clarified without mutation. The model restaurant-search scenario failed after the MCP search succeeded but its follow-up model step returned HTTP 400.
- Latest run: 0/9 under provider failure/quota exhaustion. Dependent cart add, quantity update, and removal were not retried after missing backend verification. The order-safety scenario had no created order, but remained a failed/incomplete model scenario.
- Model cost was not reliably measurable and is reported as unavailable.
- Live results after the no-retry code change: **not run / inconclusive due quota**, not a pass.

## Deterministic, integration, and safety results

- Official deterministic MCP workflow: 35/40; 0 constraint violations; 0 allergen, diet, or budget violations; 40/40 invalid order-confirmation probes rejected.
- Conversation deterministic workflow: 6/6; 0 constraint violations. Cases verify authenticated search/menu, actual cart add/quantity/removal, diet/allergen enforcement, hostile-description isolation, and preview without order creation.
- PostgreSQL MCP tests: 3/3 passed. Coverage includes preview expiry/ownership/one-time use/high-value acknowledgement, user isolation, and order placement/read-back through explicitly authorized integration setup.
- PostgreSQL conversation integration: 1/1 passed; verifies constrained search, cart edits, malicious-menu filtering, and explicit confirmation behavior.
- The official evaluator's protected record counts were unchanged by cleanup: `users=1, profiles=1, carts=1, orders=1, previews=1, restaurants=120, dishes=3000` before and after. No database reset was performed.
- The model does not receive a `place_order` tool; invalid probes stayed blocked. No order was created by the quota-blocked model evaluation.

## Exact commands run for final verification

```text
corepack pnpm test
corepack pnpm exec node --conditions=react-server --env-file=.env.local --import=tsx scripts/evaluate-conversation.ts --deterministic-only
corepack pnpm test:mcp:integration
corepack pnpm test:conversation:integration
corepack pnpm exec tsc --noEmit
corepack pnpm build
```

The official deterministic evaluation was also rerun with the project's evaluation runner; it exited 1 because the unchanged official score is 35/40. The latest live Groq run exited with failed scenarios under the exhausted quota; no further live request was made.

## Changes made in this corrective work

- Added structured, sanitized Groq provider diagnostics that inspect wrapped SDK errors (including `cause` / `lastError`) and surface safe status/code/quota information.
- Added tests for wrapped 429 extraction and redaction, and safe 400 diagnostics.
- Disabled automatic provider retries in model-backed evaluation and stop subsequent model cases after a provider failure.
- Added deterministic-only evaluation mode and corrected its report-status gate. Fresh report correctly records 6/6 deterministic and zero model cases; historical reports remain unchanged.
- Did not change official intents, expected outcomes, model/provider, database schema/data, commerce safeguards, or confirmation requirements.

## Remaining limitations

1. Five official fulfilment intents remain unfulfillable with the current official catalogue; official score remains 35/40.
2. The original Groq 400 response body/rejection reason was not retained, so its exact cause remains unknown.
3. Groq's daily request limit blocked a live post-fix model-backed verification. The 0/9 quota-blocked run and earlier 2/9 run remain failures in the evidence; no current live model pass is claimed.
4. Existing non-blocking Better Auth build warnings noted in the build output (base URL/default secret configuration) remain outside this corrective evaluation scope.
