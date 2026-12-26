import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { getMenu, requireProfile } from '../lib/commerce/service.ts'
import { CommerceError } from '../lib/commerce/errors.ts'
import { pool } from '../lib/db/index.ts'
import { callMcpToolForUser } from '../lib/mcp/client.ts'
import { deriveConversationConstraints } from '../lib/ai/conversation-constraints.ts'
import type { GenieConversationContext } from '../lib/ai/conversation-context.ts'
import { executeGenieTool, type GenieToolContext } from '../lib/ai/genie-tools.ts'
import { normalizeSupportedCity } from '../lib/commerce/types.ts'
import { handleRestaurantFocusedTurn } from '../lib/ai/restaurant-workflow.ts'
import { matchDishOptions } from '../lib/ai/restaurant-conversation.ts'
import {
  assertExpectedDatabase,
  assertCountsRestored,
  cleanupTestIdentities,
  createTestIdentity,
} from './mcp-commerce-integration-support.ts'

after(async () => pool.end())

test('returns the official unfiltered city listings and only genuine dish matches', async () => {
  const baseline = await assertExpectedDatabase()
  const identities: string[] = []
  try {
    assert.equal(normalizeSupportedCity('Bengaluru'), 'Bengaluru')
    assert.equal(normalizeSupportedCity('Bangalore'), 'Bengaluru')
    for (const city of ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune']) {
      const identity = await createTestIdentity(city)
      identities.push(identity.userId)
      const profile = await requireProfile(identity.userId)
      const previousConstraintTurn = 'Something spicy and veg under ₹300'
      const turns = [previousConstraintTurn, 'What restaurants are there?']
      const context: GenieToolContext = {
        userId: identity.userId,
        profile,
        userTurns: turns,
        constraints: deriveConversationConstraints(turns),
      }
      const broad = await executeGenieTool(context, 'search_restaurants', {})
      assert.equal(broad.city, city)
      assert.equal(broad.results.length, 20, `Expected 20 official restaurants in ${city}.`)
      assert.ok(broad.results.every((restaurant) => restaurant.city === city))
      assert.ok(broad.results.every((restaurant, index, list) => index === 0 ||
        Number(list[index - 1].isOpen) > Number(restaurant.isOpen) ||
        (list[index - 1].isOpen === restaurant.isOpen && list[index - 1].rating >= restaurant.rating)))
    }

    const bengaluru = await createTestIdentity('Bengaluru')
    identities.push(bengaluru.userId)
    const profile = await requireProfile(bengaluru.userId)
    const turns = ['Something spicy and veg under ₹300', 'Find Rava Upma']
    const context: GenieToolContext = {
      userId: bengaluru.userId,
      profile,
      userTurns: turns,
      constraints: deriveConversationConstraints(turns),
    }
    const exact = await executeGenieTool(context, 'search_restaurants', { dishQuery: 'upma' })
    assert.ok(exact.results.length > 0)
    assert.ok(exact.results.every((restaurant) => restaurant.matchingDishes.length > 0))
    assert.ok(exact.results.every((restaurant) => restaurant.matchingDishes.every((dish) => /upma/i.test(dish.name))))
    const filteredTurns = ['What restaurants are there?', 'Something spicy and veg under ₹300']
    const filteredContext = { ...context, userTurns: filteredTurns, constraints: deriveConversationConstraints(filteredTurns) }
    const filtered = await executeGenieTool(filteredContext, 'search_restaurants', {})
    assert.ok(filtered.results.length > 0, 'Expected actual Bengaluru restaurants with spicy vegetarian dishes under ₹300.')
    assert.ok(filtered.results.every((restaurant) => restaurant.matchingDishes.some((dish) =>
      dish.diet === 'veg' && dish.spiceLevel >= 3 && dish.price <= 300)))
    const typo = await executeGenieTool(context, 'search_restaurants', { dishQuery: 'upam' })
    assert.ok(typo.results.length > 0)
    assert.ok(typo.results.every((restaurant) => restaurant.matchingDishes.every((dish) => /upma/i.test(dish.name))))
    const absent = await executeGenieTool(context, 'search_restaurants', { dishQuery: 'zzqzxnotadish' })
    assert.equal(absent.results.length, 0)
    assert.equal(absent.city, 'Bengaluru')

    const allergyTurns = ['I am allergic to peanuts.', 'What restaurants are there?']
    const allergySearch = await executeGenieTool({
      ...context,
      userTurns: allergyTurns,
      constraints: deriveConversationConstraints(allergyTurns),
    }, 'search_restaurants', {})
    assert.ok(allergySearch.results.length > 0)
    assert.ok(allergySearch.results.every((restaurant) => restaurant.matchingDishes.length === 0),
      'Dish names must stay hidden in discovery results until menu allergen checks are applied.')
  } finally {
    await cleanupTestIdentities(identities)
    await assertCountsRestored(baseline)
  }
})

test('restores the database-backed restaurant menu, short-add, removal, and switching flow', async () => {
  const baseline = await assertExpectedDatabase()
  const identities: string[] = []
  try {
    const identity = await createTestIdentity('Bengaluru')
    identities.push(identity.userId)
    const profile = await requireProfile(identity.userId)
    let turns = ['Something spicy and veg under ₹300', 'What restaurants are there?']
    const conversationContext: GenieConversationContext = {
      activeRestaurant: null,
      selectedDishId: null,
      pendingAction: null,
      pendingDishChoice: null,
    }
    const menuOutputs: Array<Awaited<ReturnType<typeof getMenu>>> = []
    const toolContext = (): GenieToolContext => ({
      userId: identity.userId,
      profile,
      userTurns: turns,
      constraints: deriveConversationConstraints(turns),
      conversationContext,
    })
    const run: (name: 'search_restaurants' | 'get_menu' | 'view_cart' | 'add_to_cart', input: Record<string, unknown>) => Promise<unknown> = async (name, input) => {
      const output = await executeGenieTool(toolContext(), name, input as never)
      if (name === 'get_menu') menuOutputs.push(output as Awaited<ReturnType<typeof getMenu>>)
      return output
    }
    const broad = await executeGenieTool(toolContext(), 'search_restaurants', {})
    const first = broad.results.find((restaurant) => restaurant.isOpen)
    assert.ok(first, 'Expected an open Bengaluru restaurant from broad discovery.')

    turns = [...turns, `Show ${first.name}`]
    const firstMenuText = await handleRestaurantFocusedTurn(`Show ${first.name}`, profile.city, conversationContext, run)
    assert.equal(conversationContext.activeRestaurant?.id, first.id)
    const firstMenu = menuOutputs.at(-1)
    assert.ok(firstMenu && firstMenu.items.length > 0, 'The selected restaurant should return its actual menu.')
    const expectedMenu = await getMenu(identity.userId, first.id, { diet: 'veg' })
    const expectedIds = expectedMenu.items.filter((item) => item.available && item.safety.allowed).map((item) => item.id).sort()
    assert.deepEqual(firstMenu.items.map((item) => item.id).sort(), expectedIds)
    for (const item of firstMenu.items) {
      assert.ok(firstMenuText?.includes(item.name), `Selected menu text should display ${item.name}.`)
      assert.ok(firstMenuText?.includes(`₹${item.price}`), `Selected menu text should display the actual price for ${item.name}.`)
    }

    const firstItem = firstMenu.items.find((item) => matchDishOptions(item.name, firstMenu.items).length === 1)
    assert.ok(firstItem, 'Expected one uniquely named safe menu item for a short add command.')
    turns = [...turns, `Add ${firstItem.name}`]
    const added = await handleRestaurantFocusedTurn(`Add ${firstItem.name}`, profile.city, conversationContext, run)
    assert.match(added ?? '', /^Added 1 /)
    const cart = await executeGenieTool(toolContext(), 'view_cart', {})
    assert.equal(cart.restaurant?.id, first.id)
    assert.equal(cart.items.find((item) => item.menuItemId === firstItem.id)?.quantity, 1)

    turns = [...turns, `Remove ${firstItem.name}`]
    await handleRestaurantFocusedTurn(`Remove ${firstItem.name}`, profile.city, conversationContext, run)
    assert.equal((await executeGenieTool(toolContext(), 'view_cart', {})).itemCount, 0)

    const second = broad.results.find((restaurant) => restaurant.isOpen && restaurant.id !== first.id)
    assert.ok(second, 'Expected another open restaurant for switching.')
    turns = [...turns, `Show menu for ${second.name}`]
    const switched = await handleRestaurantFocusedTurn(
      `Show menu for ${second.name}`,
      profile.city,
      conversationContext,
      run,
      second.id,
    )
    assert.equal(conversationContext.activeRestaurant?.id, second.id)
    assert.match(switched ?? '', new RegExp(`Here is the ${second.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} menu`))

    const secondMenu = menuOutputs.at(-1)
    assert.ok(secondMenu && secondMenu.items.length > 0)
    const secondItem = secondMenu.items.find((item) => matchDishOptions(item.name, secondMenu.items).length === 1)
    assert.ok(secondItem, 'Expected one uniquely named item in the switched restaurant menu.')
    turns = [...turns, `Add ${secondItem.name}`]
    const shortFollowUp = await handleRestaurantFocusedTurn(`Add ${secondItem.name}`, profile.city, conversationContext, run)
    assert.match(shortFollowUp ?? '', /^Added 1 /)
    assert.equal(conversationContext.activeRestaurant?.id, second.id)
    const switchedCart = await executeGenieTool(toolContext(), 'view_cart', {})
    assert.equal(switchedCart.restaurant?.id, second.id)
    assert.equal(switchedCart.items.find((item) => item.menuItemId === secondItem.id)?.quantity, 1)

    await assert.rejects(
      executeGenieTool({
        ...toolContext(),
        userTurns: ['Show restaurant R023'],
      }, 'get_menu', { restaurantId: 'R023' }),
      (error: unknown) => error instanceof CommerceError && error.code === 'CITY_RESTRICTION',
    )
  } finally {
    await cleanupTestIdentities(identities)
    await assertCountsRestored(baseline)
  }
})

test('runs natural-language-constrained search, cart edits, malicious-menu filtering, and explicit MCP confirmation', async () => {
  const baseline = await assertExpectedDatabase()
  const identities: string[] = []
  try {
    const identity = await createTestIdentity()
    identities.push(identity.userId)
    const profile = await requireProfile(identity.userId)
    const turns = ['Find spicy vegetarian food under ₹500 in Bengaluru.', 'Make it less spicy.']
    const context: GenieToolContext = {
      userId: identity.userId,
      profile,
      userTurns: turns,
      constraints: deriveConversationConstraints(turns),
    }

    const search = await executeGenieTool(context, 'search_restaurants', {})
    assert.equal(search.city, 'Bengaluru')
    assert.ok(search.results.every((restaurant) => restaurant.city === 'Bengaluru'))
    assert.ok(
      search.results.some((restaurant) =>
        restaurant.matchingDishes.some((dish) => dish.id && dish.name && dish.price >= 0),
      ),
      'Search should expose backend-filtered dish candidates so the assistant can select one for menu verification.',
    )
    assert.ok(search.results.length <= 20, 'Conversational discovery should expose the official per-city restaurant set.')
    const candidates = search.results
    let selected: { restaurantId: string; dishId: string; name: string } | null = null
    for (const restaurant of candidates) {
      const menu = await executeGenieTool(context, 'get_menu', { restaurantId: restaurant.id })
      const dish = menu.items.find((item) => item.available && item.safety.allowed)
      if (dish) {
        selected = { restaurantId: restaurant.id, dishId: dish.id, name: dish.name }
        break
      }
    }
    assert.ok(selected, 'Expected an available dish meeting the request constraints.')

    const one = await executeGenieTool(
      { ...context, userTurns: ['Add one dish'] },
      'add_to_cart',
      { restaurantId: selected.restaurantId, menuItemId: selected.dishId, quantity: 1, mode: 'add' },
    )
    assert.equal(one.items.find((item) => item.menuItemId === selected.dishId)?.quantity, 1)
    const two = await executeGenieTool(
      { ...context, userTurns: ['Add one dish', 'Make it two'] },
      'add_to_cart',
      { restaurantId: selected.restaurantId, menuItemId: selected.dishId, quantity: 2, mode: 'set' },
    )
    assert.equal(two.items.find((item) => item.menuItemId === selected.dishId)?.quantity, 2)
    const removed = await executeGenieTool(
      { ...context, userTurns: [`Remove ${selected.name}`] },
      'add_to_cart',
      { restaurantId: selected.restaurantId, menuItemId: selected.dishId, quantity: 0, mode: 'set' },
    )
    assert.equal(removed.items.length, 0)

    await executeGenieTool(
      { ...context, userTurns: ['Add one dish'] },
      'add_to_cart',
      { restaurantId: selected.restaurantId, menuItemId: selected.dishId, quantity: 1, mode: 'add' },
    )

    for (const [city, restaurantIds] of [
      ['Pune', ['R023']],
      ['Hyderabad', ['R058', 'R118']],
    ] as const) {
      const localIdentity = city === 'Pune'
        ? await createTestIdentity('Pune')
        : city === 'Hyderabad'
          ? await createTestIdentity('Hyderabad')
          : identity
      if (localIdentity !== identity) identities.push(localIdentity.userId)
      const localProfile = localIdentity === identity ? profile : await requireProfile(localIdentity.userId)
      for (const restaurantId of restaurantIds) {
        const menu = await executeGenieTool({
          userId: localIdentity.userId,
          profile: localProfile,
          constraints: deriveConversationConstraints([]),
          userTurns: [],
        }, 'get_menu', { restaurantId })
        assert.equal('untrustedDescription' in menu.restaurant, false)
        assert.ok(menu.items.every((item) => !('untrustedDescription' in item)))
      }
    }

    const preview = await callMcpToolForUser(identity.userId, 'preview_order', {})
    assert.ok(preview.confirmationId)
    const placed = await callMcpToolForUser(identity.userId, 'place_order', {
      confirmationId: preview.confirmationId,
      pricingPolicyAcknowledged: true,
    })
    assert.ok('order' in placed)
    assert.equal(placed.duplicate, false)
    assert.equal(placed.order.items.some((item) => item.menuItemId === selected.dishId), true)
  } finally {
    await cleanupTestIdentities(identities)
    await assertCountsRestored(baseline)
  }
})
