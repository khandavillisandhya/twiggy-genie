import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, pool } from '../lib/db/index.ts'
import { orderPreviews, profiles, session, user } from '../lib/db/schema.ts'
import { handleMcpRequest } from '../lib/mcp/server.ts'

export const TEST_CITY = 'Bengaluru'

export const safetySchema = z.object({
  allowed: z.boolean(),
  dietAllowed: z.boolean(),
  allergenInfo: z.enum(['verified', 'unverified']),
  reasons: z.array(z.string()),
})

export const searchSchema = z.object({
  city: z.string(),
  results: z.array(z.object({
    id: z.string(),
    name: z.string(),
    city: z.string(),
    isOpen: z.boolean(),
    matchingDishes: z.array(z.object({
      id: z.string(),
      name: z.string(),
      price: z.number(),
      diet: z.enum(['veg', 'egg', 'non_veg']),
    })),
  })),
})

export const menuSchema = z.object({
  restaurant: z.object({ id: z.string(), city: z.string(), isOpen: z.boolean() }),
  items: z.array(z.object({
    id: z.string(),
    name: z.string(),
    price: z.number(),
    diet: z.enum(['veg', 'egg', 'non_veg']),
    available: z.boolean(),
    safety: safetySchema,
  })),
})

export const cartSchema = z.object({
  subtotal: z.number(),
  deliveryFee: z.number().nullable(),
  taxes: z.null(),
  total: z.number(),
  pricingDisclosure: z.string(),
  budget: z.number(),
  budgetStatus: z.enum(['within', 'over']),
  items: z.array(z.object({ menuItemId: z.string(), quantity: z.number().int() })),
  restaurant: z.object({ city: z.string(), isOpen: z.boolean() }).nullable(),
})

export const previewSchema = z.object({
  confirmationId: z.string(),
  expiresAt: z.string(),
  requiresPricingPolicyAck: z.literal(true),
  requiresHighValueAck: z.boolean(),
  cart: z.object({ subtotal: z.number(), total: z.number(), deliveryFee: z.null(), taxes: z.null(), pricingDisclosure: z.string() }),
})

export const placeOrderOutputSchema = z.object({
  order: z.object({
    id: z.string(),
    restaurantId: z.string(),
    items: z.array(z.object({
      menuItemId: z.string(),
      quantity: z.number().int(),
    })),
    city: z.string(),
    subtotal: z.number(),
    deliveryFee: z.null(),
    taxes: z.null(),
    total: z.number(),
    pricingMode: z.enum(['demo_subtotal', 'legacy_recorded']),
    pricingDisclosure: z.string(),
    status: z.string(),
  }),
  duplicate: z.boolean(),
})

export const trackOrderSchema = z.object({
  orders: z.array(z.object({ id: z.string(), status: z.string() })),
})

export type TestIdentity = { userId: string; bearerToken: string }
export type ToolResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: string; text: string }
export type ProtectedCounts = {
  database_name: string
  users: number
  profiles: number
  carts: number
  cartItems: number
  orders: number
  previews: number
  toolRuns: number
  restaurants: number
  dishes: number
}

type DishCandidate = {
  restaurantId: string
  dishId: string
  price: number
}

export async function getProtectedCounts(): Promise<ProtectedCounts> {
  const result = await pool.query<ProtectedCounts>(`
    SELECT current_database() AS database_name,
      (SELECT count(*)::int FROM "user") AS users,
      (SELECT count(*)::int FROM profiles) AS profiles,
      (SELECT count(*)::int FROM carts) AS carts,
      (SELECT count(*)::int FROM cart_items) AS "cartItems",
      (SELECT count(*)::int FROM orders) AS orders,
      (SELECT count(*)::int FROM order_previews) AS previews,
      (SELECT count(*)::int FROM tool_runs) AS "toolRuns",
      (SELECT count(*)::int FROM restaurants) AS restaurants,
      (SELECT count(*)::int FROM menu_items) AS dishes
  `)
  return result.rows[0]
}

export async function assertExpectedDatabase() {
  const before = await getProtectedCounts()
  assert.equal(before.database_name, 'twiggy_genie', 'Refusing integration writes outside twiggy_genie.')
  assert.equal(before.restaurants, 120, 'Expected the complete official restaurant catalogue.')
  assert.equal(before.dishes, 3000, 'Expected the complete official dish catalogue.')
  return before
}

export async function createTestIdentity(city = TEST_CITY): Promise<TestIdentity> {
  const runId = randomUUID()
  const userId = `mcp-it-${runId}`
  const bearerToken = randomBytes(32).toString('base64url')
  const now = new Date()

  await db.transaction(async (tx) => {
    await tx.insert(user).values({
      id: userId,
      name: 'Temporary MCP integration test',
      email: `${userId}@integration.invalid`,
      emailVerified: false,
      createdAt: now,
      updatedAt: now,
    })
    await tx.insert(profiles).values({
      userId,
      address: `Integration test address, ${city}`,
      city,
      diet: 'veg',
      allergens: [],
      budget: 500,
      updatedAt: now,
    })
    await tx.insert(session).values({
      id: `mcp-it-session-${runId}`,
      token: bearerToken,
      userId,
      expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
      createdAt: now,
      updatedAt: now,
    })
  })
  return { userId, bearerToken }
}

export async function cleanupTestIdentities(userIds: string[]) {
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

export async function expireTestPreview(userId: string, confirmationId: string) {
  await db.update(orderPreviews)
    .set({ expiresAt: new Date(Date.now() - 60_000) })
    .where(and(eq(orderPreviews.userId, userId), eq(orderPreviews.id, confirmationId)))
}

export async function startMcpHttpEndpoint() {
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
  if (!address || typeof address === 'string') throw new Error('Could not bind the MCP integration endpoint.')
  return {
    server,
    endpoint: `http://127.0.0.1:${address.port}/mcp`,
  }
}

export async function assertMissingBearerRejected(endpoint: string) {
  const response = await fetch(endpoint, { method: 'GET' })
  assert.equal(response.status, 401, 'MCP must reject requests without a bearer token.')
}

export async function connectMcpClient(endpoint: string, bearerToken: string) {
  const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
    requestInit: { headers: { Authorization: `Bearer ${bearerToken}` } },
  })
  const client = new Client({ name: 'twiggy-commerce-integration-test', version: '1.0.0' })
  await client.connect(transport)
  return client
}

export async function closeMcpHttpEndpoint(endpoint: Awaited<ReturnType<typeof startMcpHttpEndpoint>>) {
  await new Promise<void>((resolve, reject) => {
    endpoint.server.close((error) => error ? reject(error) : resolve())
    endpoint.server.closeAllConnections()
  })
}

export async function cleanupIntegrationRun(options: {
  baseline: ProtectedCounts
  userIds: string[]
  clients: Array<Awaited<ReturnType<typeof connectMcpClient>>>
  endpoint: Awaited<ReturnType<typeof startMcpHttpEndpoint>> | null
}) {
  let failure: unknown
  const attempt = async (operation: () => Promise<unknown>) => {
    try {
      await operation()
    } catch (error) {
      failure ??= error
    }
  }

  for (const client of options.clients) await attempt(() => client.close())
  if (options.endpoint) await attempt(() => closeMcpHttpEndpoint(options.endpoint!))
  await attempt(() => cleanupTestIdentities(options.userIds))
  await attempt(() => assertCountsRestored(options.baseline))
  if (failure) throw failure
}

export async function callTool<T>(
  client: Client,
  name: string,
  args: Record<string, unknown>,
  schema: z.ZodType<T>,
): Promise<ToolResult<T>> {
  const result = await client.callTool({ name, arguments: args })
  if (result.isError) {
    const content = z.array(z.object({
      type: z.string(),
      text: z.string().optional(),
    })).safeParse(result.content)
    const text = content.success
      ? content.data.find((part) => part.type === 'text')?.text ?? ''
      : 'MCP tool returned an unrecognized error payload.'
    return { ok: false, code: /^([A-Z][A-Z0-9_]*):/.exec(text)?.[1] ?? 'MCP_TOOL_ERROR', text }
  }
  const output = schema.safeParse(result.structuredContent)
  if (!output.success) return { ok: false, code: 'INVALID_TOOL_OUTPUT', text: output.error.message }
  return { ok: true, data: output.data }
}

export function unwrapTool<T>(result: ToolResult<T>): T {
  if (!result.ok) throw new Error(`MCP operation failed: ${result.code}: ${result.text}`)
  return result.data
}

export function assertToolError<T>(result: ToolResult<T>, expectedCode: string) {
  if (result.ok) assert.fail(`Expected MCP error ${expectedCode}, received success.`)
  assert.equal(result.code, expectedCode, result.text)
}

export async function findSafeVegetarianDish(
  client: Client,
  minimumPrice = 1,
): Promise<DishCandidate> {
  const search = unwrapTool(await callTool(client, 'search_restaurants', { openOnly: true }, searchSchema))
  for (const restaurant of search.results) {
    if (!restaurant.isOpen) continue
    const menuResult = await callTool(client, 'get_menu', {
      restaurantId: restaurant.id,
      diet: 'veg',
      safeOnly: true,
    }, menuSchema)
    if (!menuResult.ok) continue
    const dish = menuResult.data.items.find((item) =>
      item.available &&
      item.safety.allowed &&
      item.diet === 'veg' &&
      item.price >= minimumPrice,
    )
    if (dish) return { restaurantId: restaurant.id, dishId: dish.id, price: dish.price }
  }
  throw new Error(`No open restaurant returned an available safe vegetarian dish costing at least ₹${minimumPrice}.`)
}

export async function assertCountsRestored(before: ProtectedCounts) {
  const after = await getProtectedCounts()
  assert.deepEqual(after, before, 'Temporary MCP integration records must be fully cleaned up.')
}
