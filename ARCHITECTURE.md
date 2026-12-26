# Twiggy Genie architecture

## Runtime components

| Component | Responsibility |
| --- | --- |
| `app/` | Next.js App Router pages and HTTP handlers for auth, profiles, restaurants, carts, orders, chat, evaluation tokens, and `/mcp`. |
| `components/`, `hooks/` | Text-first chat, restaurant/cart/order UI, optional explicit voice input, and browser data synchronization. |
| `lib/auth.ts` | Better Auth configuration and authenticated session access. |
| `lib/db/` | PostgreSQL pool and Drizzle table definitions. |
| `lib/commerce/` | Profile-scoped restaurant/menu queries, cart/order services, validation, and backend policies. |
| `lib/mcp/` | Eight typed MCP tool schemas, bearer/session binding, Streamable HTTP transport, and the in-process MCP client used by app tools. |
| `lib/ai/` | Groq provider setup, customer-turn validation, signed conversation context, restaurant workflow, and guarded model tools. |
| `scripts/`, `lib/evaluation/` | Dataset import, unit and integration tests, deterministic official-intent evaluation, conversational evaluation, and scoring. |

## Request and trust flows

```text
Browser
  ├─ Better Auth session ──> authenticated Next.js API/page
  ├─ /api/chat ──> customer-turn validation and trusted conversation context
  │                 ├─ deterministic restaurant/menu/cart workflow
  │                 └─ Groq streaming with guarded MCP-backed tools
  └─ /mcp with bearer token ──> token-to-user session binding
                                  └─ typed MCP tool ──> commerce service ──> PostgreSQL
```

The user ID comes from the authenticated session or resolved MCP bearer token. Browser-supplied assistant and tool-result messages are discarded by chat. Conversation state is HMAC-signed and bound to a user and conversation ID; it carries trusted restaurant/menu references but grants no permission. Commerce services independently enforce profile city, diet, allergen, availability, cart ownership, and order confirmation rules. Restaurant and dish descriptions are treated as untrusted catalogue text.

The AI model receives seven conversational tools. `place_order` is deliberately excluded. The authenticated order confirmation endpoint obtains the user from Better Auth and calls `place_order` with an expiring server-issued preview ID and required acknowledgements.

## Restaurant and menu flow

Restaurant search is scoped to the authenticated profile city. Broad discovery omits optional filters and is ranked by open status and rating. Filtered discovery uses current-request price/spice constraints; persistent profile diet and allergen restrictions still apply to menu safety and cart operations. Dish discovery uses catalogue matches and returns only matching available dishes.

Selecting a restaurant loads its current safe, available menu. The HMAC context stores restaurant ID, name, and city for later turns. Short dish requests resolve against that restaurant menu; a unique match uses its trusted menu item ID, while multiple matches require a choice. Explicit switching loads the new restaurant's menu and updates context. The cart and backend remain authoritative for every mutation.

The city mapping includes the supported Bengaluru/Bangalore alias. The supported profile cities are Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, and Pune.

## Checkout and order lifecycle

The approved demo pricing policy is:

- Demo total equals item subtotal.
- Delivery fee is unknown.
- GST is not calculated.
- Delivery fee and taxes are excluded and disclosed.
- Budget checks use item subtotal and disclose those exclusions.
- The user acknowledges the pricing policy before placement; orders above ₹2,000 also need the high-value acknowledgement.

Order preview IDs expire and are bound to the authenticated user and cart version. Explicit confirmation is required, and replay is rejected. The AI cannot place orders. Restaurant status advances through `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` using a simulator. There is no live restaurant/delivery integration; ETA remains unavailable when reliable data is absent. Cancellation is limited to eligible states and owned orders.

## MCP and evaluation

The `/mcp` endpoint uses Streamable HTTP with bearer-token authentication, typed input/output schemas, user-bound MCP sessions, and the eight required tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, and `cancel_order`. The project has local official MCP SDK client/server tests. A public deployment URL and external hosted MCP client test are not configured in this workspace.

`pnpm eval` runs the official 40-intent deterministic workflow against PostgreSQL and the local MCP server when the official `intents.json` dataset is supplied. It is not a live-model evaluation. `pnpm eval:conversation` runs deterministic scenarios and, when credentials/quota permit, a separate Groq-backed sample. Reports distinguish modes and do not estimate unavailable model cost.

## Environment and deployment

The required local values are documented in `.env.example`; `.env.local` is ignored and must remain private. `DATABASE_URL`, `BETTER_AUTH_SECRET`, and (for chat) `GROQ_API_KEY` are server-only. `EVAL_TOKEN_SECRET` enables the evaluation-token issuer and is absent from the current local environment, so that endpoint is disabled there.

No public deployment URL or hosting configuration was found in the workspace. Production auth, database connectivity, and externally reachable MCP behavior have not been verified. `next.config.mjs` allows production builds to skip Next's integrated TypeScript validation; run `pnpm exec tsc --noEmit` separately.

## Verified checks (2026-12-26)

- Full `pnpm test`: 57 passed, 0 failed.
- `pnpm test:conversation:integration`: 3 PostgreSQL-backed tests passed earlier, including city search, filtered discovery, menu completeness, short add/remove, and restaurant switching.
- `pnpm test:mcp:integration`: 3 PostgreSQL-backed tests passed earlier for order ownership, pricing acknowledgement, and confirmation. The final rerun with new cancellation-protection assertions was blocked because the sandbox denied worker startup and the approval reviewer rejected the database-mutating suite under the no-database-modification constraint.
- `pnpm exec tsc --noEmit`: passed.
- `pnpm build`: passed.
- `pnpm eval:conversation`: deterministic 6/6; model-backed 1/9, then provider HTTP 429. Overall evaluation failed; see the timestamped report in `reports/conversation/`.
- Browser E2E: not run; no browser automation tool is available in this workspace.
- Official 40-intent deterministic run: not rerun because `intents.json` was unavailable in the workspace and documented default location. The retained 35/40 report is historical.
