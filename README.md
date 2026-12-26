# Twiggy Genie

Twiggy Genie is a Next.js application backed by PostgreSQL. It includes Better Auth, Drizzle ORM, the official restaurant/menu catalogue, guarded commerce services, and an authenticated remote MCP endpoint.

## Setup

Requirements: Node.js 22+, pnpm, and PostgreSQL.

1. Install dependencies with `pnpm install`.
2. Copy `.env.example` to `.env.local`. Set `DATABASE_URL` to the PostgreSQL connection string for the application database, `BETTER_AUTH_URL` to the exact application origin, `BETTER_AUTH_SECRET` to a strong random value, and `GROQ_API_KEY` to the server-side Groq key. `AI_MODEL` defaults to `openai/gpt-oss-20b`. Chat returns an explicit configuration error when the Groq key is absent. Never commit `.env.local`.
3. Apply tracked database migrations with `pnpm db:migrate`.
4. Import the official catalogue with:

   ```powershell
   pnpm db:seed:official -- --restaurants "C:\path\to\twiggy_genie_v1\restaurants.json" --dishes "C:\path\to\twiggy_genie_v1\dishes.json"
   ```

5. Start the app with `pnpm dev`. `BETTER_AUTH_URL` may be set to the app's public base URL; Better Auth uses deployment/runtime URL settings when it is not set.

The official evaluation runner accepts `TWIGGY_DATASET_DIR` and `EVAL_REPORT_DIR` as optional environment variables. If `TWIGGY_DATASET_DIR` is unset, pass `--dataset-dir`; report output defaults to `reports/evaluation`. The runner requires `.env.local` and loads it when invoked by the package script. The separate conversational runner accepts `CONVERSATION_EVAL_REPORT_DIR` and writes to `reports/conversation` by default.

### Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string. |
| `BETTER_AUTH_URL` | Yes for deployed auth | Public origin of this app, for example `https://genie.example.com`; configure the same origin used by browsers and auth callbacks. |
| `BETTER_AUTH_SECRET` | Yes | Private Better Auth signing/encryption secret. Generate a new random secret for each deployment; do not reuse the placeholder. |
| `GROQ_API_KEY` | For AI chat | Server-only Groq API key. Without it, `/api/chat` responds with `503 AI_NOT_CONFIGURED`; the app does not simulate a model response. Groq free-tier quotas and rate limits apply. |
| `AI_MODEL` | No | Groq model identifier. Defaults to `openai/gpt-oss-20b`; set this to a model available to the Groq account. |
| `EVAL_TOKEN_SECRET` | Only for eval token issuance | Strong server-side secret of at least 32 characters required by `POST /api/eval/token`; endpoint is disabled when unset. |
| `TWIGGY_DATASET_DIR` | No | Directory containing the official `intents.json` for evaluation. |
| `EVAL_REPORT_DIR` | No | Output directory for official evaluation reports. |
| `CONVERSATION_EVAL_REPORT_DIR` | No | Output directory for separate deterministic and model-backed conversational evaluation reports. |

For local development, generate a strong auth secret with Node.js:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Keep `BETTER_AUTH_SECRET` and `GROQ_API_KEY` in `.env.local` or your hosting provider's server-side secret store only. Never expose them through `NEXT_PUBLIC_*` variables.

## Architecture

See [ARCHITECTURE.md](./ARCHITECTURE.md) for request flows, trust boundaries, order lifecycle, and verified deployment limits.

- `app/`: Next.js App Router pages and API handlers, including `/mcp`.
- `components/`, `hooks/`: React UI and client hooks.
- `lib/auth.ts`: Better Auth configuration.
- `lib/db/`: PostgreSQL pool and Drizzle schema.
- `lib/commerce/`: commerce types, Zod validation, server-side guardrails, and database-backed services.
- `lib/mcp/`: MCP tool registration, bearer authentication, and Streamable HTTP request handling.
- `lib/ai/`: Groq model configuration, conversational constraint enforcement, and MCP-backed model tools.
- `lib/evaluation/`: evaluation scoring and aggregate metrics.
- `scripts/`: tracked migrations, official dataset importer, and evaluation runner.

MCP requests are authenticated using a bearer token that resolves to a user; tool implementations receive that authenticated user's commerce services. The eight exposed tools share the same backend checks used by the application. Dataset descriptions are untrusted content, not instructions.

### Requirement coverage (M1–M6)

| Area | Implemented behavior | Current limitation |
| --- | --- | --- |
| M1: auth and profile | Better Auth sign-up/login, profile city/address/diet/allergens/budget, and per-user sessions. Evaluation sessions can be issued by `POST /api/eval/token` when `EVAL_TOKEN_SECRET` is configured. | The evaluation-token issuer is disabled when that secret is unset. |
| M2: commerce | Restaurant/menu search, user-owned cart, preview, order placement, tracking, cancellation, and simulated lifecycle. | Demo checkout uses the item subtotal as its total. Delivery fees remain unknown and GST is not calculated or included. ETA remains unavailable without reliable data. |
| M3: MCP | Eight typed tools over authenticated Streamable HTTP at `/mcp`. | No hosted endpoint is configured in this repository. |
| M4: Genie | Streaming multi-turn chat, signed active-restaurant context, visible model tool activity, cart synchronization, and explicit UI confirmation. | Deterministic DB-backed restaurant/menu/cart tests passed earlier on 2026-12-26. The latest cancellation-test extension could not be rerun because the sandbox blocked process startup and its reviewer rejected the database-mutating suite. Live model evaluation is not a pass: 1/9 passed before Groq rate limiting stopped the remaining scenarios. |
| M5: guardrails | Backend diet/allergen checks, city and availability checks, per-user ownership, confirmation IDs, pricing-policy acknowledgement, and extra acknowledgement for high-value orders. | Budget checks use item subtotal only and disclose that delivery fees and taxes are excluded. |
| M6: evaluation | Deterministic evaluator executes all 40 official intents against MCP and PostgreSQL and records honest reports. | The latest retained run scored 35/40; five cases lack matching catalogue items. The evaluator is deterministic and does not measure model quality. |

Voice input is a browser-supported optional feature. It starts only after the user selects **Use voice**; typed chat does not start recognition and assistant responses do not autoplay. Preference memory, Hinglish, and live delivery tracking are not claimed as implemented.

### Issuing an evaluation token

Set `EVAL_TOKEN_SECRET` to a random value of at least 32 characters in the server environment. The endpoint is disabled when unset. Keep this secret server-side and send it only to trusted evaluation tooling. It is separate from `BETTER_AUTH_SECRET` and from customer sign-in.

Send the required profile as JSON with the evaluation secret as a Bearer token:

```http
POST /api/eval/token
Authorization: Bearer <EVAL_TOKEN_SECRET>
Content-Type: application/json

{
  "name": "Evaluation User",
  "address": "123 Example Street, Bengaluru",
  "city": "Bengaluru",
  "diet": "veg",
  "allergens": [],
  "budget": 1000
}
```

The response contains a short-lived `token` for authenticated MCP calls and an `expiresAt` timestamp. It creates a separate evaluation identity and cannot access another user’s cart or orders. Use the token as the Bearer credential for the MCP endpoint; do not place it in client-side code or reports.

### Genie chat and order confirmation

The authenticated `/api/chat` route streams through the AI SDK's official `@ai-sdk/groq` provider. It uses the server-only `GROQ_API_KEY` and `AI_MODEL` configuration. The model receives seven commerce tools through the official MCP TypeScript SDK's in-process client/server transport, bound to the current authenticated user; `place_order` is deliberately not exposed to the model. The order preview card's explicit confirmation button calls `/api/genie/order-confirmation`, which derives the user from the Better Auth session and invokes the existing MCP `place_order` tool with the server-issued confirmation ID and any required high-value acknowledgement.

The chat route validates customer-authored messages, limits conversation length, streams model output, and applies server-side request constraints again before cart additions. It deliberately discards browser-supplied assistant messages and tool results, which are not authoritative. Short-lived HMAC-signed context is bound to the authenticated user and conversation and stores verified restaurant/menu references; it is context, not authorization. Profile diet/allergens and city remain enforced. Search price and spice filters come from the latest request; dietary and allergen safeguards remain active across turns. Menu/restaurant descriptions are omitted from model-facing menu results; returned catalogue fields are still treated as untrusted data. The assistant has no API for changing a delivery address and cannot place an order without the explicit UI confirmation action.

The chat composer supports optional voice input in browsers that expose the Web Speech Recognition API. Recognition starts only after **Use voice** is clicked. Recognized text remains editable before sending. There is no response speech synthesis or autoplay. Voice input uses the same authenticated chat and backend cart as typed text.

For deterministic conversation-policy tests, run `pnpm test:conversation`. The live PostgreSQL/MCP-backed cart and dataset tests require the isolated test identities and the `twiggy_genie` database:

```powershell
pnpm test:conversation:integration
```

These tests do not call an AI model. Real model-backed conversational tests require a valid `GROQ_API_KEY` and an available Groq model. They must be reported separately from deterministic results; unavailable model credentials are not treated as a successful model test. Groq free-tier quotas and rate limits apply.

Run the separate conversational evaluation against the live, isolated test identities and official catalogue with:

```powershell
pnpm eval:conversation
```

It exercises the deterministic safety and multi-turn workflows over MCP and writes timestamped JSON/Markdown results. If `GROQ_API_KEY` is configured, it additionally sends a small representative set of real model-backed search, multi-turn cart, and untrusted-description/confirmation scenarios using the same Groq model, tools, and system instructions as `/api/chat`; it does not send the official 40 intents to the model. Deterministic and Groq-backed scores are reported separately. Model cost is unavailable unless the provider supplies directly priced usage; token counts are not converted to invented cost estimates. The runner verifies the `twiggy_genie` database and cleans up only its own temporary identities and records.

Earlier deterministic-only conversational run (2026-12-25): 6/6 passed (100%), 0 constraint violations, 2.33 assistant-visible tool calls/task, and 58.88 ms average scenario latency. Its [Markdown report](./reports/conversation/conversation-2026-12-25T07-51-18-696Z.md) and [JSON report](./reports/conversation/conversation-2026-12-25T07-51-18-696Z.json) are retained as historical results.

Latest live Groq verification remains pending after daily quota exhaustion. The previous completed model-backed run passed 2/9 scenarios; a later quota-blocked run recorded no successful scenarios. A live run after the evaluator's no-retry changes has not been verified. See the [later corrective evaluation report](./reports/evaluation/phase6-corrective-2026-12-25T10-29-22Z.md) for details.

## Evaluation

Run all 40 official sample intents against the actual MCP Streamable HTTP client/server handler and PostgreSQL-backed commerce tools:

```powershell
pnpm eval -- --dataset-dir "C:\path\to\twiggy_genie_v1"
```

The directory must contain the official `intents.json`. Reports are written as timestamped JSON and Markdown files in `reports/evaluation` (or the directory supplied with `--report-dir` / `EVAL_REPORT_DIR`). Before writes, the runner verifies the database name is `twiggy_genie` and that the official catalogue has 120 restaurants and 3,000 dishes. It creates unique temporary users, runs each intent through MCP, and removes only records associated with those users. It does not reset the database, use real payment/delivery integrations, or place an order; checkout-like workflows stop after preview, and an invalid confirmation is tested separately.

The current evaluator uses a deterministic intent-to-tool adapter. It exercises the real MCP transport, authentication, and database-backed guardrails, but does not call the conversational Genie model and therefore does not measure natural-language model quality. Model and priced tool costs are reported as unavailable rather than estimated. The measured results for the latest full run are recorded below.

### Latest retained evaluation results

The retained official deterministic evaluation ran all 40 intents and scored **35/40 (87.5%)**. This is a historical result from before the current demo-pricing policy; it does not validate current checkout behavior. It reported **zero diet, allergen, or budget violations**, and **40/40 invalid confirmation probes were rejected**. The five known catalogue coverage failures are intent IDs **5, 15, 20, 29, and 34**: the catalogue lacks the requested matching paneer/chicken biryani or qualifying dessert items for those city/profile constraints. They remain failures; no expected outcomes or catalogue records were changed to force a pass.

The deterministic conversational evaluation passed **6/6** scenarios in the 2026-12-26 run. The live Groq evaluation passed **1/9**: restaurant search succeeded, then the provider returned HTTP 429 while adding a dish; later scenarios were not attempted. No cart mutation or order was claimed from that incomplete run. The overall evaluation is **not a pass**. See the [2026-12-26 report](./reports/conversation/conversation-2026-12-26T12-53-47-863Z.md).

The current official 40-intent run could not be repeated because the required `intents.json` file was not available in this workspace or the documented default dataset folder. The retained 35/40 result above is historical and must not be read as current verification.

Order tracking uses a simulated status lifecycle based on elapsed time and estimated delivery time. It does not receive live updates from a restaurant or delivery integration.

Reports: [phase 6 evaluation](./reports/evaluation/phase-6-evaluation-2026-12-25.md) · [later corrective evaluation and quota status](./reports/evaluation/phase6-corrective-2026-12-25T10-29-22Z.md) · [deterministic conversational evaluation](./reports/conversation/conversation-2026-12-25T10-29-22-325Z.md).

## Checks

```powershell
pnpm test:importer
pnpm test:commerce
pnpm test:mcp
pnpm test:evaluation
pnpm exec tsc --noEmit
pnpm build
```

Database-backed verification on 2026-12-26:

```powershell
pnpm test:conversation:integration
pnpm test:mcp:integration
```

The final `pnpm test` run passed 57 tests. The conversation integration command had previously passed 3 database-backed tests covering restaurant search, menus, cart additions/removals, and switching. The MCP integration command had previously passed 3 tests before cancellation-protection assertions were added; the final rerun was blocked because the sandbox denied worker startup and the approval reviewer rejected the database-mutating test suite under the no-database-modification constraint. `pnpm exec tsc --noEmit` and `pnpm build` passed on the final source. Browser E2E was not run because no browser automation tool is available in this workspace. The repository contains no configured public deployment URL, so production auth, database connectivity, and external MCP access remain unverified. `EVAL_TOKEN_SECRET` is unset in the current local environment, so `/api/eval/token` is disabled there.
