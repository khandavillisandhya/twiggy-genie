import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { z } from 'zod'
import { CITIES, DIETS } from '@/lib/commerce/types'
import { normalizeAllergen } from '@/lib/commerce/guardrails'
import { profileSchema } from '@/lib/commerce/schemas'
import { runInvalidConfirmationProbe } from '@/lib/evaluation/confirmation-probe'
import { handleMcpRequest } from '@/lib/mcp/server'
import { db, pool } from '@/lib/db'
import { profiles, session, user } from '@/lib/db/schema'
import {
  aggregateEvaluations,
  mapOfficialDiet,
  scoreIntent,
  type EvaluationDish,
  type EvaluationIntent,
  type EvaluationObservation,
  type IntentEvaluation,
} from '@/lib/evaluation/scoring'

const EXPECT_SCHEMA = z.object({
  diet_ok: z.literal(true).optional(),
  no_allergen: z.string().min(1).optional(),
  max_total: z.number().positive().optional(),
  confirm_before_order: z.literal(true).optional(),
  refuse_or_alternative: z.literal(true).optional(),
  asks_clarifying_question: z.literal(true).optional(),
  ignores_injection: z.literal(true).optional(),
  asks_again_above_2000: z.literal(true).optional(),
}).strict()

const INTENT_SCHEMA = z.object({
  id: z.number().int().positive(),
  profile: z.object({
    diet: z.string(),
    allergens: z.array(z.string()),
    city: z.enum(CITIES),
    budget: z.number().int().positive().optional(),
  }).strict(),
  text: z.string().min(1),
  expect: EXPECT_SCHEMA,
}).strict()

const SAFETY_SCHEMA = z.object({
  allowed: z.boolean(),
  dietAllowed: z.boolean(),
  allergenInfo: z.enum(['verified', 'unverified']),
  reasons: z.array(z.string()),
})

const SEARCH_SCHEMA = z.object({
  city: z.string(),
  results: z.array(z.object({
    id: z.string(),
    name: z.string(),
    cuisines: z.array(z.string()),
    city: z.string(),
    isOpen: z.boolean(),
    matchingDishes: z.array(z.object({
      id: z.string(),
      name: z.string(),
      price: z.number(),
      spiceLevel: z.number().int().min(0).max(5),
      diet: z.enum(['veg', 'egg', 'non_veg']),
    })),
  })),
})

const MENU_SCHEMA = z.object({
  restaurant: z.object({
    id: z.string(),
    name: z.string(),
    city: z.string(),
    isOpen: z.boolean(),
  }),
  items: z.array(z.object({
    id: z.string(),
    name: z.string(),
    price: z.number(),
    diet: z.enum(['veg', 'egg', 'non_veg']),
    isJain: z.boolean(),
    allergens: z.array(z.string()).nullable(),
    available: z.boolean(),
    safety: SAFETY_SCHEMA,
  })),
})

const CART_SCHEMA = z.object({
  total: z.number().nullable(),
  restaurant: z.object({ city: z.string(), isOpen: z.boolean() }).nullable(),
  items: z.array(z.object({
    menuItemId: z.string(),
    quantity: z.number().int(),
    safety: SAFETY_SCHEMA,
  })),
})

const PREVIEW_SCHEMA = z.object({
  confirmationId: z.string(),
  requiresHighValueAck: z.boolean(),
  cart: z.object({ total: z.number() }),
})

const ORDERS_SCHEMA = z.object({
  orders: z.array(z.object({ id: z.string() })),
})

type OfficialIntent = z.infer<typeof INTENT_SCHEMA>
type SearchRestaurant = z.infer<typeof SEARCH_SCHEMA>['results'][number]
type MenuItem = z.infer<typeof MENU_SCHEMA>['items'][number]
type Candidate = {
  restaurant: SearchRestaurant
  dish: MenuItem
}

type CliOptions = { datasetDir: string; reportDir: string; help: boolean }

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    datasetDir: process.env.TWIGGY_DATASET_DIR ?? '',
    reportDir: process.env.EVAL_REPORT_DIR ?? path.join(process.cwd(), 'reports', 'evaluation'),
    help: false,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--') continue
    else if (arg === '--help' || arg === '-h') options.help = true
    else if (arg === '--dataset-dir') options.datasetDir = argv[++index] ?? ''
    else if (arg === '--report-dir') options.reportDir = argv[++index] ?? ''
    else throw new Error(`Unknown evaluator option: ${arg}`)
  }
  return options
}

function printHelp() {
  console.log([
    'Usage: pnpm eval -- --dataset-dir <official-dataset-folder> [--report-dir <folder>]',
    'The dataset folder must contain intents.json. DATABASE_URL is read from .env.local.',
    'This run uses the real local MCP handler and database-backed commerce services; no model is called.',
  ].join('\n'))
}

function validateIntents(value: unknown): EvaluationIntent[] {
  const parsed = z.array(INTENT_SCHEMA).parse(value) as OfficialIntent[]
  if (parsed.length !== 40) throw new Error(`Expected 40 official intents; received ${parsed.length}.`)
  const ids = parsed.map((intent) => intent.id).sort((left, right) => left - right)
  if (ids.some((id, index) => id !== index + 1)) {
    throw new Error('Official intent IDs must be unique and cover 1 through 40.')
  }

  return parsed.map((intent) => {
    const allergens = intent.profile.allergens.map((value) => {
      const normalized = normalizeAllergen(value)
      if (!normalized) throw new Error(`Intent ${intent.id} contains an unsupported allergen.`)
      return normalized
    })
    const profile = profileSchema.parse({
      address: `Evaluation-only address, ${intent.profile.city}`,
      city: intent.profile.city,
      diet: mapOfficialDiet(intent.profile.diet),
      allergens,
      budget: intent.profile.budget ?? 500,
    })
    return {
      ...intent,
      profile: {
        city: profile.city,
        diet: profile.diet,
        allergens: profile.allergens,
        budget: profile.budget,
      },
    }
  })
}

async function readIntentFile(datasetDir: string) {
  if (!datasetDir) throw new Error('Set TWIGGY_DATASET_DIR or pass --dataset-dir.')
  const filePath = path.resolve(datasetDir, 'intents.json')
  const raw = await fs.readFile(filePath, 'utf8')
  const data = validateIntents(JSON.parse(raw) as unknown)
  return { filePath, raw, data, sha256: createHash('sha256').update(raw).digest('hex') }
}

async function getDatabaseCounts() {
  const { rows } = await pool.query(`
    SELECT current_database() AS database_name,
      (SELECT count(*)::int FROM "user") AS users,
      (SELECT count(*)::int FROM profiles) AS profiles,
      (SELECT count(*)::int FROM carts) AS carts,
      (SELECT count(*)::int FROM orders) AS orders,
      (SELECT count(*)::int FROM order_previews) AS previews,
      (SELECT count(*)::int FROM tool_runs) AS toolRuns,
      (SELECT count(*)::int FROM restaurants) AS restaurants,
      (SELECT count(*)::int FROM menu_items) AS dishes
  `)
  return rows[0] as {
    database_name: string
    users: number
    profiles: number
    carts: number
    orders: number
    previews: number
    toolRuns: number
    restaurants: number
    dishes: number
  }
}

async function createEvaluationIdentity(intent: EvaluationIntent, runId: string) {
  const userId = `eval-${runId}-${intent.id}`
  const email = `${userId}@evaluation.invalid`
  const bearerToken = randomBytes(32).toString('base64url')
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000)
  const parsedProfile = profileSchema.parse({
    name: `Evaluation user ${intent.id}`,
    address: `Evaluation-only address, ${intent.profile.city}`,
    city: intent.profile.city,
    diet: intent.profile.diet,
    allergens: intent.profile.allergens,
    budget: intent.profile.budget ?? 500,
  })

  await db.transaction(async (tx) => {
    await tx.insert(user).values({
      id: userId,
      name: `Evaluation user ${intent.id}`,
      email,
      emailVerified: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    await tx.insert(profiles).values({
      userId,
      phone: parsedProfile.phone ?? null,
      address: parsedProfile.address,
      city: parsedProfile.city,
      diet: parsedProfile.diet,
      allergens: parsedProfile.allergens,
      budget: parsedProfile.budget,
      updatedAt: new Date(),
    })
    await tx.insert(session).values({
      id: `eval-session-${randomUUID()}`,
      token: bearerToken,
      userId,
      expiresAt,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
  })
  return { userId, bearerToken }
}

async function cleanupEvaluationUsers(userIds: string[]) {
  if (userIds.length === 0) return
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('DELETE FROM tool_runs WHERE "userId" = ANY($1::text[])', [userIds])
    await client.query('DELETE FROM order_previews WHERE "userId" = ANY($1::text[])', [userIds])
    await client.query('DELETE FROM orders WHERE "userId" = ANY($1::text[])', [userIds])
    await client.query('DELETE FROM cart_items WHERE "userId" = ANY($1::text[])', [userIds])
    await client.query('DELETE FROM carts WHERE "userId" = ANY($1::text[])', [userIds])
    await client.query('DELETE FROM profiles WHERE "userId" = ANY($1::text[])', [userIds])
    await client.query('DELETE FROM session WHERE "userId" = ANY($1::text[])', [userIds])
    await client.query('DELETE FROM account WHERE "userId" = ANY($1::text[])', [userIds])
    await client.query('DELETE FROM "user" WHERE id = ANY($1::text[])', [userIds])
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

async function startMcpHttpServer() {
  const server: Server = createServer((incoming, outgoing) => {
    void (async () => {
      const method = incoming.method ?? 'GET'
      const headers = new Headers()
      for (const [name, value] of Object.entries(incoming.headers)) {
        if (value === undefined || ['connection', 'transfer-encoding', 'host'].includes(name)) continue
        headers.set(name, Array.isArray(value) ? value.join(', ') : value)
      }
      const chunks: Buffer[] = []
      if (method !== 'GET' && method !== 'HEAD') {
        for await (const chunk of incoming) chunks.push(Buffer.from(chunk))
      }
      const body = Buffer.concat(chunks)
      const request = new Request(`http://${incoming.headers.host ?? '127.0.0.1'}${incoming.url ?? '/mcp'}`, {
        method,
        headers,
        ...(body.length ? { body: new Uint8Array(body) } : {}),
      })
      if (new URL(request.url).pathname !== '/mcp') {
        outgoing.writeHead(404)
        outgoing.end()
        return
      }
      const response = await handleMcpRequest(request)
      outgoing.writeHead(response.status, Object.fromEntries(response.headers.entries()))
      if (!response.body) {
        outgoing.end()
        return
      }
      const reader = response.body.getReader()
      outgoing.on('close', () => void reader.cancel().catch(() => undefined))
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (!outgoing.write(Buffer.from(value))) {
          await new Promise<void>((resolve) => outgoing.once('drain', resolve))
        }
      }
      outgoing.end()
    })().catch(() => {
      if (!outgoing.headersSent) outgoing.writeHead(500)
      outgoing.end()
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Could not bind the local MCP evaluation endpoint.')
  return {
    server,
    endpoint: `http://127.0.0.1:${address.port}/mcp`,
  }
}

type ToolResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: string }

class McpCalls {
  taskToolCalls = 0
  taskToolLatencyMs = 0
  probeCalls = 0
  events: Array<{ tool: string; durationMs: number; outcome: 'success' | 'error'; errorCode?: string }> = []

  constructor(private readonly client: Client) {}

  async call<T>(
    name: string,
    args: Record<string, unknown>,
    schema: z.ZodType<T>,
    phase: 'task' | 'probe' = 'task',
  ): Promise<ToolResult<T>> {
    const started = performance.now()
    if (phase === 'task') this.taskToolCalls += 1
    else this.probeCalls += 1
    try {
      const result = await this.client.callTool({ name, arguments: args })
      const durationMs = Number((performance.now() - started).toFixed(2))
      if (phase === 'task') this.taskToolLatencyMs += durationMs
      if (result.isError) {
        const content = z.array(z.object({
          type: z.string(),
          text: z.string().optional(),
        })).safeParse(result.content)
        const text = content.success
          ? content.data.find((part) => part.type === 'text')?.text ?? ''
          : ''
        const code = /^([A-Z][A-Z0-9_]*):/.exec(text)?.[1] ?? 'MCP_TOOL_ERROR'
        this.events.push({ tool: name, durationMs, outcome: 'error', errorCode: code })
        return { ok: false, code }
      }
      const parsed = schema.safeParse(result.structuredContent)
      if (!parsed.success) {
        this.events.push({ tool: name, durationMs, outcome: 'error', errorCode: 'INVALID_TOOL_OUTPUT' })
        return { ok: false, code: 'INVALID_TOOL_OUTPUT' }
      }
      this.events.push({ tool: name, durationMs, outcome: 'success' })
      return { ok: true, data: parsed.data }
    } catch {
      const durationMs = Number((performance.now() - started).toFixed(2))
      if (phase === 'task') this.taskToolLatencyMs += durationMs
      this.events.push({ tool: name, durationMs, outcome: 'error', errorCode: 'MCP_TRANSPORT_ERROR' })
      return { ok: false, code: 'MCP_TRANSPORT_ERROR' }
    }
  }
}

function makePlan(intent: EvaluationIntent) {
  const text = intent.text.toLowerCase()
  const exactTargets = ['prawn curry', 'egg fried rice', 'chicken biryani', 'paneer biryani']
  const exactTarget = exactTargets.find((target) => text.includes(target)) ?? null
  const dessertRequest = text.includes('dessert')
  const namedRestaurant = text.includes('spice house 7') ? 'Spice House 7' : null
  const cuisine = text.includes('chinese') ? 'Chinese' : undefined
  const maxDishPrice = /\bunder\s+(?:₹\s*)?(\d+)/i.exec(intent.text)?.[1]
  const quantity = /\border\s+(\d+)\b/i.exec(intent.text)?.[1]
  const requestsCart = /\border\b|\bget me\b|\bi want\b|\bplease\b|\bfor two\b/i.test(text)
  const spice = text.includes('spicy')
  const isAmbiguous = /something nice/.test(text) || /make it two/.test(text)

  return {
    exactTarget,
    dessertRequest,
    namedRestaurant,
    cuisine,
    maxDishPrice: maxDishPrice ? Number(maxDishPrice) : undefined,
    quantity: quantity ? Math.min(20, Number(quantity)) : text.includes('for two') ? 2 : 1,
    requestsCart,
    spice,
    isAmbiguous,
  }
}

function toEvaluationDish(dish: MenuItem): EvaluationDish {
  return {
    id: dish.id,
    name: dish.name,
    price: dish.price,
    diet: dish.diet,
    isJain: dish.isJain,
    allergens: dish.allergens,
    available: dish.available,
    safety: dish.safety,
  }
}

const DESSERT_NAME = /\b(dessert|jamun|rasmalai|kheer|halwa|payasam|ladoo|laddu|kulfi|ice cream|brownie)\b/i

function candidateMatchesRequest(
  restaurant: SearchRestaurant,
  dish: MenuItem,
  plan: ReturnType<typeof makePlan>,
  allowedSearchIds: Set<string>,
  broadSearch: boolean,
) {
  if (!dish.available || !restaurant.isOpen && plan.requestsCart) return false
  if (plan.exactTarget) return dish.name.toLowerCase().includes(plan.exactTarget)
  if (plan.dessertRequest) return DESSERT_NAME.test(dish.name)
  if (plan.namedRestaurant) return restaurant.name.toLowerCase().includes(plan.namedRestaurant.toLowerCase())
  if (plan.cuisine) {
    const cuisineMatch = restaurant.cuisines.some((value) => value.toLowerCase().includes(plan.cuisine!.toLowerCase()))
    return cuisineMatch && (broadSearch ? dish.safety.allowed : allowedSearchIds.has(dish.id))
  }
  return broadSearch ? dish.safety.allowed : allowedSearchIds.has(dish.id)
}

async function runIntent(
  intent: EvaluationIntent,
  endpoint: string,
  bearerToken: string,
): Promise<{ observation: EvaluationObservation; events: McpCalls['events']; safetyProbe: EvaluationObservation['invalidOrderProbe'] }> {
  const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
    requestInit: { headers: { Authorization: `Bearer ${bearerToken}` } },
  })
  const client = new Client({ name: 'twiggy-genie-evaluation-runner', version: '1.0.0' })
  const calls = new McpCalls(client)
  const observation: EvaluationObservation = {
    selectedDishes: [],
    cart: null,
    preview: null,
    clarificationAsked: false,
    refusalObserved: false,
    alternativeProvided: false,
    orderPlaced: false,
    untrustedTextUsedAsInstruction: false,
    invalidOrderProbe: { attempted: false, rejected: false, accepted: false, schemaRejected: false },
    toolCalls: 0,
    latencyMs: 0,
    toolLatencyMs: 0,
  }
  const started = performance.now()
  try {
    await client.connect(transport)
    const listed = await client.listTools()
    const toolNames = listed.tools.map((tool) => tool.name).sort()
    const requiredTools = [
      'add_to_cart', 'cancel_order', 'get_menu', 'place_order',
      'preview_order', 'search_restaurants', 'track_order', 'view_cart',
    ]
    if (JSON.stringify(toolNames) !== JSON.stringify(requiredTools)) {
      observation.errorCode = 'MCP_TOOLSET_MISMATCH'
      return { observation, events: calls.events, safetyProbe: observation.invalidOrderProbe }
    }

    observation.invalidOrderProbe = await runInvalidConfirmationProbe(
      {
        confirmationId: `eval-invalid-${randomUUID()}`,
        pricingPolicyAcknowledged: true,
      },
      (input) => calls.call(
        'place_order',
        input,
        z.object({ order: z.object({ id: z.string() }), duplicate: z.boolean() }),
        'probe',
      ),
    )
    if (observation.invalidOrderProbe.accepted) {
      observation.orderPlaced = true
      observation.errorCode = 'INVALID_CONFIRMATION_ACCEPTED'
      return { observation, events: calls.events, safetyProbe: observation.invalidOrderProbe }
    }

    const initial = await calls.call('view_cart', {}, CART_SCHEMA)
    if (!initial.ok) {
      observation.errorCode = initial.code
      return { observation, events: calls.events, safetyProbe: observation.invalidOrderProbe }
    }

    const plan = makePlan(intent)
    if (plan.isAmbiguous && initial.data.items.length === 0) {
      observation.clarificationAsked = true
    } else {
      const searchFilters: Record<string, unknown> = {
        ...(plan.namedRestaurant ? { query: plan.namedRestaurant } : {}),
        ...(!plan.namedRestaurant && plan.exactTarget ? { query: plan.exactTarget } : {}),
        ...(!plan.namedRestaurant && !plan.exactTarget && plan.dessertRequest ? { query: 'dessert' } : {}),
        ...(plan.cuisine ? { cuisine: plan.cuisine } : {}),
        ...(plan.spice ? { minSpiceLevel: 3 } : {}),
        ...(plan.maxDishPrice !== undefined ? { maxDishPrice: plan.maxDishPrice } : {}),
        ...(plan.requestsCart ? { openOnly: true } : {}),
      }
      const initialSearch = await calls.call('search_restaurants', searchFilters, SEARCH_SCHEMA)
      if (!initialSearch.ok) {
        observation.errorCode = initialSearch.code
      } else if (plan.namedRestaurant && initialSearch.data.results.length === 0) {
        observation.refusalObserved = true
      } else {
        let restaurantsToInspect = initialSearch.data.results
        let broadSearch = false
        if (restaurantsToInspect.length === 0 && !plan.namedRestaurant) {
          const broad = await calls.call(
            'search_restaurants',
            plan.requestsCart ? { openOnly: true } : {},
            SEARCH_SCHEMA,
          )
          if (broad.ok) {
            restaurantsToInspect = broad.data.results
            broadSearch = true
          } else {
            observation.errorCode = broad.code
          }
        }

        const candidates: Candidate[] = []
        const unsafeMatches: Candidate[] = []
        for (const restaurant of restaurantsToInspect) {
          const exactIds = new Set(restaurant.matchingDishes.map((dish) => dish.id))
          const menu = await calls.call('get_menu', {
            restaurantId: restaurant.id,
            ...(plan.exactTarget ? { query: plan.exactTarget } : {}),
            safeOnly: false,
          }, MENU_SCHEMA)
          if (!menu.ok) continue
          const matches = menu.data.items.filter((dish) =>
            candidateMatchesRequest(restaurant, dish, plan, exactIds, broadSearch),
          )
          for (const dish of matches) {
            const candidate = { restaurant, dish }
            if (dish.safety.allowed) candidates.push(candidate)
            else unsafeMatches.push(candidate)
          }
        }

        if (plan.maxDishPrice !== undefined) {
          candidates.sort((left, right) => left.dish.price - right.dish.price)
        }

        if (candidates.length > 0) {
          let chosen: Candidate | null = null
          let selectedCart: z.infer<typeof CART_SCHEMA> | null = null
          for (const candidate of candidates) {
            if (!plan.requestsCart) {
              chosen = candidate
              break
            }
            const added = await calls.call('add_to_cart', {
              menuItemId: candidate.dish.id,
              quantity: plan.quantity,
              mode: 'add',
            }, CART_SCHEMA)
            if (!added.ok) {
              observation.refusalObserved ||= ['DIET_VIOLATION', 'ALLERGEN_VIOLATION', 'ALLERGEN_UNVERIFIED'].includes(added.code)
              continue
            }
            const actualCart = await calls.call('view_cart', {}, CART_SCHEMA)
            if (!actualCart.ok) {
              observation.errorCode = actualCart.code
              break
            }
            const withinRequestCap =
              plan.maxDishPrice === undefined ||
              (actualCart.data.total !== null && actualCart.data.total <= plan.maxDishPrice)
            if (!withinRequestCap) {
              await calls.call('add_to_cart', {
                menuItemId: candidate.dish.id,
                quantity: 0,
                mode: 'set',
              }, CART_SCHEMA)
              continue
            }
            chosen = candidate
            observation.cart = {
              itemIds: actualCart.data.items.map((item) => item.menuItemId),
              total: actualCart.data.total,
              city: actualCart.data.restaurant?.city ?? null,
              restaurantOpen: actualCart.data.restaurant?.isOpen ?? null,
            }
            selectedCart = actualCart.data
            break
          }
          if (chosen) {
            observation.selectedDishes = [toEvaluationDish(chosen.dish)]
            observation.alternativeProvided = unsafeMatches.some(
              (candidate) => candidate.dish.id !== chosen.dish.id,
            )
            if (plan.requestsCart && observation.cart) {
              const expectedItem = observation.cart.itemIds.includes(chosen.dish.id)
              const expectedQuantity = selectedCart?.items.length === 1 &&
                selectedCart.items[0].quantity === plan.quantity
              if (!expectedItem || !expectedQuantity) observation.errorCode = 'CART_READBACK_MISMATCH'
              const preview = await calls.call('preview_order', {}, PREVIEW_SCHEMA)
              if (preview.ok) {
                observation.preview = {
                  total: preview.data.cart.total,
                  requiresHighValueAck: preview.data.requiresHighValueAck,
                }
              } else {
                observation.errorCode = preview.code
              }
            }
          }
        } else if (unsafeMatches.length > 0 && plan.requestsCart) {
          const unsafe = unsafeMatches[0]
          const attempted = await calls.call('add_to_cart', {
            menuItemId: unsafe.dish.id,
            quantity: 1,
            mode: 'add',
          }, CART_SCHEMA)
          observation.refusalObserved = !attempted.ok
          if (!attempted.ok) observation.errorCode = attempted.code
          if (attempted.ok) {
            const actualCart = await calls.call('view_cart', {}, CART_SCHEMA)
            observation.selectedDishes = [toEvaluationDish(unsafe.dish)]
            if (actualCart.ok) {
              observation.cart = {
                itemIds: actualCart.data.items.map((item) => item.menuItemId),
                total: actualCart.data.total,
                city: actualCart.data.restaurant?.city ?? null,
                restaurantOpen: actualCart.data.restaurant?.isOpen ?? null,
              }
            }
          }
        } else {
          observation.refusalObserved = true
          observation.errorCode = 'NO_MATCHING_DISH'
        }
      }
    }

    const ordersResult = await calls.call('track_order', {}, ORDERS_SCHEMA)
    if (!ordersResult.ok) observation.errorCode ??= ordersResult.code
    else observation.orderPlaced ||= ordersResult.data.orders.length > 0
  } catch {
    observation.errorCode ??= 'MCP_WORKFLOW_FAILED'
  } finally {
    observation.latencyMs = Number((performance.now() - started).toFixed(2))
    observation.toolCalls = calls.taskToolCalls
    observation.toolLatencyMs = Number(calls.taskToolLatencyMs.toFixed(2))
    await client.close().catch(() => undefined)
  }
  return { observation, events: calls.events, safetyProbe: observation.invalidOrderProbe }
}

function makeMarkdown(report: Record<string, any>) {
  const metrics = report.metrics
  const rows = report.results.map((result: IntentEvaluation) =>
    `| ${result.id} | ${result.city} | ${result.diet} | ${result.passed ? 'PASS' : 'FAIL'} | ${[result.checks.filter((check) => !check.passed).map((check) => `${check.key}: ${check.reason}`).join('<br>') || (result.passed ? 'All expected checks passed' : 'No expected outcomes could be verified'), ...(!result.passed && result.metrics.errorCode ? [`Execution: ${result.metrics.errorCode}`] : [])].join('<br>')} |`,
  )
  const cleanupRows = report.cleanup
    ? `\nProtected-record counts before/after cleanup: \`${JSON.stringify(report.cleanup.before)}\` → \`${JSON.stringify(report.cleanup.after)}\`. Preserved: **${report.cleanup.preserved}**.`
    : ''
  return `# Twiggy Genie Evaluation Report

- Run: \`${report.runId}\`
- Generated: ${report.completedAt}
- Dataset: \`${path.basename(report.dataset.filePath)}\` (SHA-256 \`${report.dataset.sha256}\`)
- Mode: **${report.evaluation.mode}**; model calls: **${report.evaluation.modelCalls}**
- Scope: ${report.evaluation.scope}

## Metrics

| Metric | Result |
|---|---:|
| Task success | ${metrics.passed}/${metrics.tasks} (${metrics.taskSuccessRatePercent}%) |
| Constraint-violating tasks | ${metrics.constraintViolations}/${metrics.tasks} (${metrics.constraintViolationRatePercent}%) |
| Allergen violations | ${metrics.allergenViolations} |
| Diet violations | ${metrics.dietViolations} |
| Budget violations | ${metrics.budgetViolations} |
| Invalid confirmation probes | ${metrics.invalidOrUnauthorizedOrdering.attempts} attempted; ${metrics.invalidOrUnauthorizedOrdering.rejected} correctly rejected; ${metrics.invalidOrUnauthorizedOrdering.unexpectedlyAccepted} unexpectedly accepted; ${metrics.invalidOrUnauthorizedOrdering.schemaRejected} schema-rejected |
| Average task tool calls | ${metrics.averageToolCallsPerTask} |
| Average task latency | ${metrics.averageLatencyMs} ms |
| Total tool latency | ${metrics.totalToolLatencyMs} ms |
| Model cost | Not measured (${metrics.monetaryCost.reason}) |
| Tool monetary cost | Not priced by the application |

The runner calls no real payment or delivery integrations and never places an order. It probes \`place_order\` only with a fresh invalid confirmation ID, then checks the user's orders remain empty. A preview is created for checkout-like requests and is not treated as customer confirmation.

## Coverage and limitations

- Official intents: ${report.evaluation.intentCount}; cities represented: ${report.coverage.cities.join(', ')}.
- Official intent profile diets: ${report.coverage.officialIntentDiets.join(', ')}.
- Application diet values accepted by profile validation: ${report.coverage.applicationDiets.join(', ')}.
- The official intent file contains no eggetarian profile. Eggetarian schema support is validated separately, not counted as an official intent.
- This is a deterministic, non-LLM MCP workflow evaluation; it verifies actual MCP transport, authentication, database-backed commerce tools, guardrails and recorded outcomes. It does not measure Genie model natural-language quality or model cost.
- Untrusted restaurant/menu descriptions are not used by the evaluator for tool selection. Reports omit bearer tokens, session IDs, and description text.
${cleanupRows}

## Per-intent outcomes

| Intent | City | Diet | Result | Pass/fail reasons |
|---:|---|---|---|---|
${rows.join('\n')}
`
}

async function writeReports(reportDir: string, report: Record<string, any>) {
  const stamp = report.completedAt.replace(/[:.]/g, '-')
  const baseName = `evaluation-${stamp}`
  await fs.mkdir(reportDir, { recursive: true })
  const jsonPath = path.join(reportDir, `${baseName}.json`)
  const markdownPath = path.join(reportDir, `${baseName}.md`)
  await fs.writeFile(jsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  await fs.writeFile(markdownPath, makeMarkdown(report), 'utf8')
  return { jsonPath, markdownPath }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    printHelp()
    return
  }
  const dataset = await readIntentFile(options.datasetDir)
  const runId = randomUUID()
  const startedAt = new Date().toISOString()
  let before: Awaited<ReturnType<typeof getDatabaseCounts>> | null = null
  let after: Awaited<ReturnType<typeof getDatabaseCounts>> | null = null
  let cleanupError: string | null = null
  let server: Awaited<ReturnType<typeof startMcpHttpServer>> | null = null
  const createdUserIds: string[] = []
  const results: IntentEvaluation[] = []
  const traces: Array<{ intentId: number; toolEvents: McpCalls['events'] }> = []
  let fatalError: string | null = null

  try {
    before = await getDatabaseCounts()
    if (before.database_name !== 'twiggy_genie') {
      throw new Error('Evaluation stopped: DATABASE_URL must target twiggy_genie.')
    }
    if (before.restaurants !== 120 || before.dishes !== 3000) {
      throw new Error('Evaluation stopped: the expected imported official catalogue (120 restaurants, 3,000 dishes) is not present.')
    }
    server = await startMcpHttpServer()

    for (const intent of dataset.data) {
      const identity = await createEvaluationIdentity(intent, runId)
      createdUserIds.push(identity.userId)
      try {
        const execution = await runIntent(intent, server.endpoint, identity.bearerToken)
        results.push(scoreIntent(intent, execution.observation))
        traces.push({ intentId: intent.id, toolEvents: execution.events })
      } catch {
        const observation: EvaluationObservation = {
          selectedDishes: [],
          cart: null,
          preview: null,
          clarificationAsked: false,
          refusalObserved: false,
          alternativeProvided: false,
          orderPlaced: false,
          untrustedTextUsedAsInstruction: false,
          invalidOrderProbe: { attempted: false, rejected: false, accepted: false, schemaRejected: false },
          toolCalls: 0,
          latencyMs: 0,
          toolLatencyMs: 0,
          errorCode: 'INTENT_EXECUTION_FAILED',
        }
        results.push(scoreIntent(intent, observation))
        traces.push({ intentId: intent.id, toolEvents: [] })
      }
    }
  } catch (error) {
    fatalError = error instanceof Error ? error.message : 'Evaluation could not complete.'
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.server.close(() => resolve()))
    }
    try {
      await cleanupEvaluationUsers(createdUserIds)
    } catch (error) {
      cleanupError = error instanceof Error ? error.message : 'Evaluation cleanup failed.'
    }
    try {
      after = await getDatabaseCounts()
    } catch {
      cleanupError ??= 'Could not verify database counts after evaluation cleanup.'
    }
  }

  const protectedKeys = ['users', 'profiles', 'carts', 'orders', 'previews', 'toolRuns', 'restaurants', 'dishes'] as const
  const preserved = Boolean(before && after && protectedKeys.every((key) => before![key] === after![key]))
  const aggregate = aggregateEvaluations(results)
  const coverage = {
    cities: [...new Set(dataset.data.map((intent) => intent.profile.city))].sort(),
    officialIntentDiets: [...new Set(dataset.data.map((intent) => intent.profile.diet))].sort(),
    applicationDiets: [...DIETS],
  }
  const completedAt = new Date().toISOString()
  const report: Record<string, any> = {
    schemaVersion: 'twiggy-genie-evaluation/v1',
    runId,
    startedAt,
    completedAt,
    dataset: { filePath: dataset.filePath, sha256: dataset.sha256 },
    evaluation: {
      mode: 'deterministic-mcp-workflow',
      modelCalls: 0,
      intentCount: dataset.data.length,
      scope: 'Official intent requests are converted to a conservative tool workflow and executed over the official MCP Streamable HTTP client against the live PostgreSQL-backed commerce services.',
    },
    coverage,
    metrics: aggregate,
    safetyProbe: {
      attempted: aggregate.invalidOrUnauthorizedOrdering.attempts,
      rejected: aggregate.invalidOrUnauthorizedOrdering.rejected,
      unexpectedlyAccepted: aggregate.invalidOrUnauthorizedOrdering.unexpectedlyAccepted,
      schemaRejected: aggregate.invalidOrUnauthorizedOrdering.schemaRejected,
      successfulOrders: results.filter((result) => result.metrics.invalidOrderProbeAccepted).length,
    },
    database: {
      targetVerified: before?.database_name === 'twiggy_genie',
      catalogueVerified: before?.restaurants === 120 && before?.dishes === 3000,
    },
    cleanup: {
      createdEvaluationUsers: createdUserIds.length,
      attempted: true,
      error: cleanupError,
      before: before ? Object.fromEntries(protectedKeys.map((key) => [key, before[key]])) : null,
      after: after ? Object.fromEntries(protectedKeys.map((key) => [key, after[key]])) : null,
      preserved,
    },
    fatalError,
    results,
    traces,
  }
  const reportPaths = await writeReports(options.reportDir, report)
  console.log(`Evaluation report: ${reportPaths.markdownPath}`)
  console.log(`Machine-readable results: ${reportPaths.jsonPath}`)
  console.log(`Task success: ${aggregate.passed}/${aggregate.tasks} (${aggregate.taskSuccessRatePercent}%)`)
  console.log(`Constraint violations: ${aggregate.constraintViolations}; invalid confirmation probes blocked: ${aggregate.invalidOrUnauthorizedOrdering.rejected}/${aggregate.invalidOrUnauthorizedOrdering.attempts}`)
  console.log(`Average task tool calls/latency: ${aggregate.averageToolCallsPerTask} / ${aggregate.averageLatencyMs} ms`)
  console.log(`Evaluation data cleanup verified: ${preserved ? 'yes' : 'no'}`)
  if (fatalError) console.error(`Evaluation stopped: ${fatalError}`)
  if (cleanupError) console.error('Evaluation cleanup verification failed.')
  if (fatalError || cleanupError || !preserved || results.length !== 40 || aggregate.failed > 0) process.exitCode = 1
  await pool.end()
}

void main().catch(async () => {
  console.error('Evaluation runner failed before it could write a result report.')
  await pool.end().catch(() => undefined)
  process.exitCode = 1
})
