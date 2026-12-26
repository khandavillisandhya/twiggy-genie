import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { pool } from '../lib/db/index.ts'
import { addToCart, getMenu, searchRestaurants, viewCart } from '../lib/commerce/service.ts'
import { CommerceError } from '../lib/commerce/errors.ts'
import {
  assertExpectedDatabase,
  assertMissingBearerRejected,
  assertToolError,
  callTool,
  cartSchema,
  cleanupIntegrationRun,
  connectMcpClient,
  createTestIdentity,
  findSafeVegetarianDish,
  placeOrderOutputSchema,
  previewSchema,
  startMcpHttpEndpoint,
  trackOrderSchema,
  unwrapTool,
} from './mcp-commerce-integration-support.ts'

after(async () => pool.end())

test('scopes catalogue search and menus by profile city and persists cart changes for exact menu IDs', async () => {
  const baseline = await assertExpectedDatabase()
  const identities: string[] = []
  try {
    const hyderabad = await createTestIdentity('Hyderabad')
    const bengaluru = await createTestIdentity('Bengaluru')
    identities.push(hyderabad.userId, bengaluru.userId)

    const broad = await searchRestaurants(hyderabad.userId, {})
    assert.equal(broad.city, 'Hyderabad')
    assert.ok(broad.results.length > 0)
    assert.ok(broad.results.every((restaurant) => restaurant.city === 'Hyderabad'))

    const cuisine = broad.results.find((restaurant) => restaurant.cuisines.length > 0)?.cuisines[0]
    assert.ok(cuisine)
    const byCuisine = await searchRestaurants(hyderabad.userId, { cuisine })
    assert.ok(byCuisine.results.length > 0)
    assert.ok(byCuisine.results.every((restaurant) => restaurant.cuisines.some((value) => value.toLowerCase().includes(cuisine.toLowerCase()))))

    const byRating = await searchRestaurants(hyderabad.userId, { minRating: 4 })
    assert.ok(byRating.results.every((restaurant) => restaurant.rating >= 4))
    const vegetarian = await searchRestaurants(hyderabad.userId, { vegOnly: true })
    assert.ok(vegetarian.results.every((restaurant) => restaurant.isPureVeg || restaurant.matchingDishes.every((dish) => dish.diet === 'veg')))
    const priceLimited = await searchRestaurants(hyderabad.userId, { maxDishPrice: 150 })
    assert.ok(priceLimited.results.every((restaurant) => restaurant.matchingDishes.every((dish) => dish.price <= 150)))
    const openOnly = await searchRestaurants(hyderabad.userId, { openOnly: true })
    assert.ok(openOnly.results.length > 0)
    assert.ok(openOnly.results.every((restaurant) => restaurant.isOpen))

    const selected = openOnly.results[0]
    const menu = await getMenu(hyderabad.userId, selected.id, { diet: 'veg', safeOnly: true })
    assert.equal(menu.restaurant.id, selected.id)
    assert.equal(menu.restaurant.city, 'Hyderabad')
    assert.ok(menu.items.length > 0)
    assert.ok(menu.items.every((item) => item.restaurantId === selected.id && item.available && item.safety.allowed && item.diet === 'veg'))
    await assert.rejects(
      getMenu(bengaluru.userId, selected.id),
      (error: unknown) => error instanceof CommerceError && error.code === 'CITY_RESTRICTION',
    )

    const dish = menu.items[0]
    const added = await addToCart(hyderabad.userId, { menuItemId: dish.id, quantity: 2, mode: 'add' })
    assert.equal(added.items.length, 1)
    assert.equal(added.items[0].menuItemId, dish.id)
    assert.equal(added.items[0].quantity, 2)
    const persisted = await viewCart(hyderabad.userId)
    assert.equal(persisted.items[0].menuItemId, dish.id)
    assert.equal(persisted.items[0].quantity, 2)
    const setQuantity = await addToCart(hyderabad.userId, { menuItemId: dish.id, quantity: 3, mode: 'set' })
    assert.equal(setQuantity.items[0].quantity, 3)
    const removed = await addToCart(hyderabad.userId, { menuItemId: dish.id, quantity: 0, mode: 'set' })
    assert.equal(removed.itemCount, 0)

    const closed = broad.results.find((restaurant) => !restaurant.isOpen)
    assert.ok(closed, 'Expected an official closed Hyderabad restaurant for the closed-order guard check.')
    const closedMenu = await getMenu(hyderabad.userId, closed.id, { diet: 'veg', safeOnly: true })
    const closedDish = closedMenu.items.find((item) => item.available)
    assert.ok(closedDish, 'Expected an available safe catalogue dish at a closed restaurant.')
    await assert.rejects(
      addToCart(hyderabad.userId, { menuItemId: closedDish.id, quantity: 1, mode: 'add' }),
      (error: unknown) => error instanceof CommerceError && error.code === 'RESTAURANT_CLOSED',
    )
  } finally {
    await cleanupIntegrationRun({ baseline, userIds: identities, clients: [], endpoint: null })
  }
})

test('isolates cart access and allows acknowledged subtotal-only demo checkout with unknown delivery fee', async () => {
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
    const dish = await findSafeVegetarianDish(ownerClient)

    const ownerCart = unwrapTool(await callTool(ownerClient, 'add_to_cart', {
      menuItemId: dish.dishId,
      quantity: 1,
      mode: 'add',
    }, cartSchema))
    assert.equal(ownerCart.items[0].quantity, 1)
    const hiddenCart = unwrapTool(await callTool(otherClient, 'view_cart', {}, cartSchema))
    assert.deepEqual(hiddenCart.items, [])

    const otherCart = unwrapTool(await callTool(otherClient, 'add_to_cart', {
      menuItemId: dish.dishId,
      quantity: 2,
      mode: 'add',
    }, cartSchema))
    assert.equal(otherCart.items[0].quantity, 2)
    const ownerCartAfterOtherWrite = unwrapTool(await callTool(ownerClient, 'view_cart', {}, cartSchema))
    assert.equal(ownerCartAfterOtherWrite.items[0].quantity, 1)

    assert.equal(ownerCartAfterOtherWrite.deliveryFee, null)
    assert.equal(ownerCartAfterOtherWrite.total, ownerCartAfterOtherWrite.subtotal)

    const preview = unwrapTool(await callTool(ownerClient, 'preview_order', {}, previewSchema))
    const placed = unwrapTool(await callTool(ownerClient, 'place_order', {
      confirmationId: preview.confirmationId,
      pricingPolicyAcknowledged: true,
    }, placeOrderOutputSchema))
    const ownerOrders = unwrapTool(await callTool(ownerClient, 'track_order', {}, trackOrderSchema))
    assert.deepEqual(ownerOrders.orders.map((order) => order.id), [placed.order.id])

    assertToolError(await callTool(otherClient, 'track_order', {
      orderId: placed.order.id,
    }, trackOrderSchema), 'NOT_FOUND')
    assertToolError(await callTool(otherClient, 'cancel_order', {
      orderId: placed.order.id,
    }, placeOrderOutputSchema), 'NOT_FOUND')
    const otherOrders = unwrapTool(await callTool(otherClient, 'track_order', {}, trackOrderSchema))
    assert.deepEqual(otherOrders.orders, [])
    const ownerOrdersAfterForeignCancel = unwrapTool(await callTool(ownerClient, 'track_order', {
      orderId: placed.order.id,
    }, trackOrderSchema))
    assert.deepEqual(ownerOrdersAfterForeignCancel.orders.map((order) => order.id), [placed.order.id])
  } finally {
    await cleanupIntegrationRun({ baseline, userIds: identities, clients, endpoint })
  }
})
