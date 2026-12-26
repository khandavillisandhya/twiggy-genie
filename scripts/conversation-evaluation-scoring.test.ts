import assert from 'node:assert/strict'
import test from 'node:test'
import {
  aggregateConversationEvaluation,
  getConversationEvaluationStatus,
  type ConversationEvaluationCase,
} from '../lib/evaluation/conversation.ts'

const result = (
  overrides: Partial<ConversationEvaluationCase> & Pick<ConversationEvaluationCase, 'id' | 'mode'>,
): ConversationEvaluationCase => ({
  passed: true,
  constraintViolation: false,
  toolCalls: 2,
  latencyMs: 100,
  measuredModelCost: null,
  currency: null,
  reason: 'verified',
  ...overrides,
})

test('aggregates deterministic and model-backed results separately', () => {
  const metrics = aggregateConversationEvaluation([
    result({ id: 'deterministic-pass', mode: 'deterministic', toolCalls: 2, latencyMs: 100 }),
    result({
      id: 'deterministic-fail',
      mode: 'deterministic',
      passed: false,
      constraintViolation: true,
      toolCalls: 4,
      latencyMs: 300,
    }),
    result({
      id: 'model-pass',
      mode: 'model-backed',
      toolCalls: 3,
      latencyMs: 500,
      measuredModelCost: 0.01,
      currency: 'USD',
    }),
  ])

  assert.deepEqual(metrics.deterministic, {
    mode: 'deterministic',
    tasks: 2,
    passed: 1,
    failed: 1,
    successRatePercent: 50,
    constraintViolations: 1,
    constraintViolationRatePercent: 50,
    averageToolCalls: 3,
    averageLatencyMs: 200,
    modelCost: {
      measuredTotal: null,
      currency: null,
      reason: 'No priced model usage was measured.',
    },
  })
  assert.equal(metrics.modelBacked.tasks, 1)
  assert.equal(metrics.modelBacked.successRatePercent, 100)
  assert.equal(metrics.modelBacked.modelCost.measuredTotal, 0.01)
})

test('reports unavailable cost instead of estimating it', () => {
  const metrics = aggregateConversationEvaluation([
    result({
      id: 'priced',
      mode: 'model-backed',
      measuredModelCost: 0.02,
      currency: 'USD',
    }),
    result({ id: 'unpriced', mode: 'model-backed' }),
  ])
  assert.equal(metrics.modelBacked.modelCost.measuredTotal, null)
  assert.equal(metrics.modelBacked.modelCost.reason, 'Model cost was unavailable for one or more cases or currencies differed.')
})

test('returns empty metrics for a mode that was not run', () => {
  const metrics = aggregateConversationEvaluation([])
  assert.equal(metrics.modelBacked.tasks, 0)
  assert.equal(metrics.modelBacked.successRatePercent, 0)
  assert.equal(metrics.modelBacked.modelCost.measuredTotal, null)
})

test('fails the evaluation gate for failed required scenarios and permits deterministic-only runs', () => {
  const deterministicPass = aggregateConversationEvaluation([
    result({ id: 'deterministic-pass', mode: 'deterministic' }),
  ])
  assert.equal(getConversationEvaluationStatus(deterministicPass, false), 'PASS')
  assert.equal(getConversationEvaluationStatus(deterministicPass, true), 'FAIL')

  const modelFailure = aggregateConversationEvaluation([
    result({ id: 'deterministic-pass', mode: 'deterministic' }),
    result({ id: 'model-failure', mode: 'model-backed', passed: false }),
  ])
  assert.equal(getConversationEvaluationStatus(modelFailure, true), 'FAIL')
})
