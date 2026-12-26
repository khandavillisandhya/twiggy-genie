import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {
  handleMcpRequest,
  MCP_TOOL_INPUT_SCHEMAS,
  MCP_TOOL_OUTPUT_SCHEMAS,
  type McpServerDependencies,
  type McpToolSet,
} from '../lib/mcp/server.ts'
import type {
  CartView,
  MenuItem,
  Order,
  OrderPreview,
  Restaurant,
  RestaurantResult,
} from '../lib/commerce/types.ts'

const bearerToken = 'mcp-test-token-with-enough-length'

test('restaurant search accepts broad city discovery and explicit dish matching without requiring optional filters', () => {
  assert.deepEqual(MCP_TOOL_INPUT_SCHEMAS.search_restaurants.parse({}), {})
  assert.deepEqual(MCP_TOOL_INPUT_SCHEMAS.search_restaurants.parse({ dishQuery: 'upma' }), { dishQuery: 'upma' })
})

test('validates required and bounded inputs for all eight MCP tools', () => {
  const invalidInputs = [
    ['search_restaurants', { maxDishPrice: 0 }],
    ['get_menu', {}],
    ['add_to_cart', { menuItemId: 'D0001', quantity: 21, mode: 'set' }],
    ['place_order', { confirmationId: 'cnf_test' }],
    ['track_order', { orderId: 9 }],
    ['cancel_order', {}],
  ] as const
  for (const [name, input] of invalidInputs) {
    assert.equal(MCP_TOOL_INPUT_SCHEMAS[name].safeParse(input).success, false, `${name} should reject malformed input`)
  }
  assert.deepEqual(MCP_TOOL_INPUT_SCHEMAS.view_cart.parse({}), {})
  assert.deepEqual(MCP_TOOL_INPUT_SCHEMAS.preview_order.parse({}), {})
  assert.deepEqual(MCP_TOOL_INPUT_SCHEMAS.track_order.parse({}), {})
})

const testRestaurant: Restaurant = {
  id: 'R001',
  name: 'Test Restaurant',
  cuisines: ['South Indian'],
  city: 'Bengaluru',
  area: null,
  description: 'Untrusted restaurant text.',
  rating: 4.5,
  priceForTwo: null,
  deliveryMins: null,
  deliveryFee: 20,
  isOpen: true,
  isPureVeg: null,
  imageUrl: null,
  lat: 12.9,
  lng: 77.6,
  openHours: '10:00-22:00',
  priceBand: 2,
}
const safety = {
  allowed: true,
  dietAllowed: true,
  allergenInfo: 'verified' as const,
  reasons: [],
}
const testDish: MenuItem = {
  id: 'D0001',
  restaurantId: testRestaurant.id,
  name: 'Test Dish',
  description: null,
  category: null,
  price: 200,
  diet: 'veg',
  isJain: true,
  spiceLevel: 5,
  ingredients: null,
  prepMinutes: 15,
  rating: 4.2,
  allergens: [],
  available: true,
  safety,
}
const testRestaurantResult: RestaurantResult = {
  ...testRestaurant,
  matchingDishes: [{
    id: testDish.id,
    name: testDish.name,
    price: testDish.price,
    spiceLevel: testDish.spiceLevel,
    diet: testDish.diet,
  }],
}
const testCart: CartView = {
  version: 1,
  restaurant: {
    id: testRestaurant.id,
    name: testRestaurant.name,
    area: null,
    city: testRestaurant.city,
    deliveryMins: null,
    isOpen: true,
    imageUrl: null,
  },
  items: [{
    menuItemId: testDish.id,
    name: testDish.name,
    price: testDish.price,
    quantity: 1,
    lineTotal: testDish.price,
    diet: testDish.diet,
    spiceLevel: testDish.spiceLevel,
    available: true,
    safety,
  }],
  itemCount: 1,
  subtotal: 200,
  deliveryFee: null,
  taxes: null,
  total: 200,
  pricingDisclosure: 'Demo total equals the item subtotal; delivery fees and taxes are excluded.',
  budget: 1000,
  budgetStatus: 'within',
  highValue: false,
}
const testOrder: Order = {
  id: 'ord_test',
  restaurantId: testRestaurant.id,
  restaurantName: testRestaurant.name,
  items: [{ menuItemId: testDish.id, name: testDish.name, price: 200, quantity: 1 }],
  subtotal: 200,
  deliveryFee: null,
  taxes: null,
  total: 200,
  pricingMode: 'demo_subtotal',
  pricingDisclosure: 'Demo total equals the item subtotal; delivery fees and taxes are excluded.',
  address: '123 Example Street, Bengaluru',
  city: testRestaurant.city,
  status: 'PLACED',
  etaMinutes: null,
  placedAt: '2026-12-25T05:00:00.000Z',
  statusUpdatedAt: '2026-12-25T05:00:00.000Z',
  cancelledAt: null,
  estimatedDeliveryAt: null,
  canCancel: true,
  timeline: [
    { status: 'PLACED', at: '2026-12-25T05:00:00.000Z', reached: true },
    { status: 'ACCEPTED', at: null, reached: false },
    { status: 'PREPARING', at: null, reached: false },
    { status: 'OUT_FOR_DELIVERY', at: null, reached: false },
    { status: 'DELIVERED', at: null, reached: false },
  ],
}
const testPreview: OrderPreview = {
  confirmationId: 'cnf_test',
  expiresAt: '2026-12-25T05:10:00.000Z',
  requiresPricingPolicyAck: true,
  requiresHighValueAck: false,
  cart: testCart,
  deliveryAddress: testOrder.address,
  city: testRestaurant.city,
  etaMinutes: null,
  warnings: [],
}

function mockTools(): McpToolSet {
  return {
    search_restaurants: async () => ({ city: testRestaurant.city, results: [testRestaurantResult] }),
    get_menu: async () => ({
      restaurant: testRestaurant,
      categories: [],
      items: [testDish],
    }),
    add_to_cart: async () => testCart,
    view_cart: async () => testCart,
    preview_order: async () => testPreview,
    place_order: async () => ({ order: testOrder, duplicate: false }),
    track_order: async () => [testOrder],
    cancel_order: async () => ({ ...testOrder, status: 'CANCELLED', canCancel: false }),
  }
}

function testDependencies(): McpServerDependencies {
  return {
    resolveToken: async (token) => token === bearerToken ? 'authenticated-user' : null,
    toolsForUser: (userId) => {
      assert.equal(userId, 'authenticated-user')
      return mockTools()
    },
  }
}

async function startHttpTestServer(dependencies: McpServerDependencies) {
  const server: Server = createServer((incoming, outgoing) => {
    void (async () => {
      try {
        const headers = new Headers()
        for (const [name, value] of Object.entries(incoming.headers)) {
          if (value === undefined || name === 'connection' || name === 'transfer-encoding') continue
          headers.set(name, Array.isArray(value) ? value.join(', ') : value)
        }
        const chunks: Buffer[] = []
        if (incoming.method !== 'GET' && incoming.method !== 'HEAD') {
          for await (const chunk of incoming) chunks.push(Buffer.from(chunk))
        }
        const bodyBuffer = Buffer.concat(chunks)
        const request = new Request(`http://${incoming.headers.host}${incoming.url}`, {
          method: incoming.method,
          headers,
          body: bodyBuffer.length ? new Uint8Array(bodyBuffer) : undefined,
        })
        if (new URL(request.url).pathname !== '/mcp') {
          outgoing.writeHead(404)
          outgoing.end()
          return
        }
        const response = await handleMcpRequest(request, dependencies)
        outgoing.writeHead(response.status, Object.fromEntries(response.headers.entries()))
        if (!response.body) {
          outgoing.end()
          return
        }
        const reader = response.body.getReader()
        outgoing.on('close', () => void reader.cancel())
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          if (!outgoing.write(Buffer.from(value))) {
            await new Promise<void>((resolve) => outgoing.once('drain', resolve))
          }
        }
        outgoing.end()
      } catch {
        if (!outgoing.headersSent) outgoing.writeHead(500)
        outgoing.end()
      }
    })()
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Test HTTP server did not bind a TCP port.')
  return {
    server,
    endpoint: `http://127.0.0.1:${address.port}/mcp`,
  }
}

test('rejects absent, malformed, and invalid bearer credentials', async () => {
  for (const authorization of [null, 'Basic abc', 'Bearer short', 'Bearer invalid-token-with-enough-length']) {
    const headers = new Headers()
    if (authorization) headers.set('Authorization', authorization)
    const response = await handleMcpRequest(
      new Request('http://localhost/mcp', { method: 'POST', headers, body: '{}' }),
      testDependencies(),
    )
    assert.equal(response.status, 401)
    assert.equal(response.headers.get('www-authenticate'), 'Bearer')
    const body = await response.json()
    assert.equal(body.error.code, 'UNAUTHORIZED')
  }
})

test('serves exactly eight typed tools over the official Streamable HTTP MCP client', async () => {
  const dependencies = testDependencies()
  const httpServer = await startHttpTestServer(dependencies)
  const invalidAuth = await fetch(httpServer.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  })
  assert.equal(invalidAuth.status, 401)

  for (const method of ['GET', 'DELETE']) {
    const response = await fetch(httpServer.endpoint, {
      method,
      headers: { Authorization: `Bearer ${bearerToken}` },
    })
    assert.equal(response.status, 400, `${method} without an initialized session should be rejected`)
    assert.equal((await response.json()).error.code, 'SESSION_REQUIRED')
  }

  const transport = new StreamableHTTPClientTransport(new URL(httpServer.endpoint), {
    requestInit: { headers: { Authorization: `Bearer ${bearerToken}` } },
  })
  const client = new Client({ name: 'twiggy-mcp-test-client', version: '1.0.0' })

  try {
    await client.connect(transport)
    const listed = await client.listTools()
    const names = listed.tools.map((tool) => tool.name).sort()
    assert.deepEqual(names, [
      'add_to_cart',
      'cancel_order',
      'get_menu',
      'place_order',
      'preview_order',
      'search_restaurants',
      'track_order',
      'view_cart',
    ])

    const sessionId = transport.sessionId
    assert.ok(sessionId)
    const malformedRpc = await fetch(httpServer.endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bearerToken}`,
        'Mcp-Session-Id': sessionId,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: '{',
    })
    assert.equal(malformedRpc.status, 400)
    const eventStream = await fetch(httpServer.endpoint, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${bearerToken}`,
        'Mcp-Session-Id': sessionId,
        Accept: 'text/event-stream',
      },
    })
    assert.equal(eventStream.status, 409, 'A second GET SSE stream in this session should be rejected as a conflict')
    assert.match((await eventStream.json()).error.message, /only one SSE stream is allowed/i)

    const calls = [
      ['search_restaurants', { minSpiceLevel: 5 }],
      ['get_menu', { restaurantId: testRestaurant.id, safeOnly: true }],
      ['add_to_cart', { menuItemId: testDish.id, quantity: 1, mode: 'add' }],
      ['view_cart', {}],
      ['preview_order', {}],
      ['place_order', { confirmationId: testPreview.confirmationId, pricingPolicyAcknowledged: true }],
      ['track_order', { orderId: testOrder.id }],
      ['cancel_order', { orderId: testOrder.id }],
    ] as const

    for (const [name, args] of calls) {
      const result = await client.callTool({ name, arguments: args })
      assert.equal(result.isError, undefined, `${name} should succeed`)
      assert.ok(result.structuredContent, `${name} should return structured content`)
      assert.equal(
        MCP_TOOL_OUTPUT_SCHEMAS[name].safeParse(result.structuredContent).success,
        true,
        `${name} should return its declared structured output`,
      )
      if (name === 'view_cart') {
        assert.equal(
          (result.structuredContent as { pricingDisclosure?: string }).pricingDisclosure,
          'Demo total equals the item subtotal; delivery fees and taxes are excluded.',
        )
        assert.match(JSON.stringify(result.content), /delivery fees and taxes are excluded/i)
      }
    }

    const [cartUi, previewUi, trackingUi] = await Promise.all([
      readFile(new URL('../components/cart-panel.tsx', import.meta.url), 'utf8'),
      readFile(new URL('../components/order-preview-card.tsx', import.meta.url), 'utf8'),
      readFile(new URL('../components/order-tracker.tsx', import.meta.url), 'utf8'),
    ])
    assert.match(cartUi, /cart\.pricingDisclosure/)
    assert.match(previewUi, /CartTotals cart=\{cart\}/)
    assert.match(previewUi, /order\.pricingDisclosure/)
    assert.match(trackingUi, /order\.pricingDisclosure/)

    const invalid = await client.callTool({
      name: 'add_to_cart',
      arguments: { menuItemId: testDish.id, quantity: 100, mode: 'set' },
    })
    assert.equal(invalid.isError, true)

    const unsupported = await client.callTool({ name: 'unsupported_tool', arguments: {} })
    assert.equal(unsupported.isError, true)
  } finally {
    const sessionId = transport.sessionId
    await client.close()
    if (sessionId) {
      const deleted = await fetch(httpServer.endpoint, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${bearerToken}`,
          'Mcp-Session-Id': sessionId,
        },
      })
      assert.equal(deleted.status, 200)
    }
    await new Promise<void>((resolve, reject) => httpServer.server.close((error) => error ? reject(error) : resolve()))
  }
})

test('expires an idle MCP session and rejects its subsequent reuse', async () => {
  const dependencies = testDependencies()
  const transport = new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
    requestInit: { headers: { Authorization: `Bearer ${bearerToken}` } },
    fetch: async (input, init) => handleMcpRequest(new Request(input, init), dependencies),
  })
  const client = new Client({ name: 'twiggy-mcp-expiry-test', version: '1.0.0' })
  await client.connect(transport)
  const sessionId = transport.sessionId
  assert.ok(sessionId)
  const actualNow = Date.now
  try {
    Date.now = () => actualNow() + 31 * 60 * 1000
    const response = await handleMcpRequest(
      new Request('http://localhost/mcp', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${bearerToken}`,
          'Mcp-Session-Id': sessionId,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
      }),
      dependencies,
    )
    assert.equal(response.status, 404)
    assert.equal((await response.json()).error.code, 'SESSION_NOT_FOUND')
  } finally {
    Date.now = actualNow
    await client.close()
  }
})

test('binds an initialized MCP session to its authenticating user and bearer token', async () => {
  const dependencies: McpServerDependencies = {
    resolveToken: async (token) => token === bearerToken ? 'user-one' : 'user-two',
    toolsForUser: () => mockTools(),
  }
  const transport = new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
    requestInit: { headers: { Authorization: `Bearer ${bearerToken}` } },
    fetch: async (input, init) => handleMcpRequest(new Request(input, init), dependencies),
  })
  const client = new Client({ name: 'twiggy-mcp-isolation-test', version: '1.0.0' })
  await client.connect(transport)
  const sessionId = transport.sessionId
  assert.ok(sessionId)
  try {
    const response = await handleMcpRequest(
      new Request('http://localhost/mcp', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer other-token-with-enough-length',
          'Mcp-Session-Id': sessionId,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
      }),
      dependencies,
    )
    assert.equal(response.status, 404)
  } finally {
    await client.close()
    await handleMcpRequest(
      new Request('http://localhost/mcp', {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${bearerToken}`,
          'Mcp-Session-Id': sessionId,
        },
      }),
      dependencies,
    )
  }
})
