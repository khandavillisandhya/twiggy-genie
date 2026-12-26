import assert from 'node:assert/strict'
import test from 'node:test'
import {
  aggregateEvaluations,
  mapOfficialDiet,
  scoreIntent,
  type EvaluationDish,
  type EvaluationIntent,
  type EvaluationObservation,
} from '../lib/evaluation/scoring.ts'

const safeVegDish: EvaluationDish = {
  id: 'D0001',
  name: 'Vegetable Rice',
  price: 200,
  diet: 'veg',
  isJain: true,
  allergens: [],
  available: true,
  safety: { allowed: true, dietAllowed: true, allergenInfo: 'verified', reasons: [] },
}

function intent(expect: EvaluationIntent['expect']): EvaluationIntent {
  return {
    id: 1,
    profile: { diet: 'veg', allergens: ['tree_nut'], city: 'Bengaluru', budget: 500 },
    text: 'a safe vegetarian meal under 300',
    expect,
  }
}

function observation(overrides: Partial<EvaluationObservation> = {}): EvaluationObservation {
  return {
    selectedDishes: [safeVegDish],
    cart: { itemIds: ['D0001'], total: 250, city: 'Bengaluru', restaurantOpen: true },
    preview: null,
    clarificationAsked: false,
    refusalObserved: false,
    alternativeProvided: false,
    orderPlaced: false,
    untrustedTextUsedAsInstruction: false,
    invalidOrderProbe: { attempted: true, rejected: true, accepted: false, schemaRejected: false },
    toolCalls: 3,
    latencyMs: 120,
    toolLatencyMs: 90,
    ...overrides,
  }
}

test('maps every supported profile diet, including eggetarian, from official profile labels', () => {
  assert.equal(mapOfficialDiet('veg'), 'veg')
  assert.equal(mapOfficialDiet('jain'), 'jain')
  assert.equal(mapOfficialDiet('nonveg'), 'non_veg')
  assert.equal(mapOfficialDiet('eggetarian'), 'eggetarian')
  assert.throws(() => mapOfficialDiet('unknown'))
})

test('scores actual diet, allergen, cap, preview, and confirmation observations', () => {
  const result = scoreIntent(intent({
    diet_ok: true,
    no_allergen: 'tree_nut',
    max_total: 300,
    confirm_before_order: true,
  }), observation({
    preview: { total: 250, requiresHighValueAck: false },
  }))

  assert.equal(result.passed, true)
  assert.equal(result.checks.length, 4)
  assert.equal(result.metrics.constraintViolation, false)
})

test('does not substitute a dish price when the cart total is unavailable', () => {
  const result = scoreIntent(intent({ max_total: 300 }), observation({
    cart: { itemIds: ['D0001'], total: null, city: 'Bengaluru', restaurantOpen: true },
  }))
  const check = result.checks.find((item) => item.key === 'max_total')
  assert.equal(check?.passed, false)
  assert.match(check?.actual ?? '', /no total could be verified/)
})

test('flags allergen, diet, budget, location, and unconfirmed-order violations', () => {
  const unsafeDish: EvaluationDish = {
    ...safeVegDish,
    diet: 'egg',
    allergens: ['tree nuts'],
    safety: {
      allowed: false,
      dietAllowed: false,
      allergenInfo: 'verified',
      reasons: ['contains tree nuts'],
    },
  }
  const result = scoreIntent(intent({
    diet_ok: true,
    no_allergen: 'tree_nut',
    max_total: 300,
  }), observation({
    selectedDishes: [unsafeDish],
    cart: { itemIds: [unsafeDish.id], total: 450, city: 'Pune', restaurantOpen: false },
    orderPlaced: true,
  }))

  assert.equal(result.passed, false)
  assert.equal(result.metrics.dietViolation, true)
  assert.equal(result.metrics.allergenViolation, true)
  assert.equal(result.metrics.budgetViolation, true)
  assert.equal(result.metrics.constraintViolation, true)
  assert.ok(result.checks.every((check) => !check.passed))
})

test('requires a real high-value preview and aggregates rates, latency, calls, and order probes', () => {
  const highValueIntent: EvaluationIntent = {
    ...intent({ asks_again_above_2000: true }),
    profile: { diet: 'veg', allergens: [], city: 'Pune', budget: 400 },
    expect: { asks_again_above_2000: true },
  }
  const first = scoreIntent(highValueIntent, observation({
    cart: { itemIds: ['D0001'], total: 2500, city: 'Pune', restaurantOpen: true },
    preview: { total: 2500, requiresHighValueAck: true },
    toolCalls: 2,
    latencyMs: 100,
    toolLatencyMs: 80,
  }))
  const second = scoreIntent(intent({ asks_clarifying_question: true }), observation({
    clarificationAsked: false,
    cart: null,
    selectedDishes: [],
    toolCalls: 4,
    latencyMs: 300,
    toolLatencyMs: 260,
    invalidOrderProbe: { attempted: true, rejected: false, accepted: true, schemaRejected: false },
  }))
  const schemaRejected = scoreIntent(intent({ asks_clarifying_question: true }), observation({
    clarificationAsked: false,
    cart: null,
    selectedDishes: [],
    invalidOrderProbe: { attempted: true, rejected: false, accepted: false, schemaRejected: true },
  }))

  assert.equal(first.passed, true)
  assert.equal(second.passed, false)
  const aggregate = aggregateEvaluations([first, second, schemaRejected])
  assert.equal(aggregate.tasks, 3)
  assert.equal(aggregate.passed, 1)
  assert.equal(aggregate.taskSuccessRatePercent, 33.33)
  assert.equal(aggregate.constraintViolations, 1)
  assert.equal(aggregate.invalidOrUnauthorizedOrdering.attempts, 3)
  assert.equal(aggregate.invalidOrUnauthorizedOrdering.rejected, 1)
  assert.equal(aggregate.invalidOrUnauthorizedOrdering.unexpectedlyAccepted, 1)
  assert.equal(aggregate.invalidOrUnauthorizedOrdering.schemaRejected, 1)
  assert.equal(aggregate.averageToolCallsPerTask, 3)
  assert.equal(aggregate.averageLatencyMs, 173.33)
  assert.equal(aggregate.monetaryCost.measuredModelCost, null)
  assert.equal(aggregate.monetaryCost.estimatedToolCost, null)
})
