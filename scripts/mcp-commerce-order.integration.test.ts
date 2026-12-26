import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { eq } from 'drizzle-orm'
import { orders } from '../lib/db/schema.ts'
import { db, pool } from '../lib/db/index.ts'
import {
  assertExpectedDatabase,
  assertMissingBearerRejected,
  callTool,
  cleanupIntegrationRun,
  connectMcpClient,
  createTestIdentity,
  findSafeVegetarianDish,
  placeOrderOutputSchema,
  previewSchema,
  cartSchema,
  trackOrderSchema,
  startMcpHttpEndpoint,
  TEST_CITY,
  unwrapTool,
} from './mcp-commerce-integration-support.ts'

after(async () => pool.end())

test('places and reads back an owned demo order with unknown delivery pricing after policy acknowledgement', async () => {
  const baseline = await assertExpectedDatabase()
  const identities: string[] = []
  let endpoint: Awaited<ReturnType<typeof startMcpHttpEndpoint>> | null = null
  const clients: Array<Awaited<ReturnType<typeof connectMcpClient>>> = []
  try {
    endpoint = await startMcpHttpEndpoint()
    await assertMissingBearerRejected(endpoint.endpoint)
    const identity = await createTestIdentity()
    identities.push(identity.userId)
    const client = await connectMcpClient(endpoint.endpoint, identity.bearerToken)
    clients.push(client)
    const dish = await findSafeVegetarianDish(client)

    const cart = unwrapTool(await callTool(client, 'add_to_cart', {
      menuItemId: dish.dishId,
      quantity: 1,
      mode: 'add',
    }, cartSchema))
    assert.equal(cart.items.length, 1)
    assert.equal(cart.items[0].menuItemId, dish.dishId)
    assert.equal(cart.restaurant?.city, TEST_CITY)
    assert.equal(cart.deliveryFee, null)
    assert.equal(cart.taxes, null)
    assert.equal(cart.total, cart.subtotal)
    assert.match(cart.pricingDisclosure, /delivery fees and taxes are excluded/i)

    const preview = unwrapTool(await callTool(client, 'preview_order', {}, previewSchema))
    assert.ok(Date.parse(preview.expiresAt) > Date.now())
    assert.equal(preview.requiresPricingPolicyAck, true)
    assert.equal(preview.requiresHighValueAck, false)
    assert.equal(preview.cart.total, preview.cart.subtotal)
    assert.equal(preview.cart.deliveryFee, null)

    const omittedAcknowledgement = await callTool(client, 'place_order', {
      confirmationId: preview.confirmationId,
    }, placeOrderOutputSchema)
    assert.equal(omittedAcknowledgement.ok, false)
    const missingAcknowledgement = await callTool(client, 'place_order', {
      confirmationId: preview.confirmationId,
      pricingPolicyAcknowledged: false,
    }, placeOrderOutputSchema)
    assert.equal(missingAcknowledgement.ok, false)
    if (!missingAcknowledgement.ok) assert.equal(missingAcknowledgement.code, 'PRICING_ACK_REQUIRED')

    const placed = unwrapTool(await callTool(client, 'place_order', {
      confirmationId: preview.confirmationId,
      pricingPolicyAcknowledged: true,
    }, placeOrderOutputSchema))
    assert.equal(placed.duplicate, false)
    assert.equal(placed.order.items.some((item) => item.menuItemId === dish.dishId), true)
    assert.equal(placed.order.total, placed.order.subtotal)
    assert.equal(placed.order.deliveryFee, null)
    assert.equal(placed.order.taxes, null)
    assert.equal(placed.order.pricingMode, 'demo_subtotal')
    assert.match(placed.order.pricingDisclosure, /delivery fees and taxes are excluded/i)

    const rows = await db.select({ userId: orders.userId })
      .from(orders)
      .where(eq(orders.id, placed.order.id))
    assert.equal(rows.length, 1)
    assert.equal(rows[0].userId, identity.userId)

    const tracked = unwrapTool(await callTool(client, 'track_order', {
      orderId: placed.order.id,
    }, trackOrderSchema))
    assert.deepEqual(tracked.orders.map((order) => order.id), [placed.order.id])

    const cancelledResult = await client.callTool({ name: 'cancel_order', arguments: { orderId: placed.order.id } })
    assert.equal(cancelledResult.isError, undefined)
    assert.equal((cancelledResult.structuredContent as { order: { status: string; canCancel: boolean } }).order.status, 'CANCELLED')
    assert.equal((cancelledResult.structuredContent as { order: { status: string; canCancel: boolean } }).order.canCancel, false)
    const repeatedCancel = await client.callTool({ name: 'cancel_order', arguments: { orderId: placed.order.id } })
    assert.equal(repeatedCancel.isError, undefined)

    unwrapTool(await callTool(client, 'add_to_cart', {
      menuItemId: dish.dishId,
      quantity: 1,
      mode: 'add',
    }, cartSchema))
    const secondPreview = unwrapTool(await callTool(client, 'preview_order', {}, previewSchema))
    const secondOrder = unwrapTool(await callTool(client, 'place_order', {
      confirmationId: secondPreview.confirmationId,
      pricingPolicyAcknowledged: true,
    }, placeOrderOutputSchema))
    await db.update(orders)
      .set({ placedAt: new Date(Date.now() - 4 * 60 * 1000) })
      .where(eq(orders.id, secondOrder.order.id))
    const preparing = unwrapTool(await callTool(client, 'track_order', {
      orderId: secondOrder.order.id,
    }, trackOrderSchema))
    assert.equal(preparing.orders[0].status, 'PREPARING')
    const lateCancellation = await callTool(client, 'cancel_order', {
      orderId: secondOrder.order.id,
    }, placeOrderOutputSchema)
    assert.equal(lateCancellation.ok, false)
    if (!lateCancellation.ok) assert.equal(lateCancellation.code, 'CANCEL_NOT_ALLOWED')
  } finally {
    await cleanupIntegrationRun({ baseline, userIds: identities, clients, endpoint })
  }
})
