import 'server-only'
import { randomBytes } from 'node:crypto'
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { numericToNumber } from '@/lib/db/numeric'
import {
  cartItems,
  carts,
  menuItems,
  orderPreviews,
  orders,
  profiles,
  restaurants,
  user,
} from '@/lib/db/schema'
import { CommerceError } from './errors'
import { dietViolationCode, evaluateDish } from './guardrails'
import {
  assertCartOwner,
  assertCartRestaurantConsistency,
  assertDishAvailable,
  assertHighValueAcknowledged,
  assertPricingPolicyAcknowledged,
  assertPreviewNotExpired,
  assertRestaurantCity,
  assertRestaurantOpen,
  calculateCartPricing,
  lifecycleOffsets,
  lifecycleReachedIndex,
} from './policies'
import {
  DEMO_PRICING_DISCLOSURE,
  HIGH_VALUE_THRESHOLD,
  ORDER_STEPS,
  type CartView,
  type Diet,
  type MenuItem,
  type Order,
  type OrderItem,
  type OrderPreview,
  type OrderStatus,
  type Profile,
  type Restaurant,
  type RestaurantResult,
  normalizeSupportedCity,
} from './types'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
type Executor = typeof db | Tx

const PREVIEW_TTL_MS = 10 * 60 * 1000
const MAX_QTY = 20

function newId(prefix: string) {
  return `${prefix}_${randomBytes(9).toString('base64url')}`
}

// ---------------------------------------------------------------- profile

export async function getProfile(userId: string, ex: Executor = db): Promise<Profile | null> {
  const rows = await ex
    .select({
      userId: user.id,
      name: user.name,
      email: user.email,
      phone: profiles.phone,
      address: profiles.address,
      city: profiles.city,
      diet: profiles.diet,
      allergens: profiles.allergens,
      budget: profiles.budget,
    })
    .from(user)
    .innerJoin(profiles, eq(profiles.userId, user.id))
    .where(eq(user.id, userId))
    .limit(1)
  const row = rows[0]
  if (!row) return null
  return { ...row, diet: row.diet as Diet }
}

export async function requireProfile(userId: string, ex: Executor = db) {
  const profile = await getProfile(userId, ex)
  if (!profile) {
    throw new CommerceError('PROFILE_REQUIRED', 'Complete your delivery and dietary profile first.')
  }
  return profile
}

async function lockProfile(tx: Tx, userId: string) {
  await tx
    .select({ userId: profiles.userId })
    .from(profiles)
    .where(eq(profiles.userId, userId))
    .for('update')
    .limit(1)
  return requireProfile(userId, tx)
}

export async function upsertProfile(
  userId: string,
  input: Omit<Profile, 'userId' | 'email' | 'name'> & { name?: string },
) {
  await db.transaction(async (tx) => {
    if (input.name) {
      await tx.update(user).set({ name: input.name, updatedAt: new Date() }).where(eq(user.id, userId))
    }
    const values = {
      phone: input.phone,
      address: input.address,
      city: input.city,
      diet: input.diet,
      allergens: input.allergens,
      budget: input.budget,
      updatedAt: new Date(),
    }
    await tx
      .insert(profiles)
      .values({ userId, ...values })
      .onConflictDoUpdate({ target: profiles.userId, set: values })
    // A profile change can change what is allowed in the cart, so any
    // outstanding confirmation must be regenerated.
    await tx
      .delete(orderPreviews)
      .where(and(eq(orderPreviews.userId, userId), isNull(orderPreviews.usedAt)))
    await bumpCartVersion(tx, userId)
  })
  return requireProfile(userId)
}

// ---------------------------------------------------------------- catalogue

function toRestaurant(r: typeof restaurants.$inferSelect): Restaurant {
  return {
    ...r,
    rating: numericToNumber(r.rating) ?? 0,
    lat: numericToNumber(r.lat),
    lng: numericToNumber(r.lng),
  }
}

function toMenuItem(m: typeof menuItems.$inferSelect, profile: Profile): MenuItem {
  const dish = {
    ...m,
    diet: m.diet as MenuItem['diet'],
    rating: numericToNumber(m.rating),
  }
  return { ...dish, safety: evaluateDish(profile, dish) }
}

export type SearchFilters = {
  query?: string
  dishQuery?: string
  cuisine?: string
  vegOnly?: boolean
  maxDishPrice?: number
  minRating?: number
  maxDeliveryMins?: number
  minSpiceLevel?: number
  maxSpiceLevel?: number
  openOnly?: boolean
}

export async function searchRestaurants(
  userId: string,
  filters: SearchFilters,
): Promise<{ city: string; results: RestaurantResult[] }> {
  const profile = await requireProfile(userId)
  const city = normalizeSupportedCity(profile.city) ?? profile.city
  const cityValues = city === 'Bengaluru' ? ['Bengaluru', 'Bangalore'] : [city]
  const rs = (await db.select().from(restaurants).where(inArray(restaurants.city, cityValues))).map(
    toRestaurant,
  )
  const ids = rs.map((r) => r.id)
  const dishes = ids.length
    ? (await db.select().from(menuItems).where(inArray(menuItems.restaurantId, ids))).map((m) =>
        toMenuItem(m, profile),
      )
    : []

  const q = filters.query?.trim().toLowerCase()
  const dishQuery = filters.dishQuery?.trim().toLowerCase()
  const cuisine = filters.cuisine?.trim().toLowerCase()
  const results: RestaurantResult[] = []
  for (const r of rs) {
    if (filters.openOnly && !r.isOpen) continue
    if (filters.minRating !== undefined && r.rating < filters.minRating) continue
    if (
      filters.maxDeliveryMins !== undefined &&
      (r.deliveryMins === null || r.deliveryMins > filters.maxDeliveryMins)
    ) continue
    if (cuisine && !r.cuisines.some((c) => c.toLowerCase().includes(cuisine))) continue

    const nameMatch = q ? r.name.toLowerCase().includes(q) || r.cuisines.some((c) => c.toLowerCase().includes(q)) : false

    const matching = dishes.filter((d) => {
      if (d.restaurantId !== r.id || !d.available || !d.safety.allowed) return false
      if (filters.vegOnly && d.diet !== 'veg') return false
      if (filters.maxDishPrice !== undefined && d.price > filters.maxDishPrice) return false
      if (filters.minSpiceLevel !== undefined && d.spiceLevel < filters.minSpiceLevel) return false
      if (filters.maxSpiceLevel !== undefined && d.spiceLevel > filters.maxSpiceLevel) return false
      if (dishQuery && !matchesDishQuery(dishQuery, d.name)) return false
      if (q && !nameMatch && !matchesDishQuery(q, `${d.name} ${d.category ?? ''} ${(d.ingredients ?? []).join(' ')}`)) {
        return false
      }
      return true
    })

    if (filters.vegOnly && !r.isPureVeg && matching.length === 0) continue
    if (
      (filters.maxDishPrice !== undefined ||
        filters.minSpiceLevel !== undefined ||
        filters.maxSpiceLevel !== undefined ||
        filters.vegOnly ||
        (q && !nameMatch) ||
        dishQuery) &&
      matching.length === 0
    ) continue

    results.push({
      ...r,
      matchingDishes: matching
        .slice(0, 4)
        .map(({ id, name, price, spiceLevel, diet }) => ({ id, name, price, spiceLevel, diet })),
    })
  }

  results.sort((a, b) => Number(b.isOpen) - Number(a.isOpen) || b.rating - a.rating)
  return { city, results }
}

function matchesDishQuery(query: string, text: string) {
  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean)
  const wanted = normalize(query)
  const available = normalize(text)
  if (!wanted.length || !available.length) return false
  return wanted.every((term) => available.some((word) => word.includes(term) || term.includes(word) || editDistanceAtMostOne(term, word)))
}

function editDistanceAtMostOne(a: string, b: string) {
  if (a === b) return true
  if (Math.abs(a.length - b.length) > 1) return false
  if (a.length === b.length) {
    const differences = [...a].reduce((count, char, index) => count + Number(char !== b[index]), 0)
    if (differences <= 1) return true
    for (let index = 0; index < a.length - 1; index += 1) {
      if (a[index] !== b[index] && a[index] === b[index + 1] && a[index + 1] === b[index]) {
        return a.slice(0, index) + a[index + 1] + a[index] + a.slice(index + 2) === b
      }
    }
    return false
  }
  const shorter = a.length < b.length ? a : b
  const longer = a.length < b.length ? b : a
  let shortIndex = 0
  let longIndex = 0
  let skipped = false
  while (shortIndex < shorter.length && longIndex < longer.length) {
    if (shorter[shortIndex] === longer[longIndex]) {
      shortIndex += 1
      longIndex += 1
    } else if (skipped) return false
    else {
      skipped = true
      longIndex += 1
    }
  }
  return true
}

export async function getMenu(
  userId: string,
  restaurantId: string,
  filters: { query?: string; diet?: 'veg' | 'egg' | 'non_veg'; safeOnly?: boolean } = {},
) {
  const profile = await requireProfile(userId)
  const [r] = await db.select().from(restaurants).where(eq(restaurants.id, restaurantId)).limit(1)
  if (!r) throw new CommerceError('NOT_FOUND', 'Restaurant not found.')
  assertRestaurantCity(r.city, profile.city)
  let items = (
    await db.select().from(menuItems).where(eq(menuItems.restaurantId, restaurantId))
  ).map((m) => toMenuItem(m, profile))
  const q = filters.query?.trim().toLowerCase()
  if (q) {
    items = items.filter((d) =>
      `${d.name} ${d.category} ${(d.ingredients ?? []).join(' ')}`.toLowerCase().includes(q),
    )
  }
  if (filters.diet) items = items.filter((d) => d.diet === filters.diet)
  if (filters.safeOnly) items = items.filter((d) => d.safety.allowed)
  const categories = [
    ...new Set(items.map((d) => d.category).filter((category): category is string => category !== null)),
  ]
  return { restaurant: toRestaurant(r), categories, items }
}

// ---------------------------------------------------------------- cart

async function bumpCartVersion(tx: Executor, userId: string, restaurantId?: string | null) {
  const set: Partial<typeof carts.$inferInsert> = { updatedAt: new Date() }
  if (restaurantId !== undefined) set.restaurantId = restaurantId
  const [row] = await tx
    .insert(carts)
    .values({ userId, restaurantId: restaurantId ?? null, version: 1 })
    .onConflictDoUpdate({
      target: carts.userId,
      set: { ...set, version: sql`${carts.version} + 1` },
    })
    .returning()
  return row
}

function assertDishAllowed(profile: Profile, dish: MenuItem) {
  if (dish.safety.allowed) return
  const code = dietViolationCode(profile, dish)
    ? 'DIET_VIOLATION'
    : dish.safety.allergenInfo === 'unverified'
      ? 'ALLERGEN_UNVERIFIED'
      : 'ALLERGEN_VIOLATION'
  throw new CommerceError(code, dish.safety.reasons.join('; '))
}

export async function addToCart(
  userId: string,
  input: { menuItemId: string; quantity: number; mode: 'add' | 'set'; replaceCart?: boolean },
): Promise<CartView> {
  if (!Number.isInteger(input.quantity) || input.quantity < 0 || input.quantity > MAX_QTY) {
    throw new CommerceError('VALIDATION', `Quantity must be a whole number between 0 and ${MAX_QTY}.`)
  }
  if (input.mode === 'add' && input.quantity === 0) {
    throw new CommerceError('VALIDATION', 'Quantity to add must be at least 1.')
  }
  await db.transaction(async (tx) => {
    const profile = await lockProfile(tx, userId)
    const [row] = await tx.select().from(menuItems).where(eq(menuItems.id, input.menuItemId)).limit(1)
    if (!row) throw new CommerceError('NOT_FOUND', 'Dish not found.')
    const dish = toMenuItem(row, profile)

    // Lock the cart row so concurrent updates serialize.
    await tx.insert(carts).values({ userId, version: 0 }).onConflictDoNothing()
    const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).for('update')
    const existing = await tx.select().from(cartItems).where(eq(cartItems.userId, userId))
    const existingDishes = existing.length
      ? await tx
          .select({ id: menuItems.id, restaurantId: menuItems.restaurantId })
          .from(menuItems)
          .where(inArray(menuItems.id, existing.map((item) => item.menuItemId)))
      : []
    if (existingDishes.length !== existing.length) {
      throw new CommerceError(
        'CART_INCONSISTENT',
        'Your cart contains a dish that is no longer available. Clear it before continuing.',
      )
    }
    const existingRestaurantIds = existingDishes.map((item) => item.restaurantId)
    assertCartRestaurantConsistency(cart.restaurantId, existingRestaurantIds)
    assertCartOwner(userId, cart.userId)
    const current = existing.find((c) => c.menuItemId === dish.id)
    const nextQty = input.mode === 'set' ? input.quantity : (current?.quantity ?? 0) + input.quantity

    if (nextQty > MAX_QTY) {
      throw new CommerceError('VALIDATION', `You can order at most ${MAX_QTY} of one dish.`)
    }

    if (nextQty === 0) {
      if (current) await tx.delete(cartItems).where(eq(cartItems.id, current.id))
      const remaining = existing.filter((c) => c.menuItemId !== dish.id).length
      await bumpCartVersion(tx, userId, remaining === 0 ? null : cart.restaurantId)
      return
    }

    const increasing = nextQty > (current?.quantity ?? 0)
    if (increasing) {
      const [r] = await tx.select().from(restaurants).where(eq(restaurants.id, dish.restaurantId)).limit(1)
      if (!r) throw new CommerceError('NOT_FOUND', 'Restaurant not found.')
      assertRestaurantCity(r.city, profile.city)
      assertRestaurantOpen(r.name, r.isOpen)
      assertDishAvailable(dish.name, dish.available)
      assertDishAllowed(profile, dish)
    }

    const existingRestaurantId = existingRestaurantIds[0] ?? cart.restaurantId
    const otherRestaurant = existing.length > 0 && existingRestaurantId !== dish.restaurantId
    if (otherRestaurant) {
      if (!input.replaceCart) {
        throw new CommerceError(
          'DIFFERENT_RESTAURANT',
          'Your cart has dishes from another restaurant. Clear it first or confirm replacing the cart.',
        )
      }
      await tx.delete(cartItems).where(eq(cartItems.userId, userId))
    }

    if (current && !otherRestaurant) {
      await tx.update(cartItems).set({ quantity: nextQty }).where(eq(cartItems.id, current.id))
    } else {
      await tx
        .insert(cartItems)
        .values({ userId, menuItemId: dish.id, quantity: nextQty })
        .onConflictDoUpdate({ target: [cartItems.userId, cartItems.menuItemId], set: { quantity: nextQty } })
    }
    await bumpCartVersion(tx, userId, dish.restaurantId)
  })

  return viewCart(userId)
}

export async function clearCart(userId: string) {
  await db.transaction(async (tx) => {
    await tx.delete(cartItems).where(eq(cartItems.userId, userId))
    await bumpCartVersion(tx, userId, null)
  })
  return viewCart(userId)
}

async function buildCart(ex: Executor, profile: Profile): Promise<CartView> {
  const [cart] = await ex.select().from(carts).where(eq(carts.userId, profile.userId)).limit(1)
  if (cart) assertCartOwner(profile.userId, cart.userId)
  const storedItems = await ex.select().from(cartItems).where(eq(cartItems.userId, profile.userId))
  const lines = await ex
    .select({ item: cartItems, dish: menuItems })
    .from(cartItems)
    .innerJoin(menuItems, eq(menuItems.id, cartItems.menuItemId))
    .where(eq(cartItems.userId, profile.userId))
    .orderBy(cartItems.addedAt)
  if (lines.length !== storedItems.length) {
    throw new CommerceError(
      'CART_INCONSISTENT',
      'Your cart contains a dish that is no longer available. Clear it before continuing.',
    )
  }
  assertCartRestaurantConsistency(
    cart?.restaurantId,
    lines.map(({ dish }) => dish.restaurantId),
  )

  let restaurant: CartView['restaurant'] = null
  if (lines.length > 0) {
    const [r] = await ex
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, lines[0].dish.restaurantId))
      .limit(1)
    if (r) {
      restaurant = {
        id: r.id,
        name: r.name,
        area: r.area,
        city: r.city,
        deliveryMins: r.deliveryMins,
        isOpen: r.isOpen,
        imageUrl: r.imageUrl,
      }
    }
  }

  const items = lines.map(({ item, dish }) => {
    const m = toMenuItem(dish, profile)
    return {
      menuItemId: m.id,
      name: m.name,
      price: m.price,
      quantity: item.quantity,
      lineTotal: m.price * item.quantity,
      diet: m.diet,
      spiceLevel: m.spiceLevel,
      available: m.available,
      safety: m.safety,
    }
  })
  const subtotal = items.reduce((s, i) => s + i.lineTotal, 0)
  const pricing = calculateCartPricing(subtotal, profile.budget)
  return {
    version: cart?.version ?? 0,
    restaurant,
    items,
    itemCount: items.reduce((s, i) => s + i.quantity, 0),
    subtotal,
    ...pricing,
    budget: profile.budget,
  }
}

export async function viewCart(userId: string) {
  const profile = await requireProfile(userId)
  return buildCart(db, profile)
}

// ---------------------------------------------------------------- orders

function validateCartForOrder(
  cart: CartView,
  profile: Pick<Profile, 'city'>,
): asserts cart is CartView & { total: number; highValue: boolean } {
  if (cart.items.length === 0 || !cart.restaurant) {
    throw new CommerceError('CART_EMPTY', 'Your cart is empty.')
  }
  assertRestaurantOpen(cart.restaurant.name, cart.restaurant.isOpen)
  assertRestaurantCity(cart.restaurant.city, profile.city)
  for (const line of cart.items) {
    assertDishAvailable(line.name, line.available)
    if (!line.safety.allowed) {
      throw new CommerceError(
        line.safety.dietAllowed
          ? line.safety.allergenInfo === 'unverified'
            ? 'ALLERGEN_UNVERIFIED'
            : 'ALLERGEN_VIOLATION'
          : 'DIET_VIOLATION',
        line.safety.reasons.join('; '),
      )
    }
  }
}

export async function previewOrder(userId: string): Promise<OrderPreview> {
  return db.transaction(async (tx) => {
    const profile = await lockProfile(tx, userId)
    await tx.insert(carts).values({ userId, version: 0 }).onConflictDoNothing()
    const [cartRow] = await tx.select().from(carts).where(eq(carts.userId, userId)).for('update')
    assertCartOwner(userId, cartRow.userId)
    const cart = await buildCart(tx, profile)
    validateCartForOrder(cart, profile)

    const warnings: string[] = [
      DEMO_PRICING_DISCLOSURE,
      'Budget checks use item subtotal only; delivery fees and taxes are excluded.',
    ]
    if (cart.budgetStatus === 'over') {
      warnings.push(`Item subtotal ₹${cart.subtotal} is over your default budget of ₹${profile.budget}; budget checks exclude delivery fees and taxes.`)
    }
    if (cart.highValue) {
      warnings.push(`Orders above ₹${HIGH_VALUE_THRESHOLD} need an extra confirmation.`)
    }
    if (profile.allergens.length > 0) {
      warnings.push(`Checked against your declared allergens: ${profile.allergens.join(', ')}.`)
    }

    const confirmationId = newId('cnf')
    const expiresAt = new Date(Date.now() + PREVIEW_TTL_MS)
    const preview: OrderPreview = {
      confirmationId,
      expiresAt: expiresAt.toISOString(),
      requiresPricingPolicyAck: true,
      requiresHighValueAck: cart.highValue,
      cart,
      deliveryAddress: profile.address,
      city: profile.city,
      etaMinutes: cart.restaurant!.deliveryMins,
      warnings,
    }
    await tx.insert(orderPreviews).values({
      id: confirmationId,
      userId,
      cartVersion: cart.version,
      snapshot: preview,
      total: cart.total,
      requiresHighValueAck: cart.highValue,
      expiresAt,
    })
    return preview
  })
}

export async function placeOrder(
  userId: string,
  input: { confirmationId: string; pricingPolicyAcknowledged: boolean; highValueAcknowledged?: boolean },
): Promise<{ order: Order; duplicate: boolean }> {
  const result = await db.transaction(async (tx) => {
    const profile = await lockProfile(tx, userId)
    const [preview] = await tx
      .select()
      .from(orderPreviews)
      .where(and(eq(orderPreviews.id, input.confirmationId), eq(orderPreviews.userId, userId)))
      .for('update')
    if (!preview) throw new CommerceError('PREVIEW_INVALID', 'This confirmation ID is not valid.')

    if (preview.usedAt && preview.orderId) {
      throw new CommerceError('PREVIEW_ALREADY_USED', 'This confirmation ID has already been used.')
    }
    assertPreviewNotExpired(preview.expiresAt.getTime(), Date.now())
    assertPricingPolicyAcknowledged(input.pricingPolicyAcknowledged)

    await tx.insert(carts).values({ userId, version: 0 }).onConflictDoNothing()
    const [cartRow] = await tx.select().from(carts).where(eq(carts.userId, userId)).for('update')
    if (cartRow.version !== preview.cartVersion) {
      throw new CommerceError('CART_CHANGED', 'Your cart changed after the preview. Please review the order again.')
    }
    assertHighValueAcknowledged(
      preview.requiresHighValueAck,
      input.highValueAcknowledged,
      HIGH_VALUE_THRESHOLD,
    )

    const cart = await buildCart(tx, profile)
    validateCartForOrder(cart, profile)
    if (cart.total !== preview.total) {
      throw new CommerceError('CART_CHANGED', 'Prices changed since the preview. Please review the order again.')
    }

    const orderId = newId('ord')
    const items: OrderItem[] = cart.items.map((i) => ({
      menuItemId: i.menuItemId,
      name: i.name,
      price: i.price,
      quantity: i.quantity,
    }))
    await tx.insert(orders).values({
      id: orderId,
      userId,
      restaurantId: cart.restaurant!.id,
      restaurantName: cart.restaurant!.name,
      items,
      subtotal: cart.subtotal,
      // Legacy non-null DB column: zero is an internal compatibility sentinel only.
      // Public order responses always expose this amount as unknown (null).
      deliveryFee: 0,
      taxes: 0,
      total: cart.total,
      address: profile.address,
      city: profile.city,
      status: 'PLACED',
      etaMinutes: cart.restaurant!.deliveryMins,
      confirmationId: preview.id,
    })
    await tx
      .update(orderPreviews)
      .set({ usedAt: new Date(), orderId })
      .where(eq(orderPreviews.id, preview.id))
    await tx.delete(cartItems).where(eq(cartItems.userId, userId))
    await bumpCartVersion(tx, userId, null)
    return { orderId, duplicate: false }
  })

  const order = await trackOrder(userId, result.orderId)
  return { order, duplicate: result.duplicate }
}

function deriveOrder(row: typeof orders.$inferSelect): Order {
  const placed = row.placedAt.getTime()
  const cancelled = row.status === 'CANCELLED'
  const offsets = lifecycleOffsets(row.etaMinutes)
  // A cancelled order freezes at the step it had reached when cancelled.
  const referenceTime = cancelled ? (row.cancelledAt?.getTime() ?? placed) : Date.now()
  const elapsedMin = (referenceTime - placed) / 60000
  const reachedIdx = lifecycleReachedIndex(elapsedMin, offsets)
  const status: OrderStatus = cancelled ? 'CANCELLED' : ORDER_STEPS[reachedIdx]
  const isDemoSubtotal = row.total === row.subtotal

  return {
    id: row.id,
    restaurantId: row.restaurantId,
    restaurantName: row.restaurantName,
    items: row.items as OrderItem[],
    subtotal: row.subtotal,
    deliveryFee: null,
    taxes: null,
    total: row.total,
    pricingMode: isDemoSubtotal ? 'demo_subtotal' : 'legacy_recorded',
    pricingDisclosure: isDemoSubtotal
      ? DEMO_PRICING_DISCLOSURE
      : 'This previously recorded order has an unavailable delivery-fee and tax breakdown.',
    address: row.address,
    city: row.city,
    status,
    etaMinutes: row.etaMinutes,
    placedAt: row.placedAt.toISOString(),
    statusUpdatedAt: row.statusUpdatedAt.toISOString(),
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    estimatedDeliveryAt:
      row.etaMinutes === null ? null : new Date(placed + row.etaMinutes * 60000).toISOString(),
    canCancel: status === 'PLACED' || status === 'ACCEPTED',
    timeline: ORDER_STEPS.map((s, i) => ({
      status: s,
      at: i <= reachedIdx ? new Date(placed + offsets[s] * 60000).toISOString() : null,
      reached: i <= reachedIdx,
    })),
  }
}

async function persistStatus(ex: Executor, row: typeof orders.$inferSelect) {
  const order = deriveOrder(row)
  if (order.status !== row.status) {
    await ex
      .update(orders)
      .set({ status: order.status, statusUpdatedAt: new Date() })
      .where(and(eq(orders.id, row.id), eq(orders.userId, row.userId)))
  }
  return order
}

export async function trackOrder(userId: string, orderId: string) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
      .for('update')
      .limit(1)
    if (!row) throw new CommerceError('NOT_FOUND', 'Order not found.')
    return persistStatus(tx, row)
  })
}

export async function listOrders(userId: string) {
  const rows = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, userId))
    .orderBy(desc(orders.placedAt))
    .limit(50)
  return Promise.all(rows.map((row) => trackOrder(userId, row.id)))
}

export async function cancelOrder(userId: string, orderId: string) {
  const result = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
      .for('update')
      .limit(1)
    if (!row) throw new CommerceError('NOT_FOUND', 'Order not found.')
    const current = deriveOrder(row)
    if (current.status === 'CANCELLED') {
      return { order: current, cannotCancel: false, status: current.status }
    }
    if (!current.canCancel) {
      await persistStatus(tx, row)
      return { order: null, cannotCancel: true, status: current.status }
    }
    await tx
      .update(orders)
      .set({ status: 'CANCELLED', cancelledAt: new Date(), statusUpdatedAt: new Date() })
      .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
    return { order: null, cannotCancel: false, status: current.status }
  })
  if (result.cannotCancel) {
    throw new CommerceError(
      'CANCEL_NOT_ALLOWED',
      `Orders can only be cancelled before preparation starts. This order is ${result.status.replaceAll('_', ' ').toLowerCase()}.`,
    )
  }
  return result.order ?? trackOrder(userId, orderId)
}
