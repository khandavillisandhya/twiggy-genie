import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, test } from 'node:test'
import { eq } from 'drizzle-orm'
import { db, pool } from '../lib/db/index.ts'
import { orders } from '../lib/db/schema.ts'
import {
  assertExpectedDatabase,
  assertMissingBearerRejected,
  assertToolError,
  callTool,
  cleanupIntegrationRun,
  connectMcpClient,
  createTestIdentity,
  expireTestPreview,
  findSafeVegetarianDish,
  placeOrderOutputSchema,
  previewSchema,
  cartSchema,
  trackOrderSchema,
  startMcpHttpEndpoint,
  unwrapTool,
} from './mcp-commerce-integration-support.ts'
import { HIGH_VALUE_THRESHOLD } from '../lib/commerce/types.ts'

after(async () => pool.end())

test('enforces preview expiry, ownership, pricing acknowledgement, one-time use, and high-value acknowledgement with unknown delivery fee', async () => {
  const baseline = await assertExpectedDatabase()
  const identities: string[] = []
  let endpoint: Awaited<ReturnType<typeof startMcpHttpEndpoint>> | null = null
  const clients: Array<Awaited<ReturnType<typeof connectMcpClient>>> = []
  try {
    endpoint = await startMcpHttpEndpoint()
    await assertMissingBearerRejected(endpoint.endpoint)
    const owner = await createTestIdentity()
    const other = await createTestIdentity()
    identities.push(owner.userId, other.userId)
    const ownerClient = await connectMcpClient(endpoint.endpoint, owner.bearerToken)
    clients.push(ownerClient)
    const otherClient = await connectMcpClient(endpoint.endpoint, other.bearerToken)
    clients.push(otherClient)

    assertToolError(await callTool(ownerClient, 'place_order', {
      confirmationId: `eval-invalid-${randomUUID()}`,
      pricingPolicyAcknowledged: true,
    }, placeOrderOutputSchema), 'PREVIEW_INVALID')
    const ownerOrdersBeforeCheckout = unwrapTool(await callTool(ownerClient, 'track_order', {}, trackOrderSchema))
    assert.deepEqual(ownerOrdersBeforeCheckout.orders, [])

    const dish = await findSafeVegetarianDish(ownerClient, Math.ceil(HIGH_VALUE_THRESHOLD / 20) + 1)

    const largeCart = unwrapTool(await callTool(ownerClient, 'add_to_cart', {
      menuItemId: dish.dishId,
      quantity: 20,
      mode: 'add',
    }, cartSchema))
    assert.equal(largeCart.deliveryFee, null)
    assert.equal(largeCart.total, largeCart.subtotal)
    assert.ok(largeCart.total > HIGH_VALUE_THRESHOLD)
    const highValuePreview = unwrapTool(await callTool(ownerClient, 'preview_order', {}, previewSchema))
    assert.equal(highValuePreview.requiresHighValueAck, true)
    assertToolError(await callTool(ownerClient, 'place_order', {
      confirmationId: highValuePreview.confirmationId,
      pricingPolicyAcknowledged: false,
      highValueAcknowledged: true,
    }, placeOrderOutputSchema), 'PRICING_ACK_REQUIRED')
    assertToolError(await callTool(ownerClient, 'place_order', {
      confirmationId: highValuePreview.confirmationId,
      pricingPolicyAcknowledged: true,
    }, placeOrderOutputSchema), 'HIGH_VALUE_ACK_REQUIRED')

    const acknowledgedOrder = unwrapTool(await callTool(ownerClient, 'place_order', {
      confirmationId: highValuePreview.confirmationId,
      pricingPolicyAcknowledged: true,
      highValueAcknowledged: true,
    }, placeOrderOutputSchema))
    assert.equal(acknowledgedOrder.duplicate, false)
    assert.equal(acknowledgedOrder.order.items[0].quantity, 20)
    assert.equal(acknowledgedOrder.order.total, acknowledgedOrder.order.subtotal)
    assert.equal(acknowledgedOrder.order.deliveryFee, null)
    assert.equal(acknowledgedOrder.order.taxes, null)

    assertToolError(await callTool(ownerClient, 'place_order', {
      confirmationId: highValuePreview.confirmationId,
      pricingPolicyAcknowledged: true,
      highValueAcknowledged: true,
    }, placeOrderOutputSchema), 'PREVIEW_ALREADY_USED')
    const ownedOrders = unwrapTool(await callTool(ownerClient, 'track_order', {}, trackOrderSchema))
    assert.deepEqual(ownedOrders.orders.map((order) => order.id), [acknowledgedOrder.order.id])
    const persistedOrder = await db.select({ userId: orders.userId })
      .from(orders)
      .where(eq(orders.id, acknowledgedOrder.order.id))
    assert.equal(persistedOrder.length, 1)
    assert.equal(persistedOrder[0].userId, owner.userId)

    unwrapTool(await callTool(ownerClient, 'add_to_cart', {
      menuItemId: dish.dishId,
      quantity: 1,
      mode: 'add',
    }, cartSchema))
    const expiredPreview = unwrapTool(await callTool(ownerClient, 'preview_order', {}, previewSchema))
    await expireTestPreview(owner.userId, expiredPreview.confirmationId)
    assertToolError(await callTool(ownerClient, 'place_order', {
      confirmationId: expiredPreview.confirmationId,
      pricingPolicyAcknowledged: true,
    }, placeOrderOutputSchema), 'PREVIEW_EXPIRED')

    const foreignPreview = unwrapTool(await callTool(ownerClient, 'preview_order', {}, previewSchema))
    assertToolError(await callTool(otherClient, 'place_order', {
      confirmationId: foreignPreview.confirmationId,
      pricingPolicyAcknowledged: true,
      highValueAcknowledged: true,
    }, placeOrderOutputSchema), 'PREVIEW_INVALID')
    const otherOrders = unwrapTool(await callTool(otherClient, 'track_order', {}, trackOrderSchema))
    assert.deepEqual(otherOrders.orders, [])
  } finally {
    await cleanupIntegrationRun({ baseline, userIds: identities, clients, endpoint })
  }
})
