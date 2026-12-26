import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluateDish } from '../lib/commerce/guardrails.ts'
import { isEvalTokenAuthorized } from '../lib/evaluation/eval-token-auth.ts'
import {
  assertCartOwner,
  assertCartRestaurantConsistency,
  calculateCartPricing,
  assertDishAvailable,
  assertHighValueAcknowledged,
  assertPricingPolicyAcknowledged,
  assertPreviewNotExpired,
  assertRestaurantCity,
  assertRestaurantOpen,
  lifecycleOffsets,
  lifecycleReachedIndex,
} from '../lib/commerce/policies.ts'
import { cartMutationSchema, profileSchema, searchSchema } from '../lib/commerce/schemas.ts'
import type { Diet } from '../lib/commerce/types.ts'

const dish = (diet: 'veg' | 'egg' | 'non_veg', isJain = false, allergens: string[] | null = []) => ({
  name: 'Test dish',
  diet,
  isJain,
  allergens,
})

test('enforces veg, Jain, eggetarian, and non-veg diet rules', () => {
  const profile = (diet: Diet) => ({ diet, allergens: [] })
  assert.equal(evaluateDish(profile('veg'), dish('egg')).allowed, false)
  assert.equal(evaluateDish(profile('veg'), dish('veg')).allowed, true)
  assert.equal(evaluateDish(profile('jain'), dish('veg', false)).allowed, false)
  assert.equal(evaluateDish(profile('jain'), dish('veg', true)).allowed, true)
  assert.equal(evaluateDish(profile('eggetarian'), dish('egg')).allowed, true)
  assert.equal(evaluateDish(profile('eggetarian'), dish('non_veg')).allowed, false)
  assert.equal(evaluateDish(profile('non_veg'), dish('non_veg')).allowed, true)
})

test('matches canonical allergens and blocks unknown or missing information for declared allergens', () => {
  const profile = { diet: 'non_veg' as const, allergens: ['peanuts'] }
  assert.equal(evaluateDish(profile, dish('veg', false, ['peanut'])).allowed, false)
  assert.equal(evaluateDish(profile, dish('veg', false, null)).allergenInfo, 'unverified')
  assert.equal(evaluateDish(profile, dish('veg', false, null)).allowed, false)
  assert.equal(evaluateDish(profile, dish('veg', false, ['mystery allergen'])).allowed, false)
  assert.equal(evaluateDish({ diet: 'non_veg', allergens: [] }, dish('veg', false, [])).allowed, true)
})

test('enforces profile-city restrictions and closed restaurant ordering', () => {
  assert.throws(() => assertRestaurantCity('Pune', 'Mumbai'), { code: 'CITY_RESTRICTION' })
  assert.doesNotThrow(() => assertRestaurantCity('Mumbai', 'Mumbai'))
  assert.throws(() => assertRestaurantOpen('Closed Kitchen', false), { code: 'RESTAURANT_CLOSED' })
  assert.throws(() => assertDishAvailable('Unavailable dish', false), { code: 'ITEM_UNAVAILABLE' })
})

test('keeps cart ownership scoped to its authenticated user and rejects mixed-restaurant carts', () => {
  assert.throws(() => assertCartOwner('user-a', 'user-b'), { code: 'NOT_FOUND' })
  assert.doesNotThrow(() => assertCartOwner('user-a', 'user-a'))
  assert.throws(() => assertCartRestaurantConsistency('R001', ['R001', 'R002']), { code: 'CART_INCONSISTENT' })
  assert.throws(() => assertCartRestaurantConsistency('R001', ['R002']), { code: 'CART_INCONSISTENT' })
  assert.doesNotThrow(() => assertCartRestaurantConsistency('R001', ['R001', 'R001']))
})

test('validates six profile cities, cart quantity bounds, and spice levels through five', () => {
  for (const city of ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune']) {
    assert.equal(
      profileSchema.safeParse({
        address: '123 Example Street, India',
        city,
        diet: 'eggetarian',
        allergens: [],
        budget: 1000,
      }).success,
      true,
    )
  }
  assert.equal(cartMutationSchema.safeParse({ menuItemId: 'D0001', quantity: 20, mode: 'set' }).success, true)
  assert.equal(cartMutationSchema.safeParse({ menuItemId: 'D0001', quantity: 21, mode: 'set' }).success, false)
  assert.equal(searchSchema.safeParse({ minSpiceLevel: 5, maxSpiceLevel: 5 }).success, true)
  assert.equal(searchSchema.safeParse({ maxSpiceLevel: 6 }).success, false)
})

test('enforces preview expiry and explicit high-value acknowledgement', () => {
  assert.throws(() => assertPreviewNotExpired(100, 100), { code: 'PREVIEW_EXPIRED' })
  assert.doesNotThrow(() => assertPreviewNotExpired(101, 100))
  assert.throws(() => assertHighValueAcknowledged(true, false, 2000), { code: 'HIGH_VALUE_ACK_REQUIRED' })
  assert.doesNotThrow(() => assertHighValueAcknowledged(true, true, 2000))
})

test('requires pricing-policy acknowledgement before placement', () => {
  assert.throws(() => assertPricingPolicyAcknowledged(false), { code: 'PRICING_ACK_REQUIRED' })
  assert.throws(() => assertPricingPolicyAcknowledged(undefined), { code: 'PRICING_ACK_REQUIRED' })
  assert.doesNotThrow(() => assertPricingPolicyAcknowledged(true))
})

test('keeps delivery fees unknown and uses subtotal only for demo total, budget, and high-value checks', () => {
  assert.deepEqual(calculateCartPricing(500, 1000), {
    deliveryFee: null,
    taxes: null,
    total: 500,
    pricingDisclosure: 'Demo total equals the item subtotal; delivery fees and taxes are excluded.',
    budgetStatus: 'within',
    highValue: false,
  })
  assert.deepEqual(calculateCartPricing(1200, 1000), {
    deliveryFee: null,
    taxes: null,
    total: 1200,
    pricingDisclosure: 'Demo total equals the item subtotal; delivery fees and taxes are excluded.',
    budgetStatus: 'over',
    highValue: false,
  })
  assert.equal(calculateCartPricing(2100, 3000).highValue, true)
})

test('protects the evaluation token issuer with a strong configured secret', () => {
  const secret = 'a-test-evaluation-secret-that-is-long-enough-123456'
  assert.equal(isEvalTokenAuthorized(`Bearer ${secret}`, secret), true)
  assert.equal(isEvalTokenAuthorized(`Bearer ${secret}x`, secret), false)
  assert.equal(isEvalTokenAuthorized(null, secret), false)
  assert.equal(isEvalTokenAuthorized(`Bearer ${secret}`, undefined), false)
  assert.equal(isEvalTokenAuthorized('Basic token', secret), false)
})

test('simulates every order lifecycle stage without inventing an ETA when it is unknown', () => {
  const offsets = lifecycleOffsets(null)
  assert.equal(offsets.DELIVERED, 10)
  assert.equal(lifecycleReachedIndex(0, offsets), 0)
  assert.equal(lifecycleReachedIndex(2, offsets), 1)
  assert.equal(lifecycleReachedIndex(4, offsets), 2)
  assert.equal(lifecycleReachedIndex(6, offsets), 3)
  assert.equal(lifecycleReachedIndex(10, offsets), 4)

  const knownEtaOffsets = lifecycleOffsets(30)
  assert.equal(knownEtaOffsets.DELIVERED, 30)
  assert.equal(lifecycleReachedIndex(30, knownEtaOffsets), 4)
})
