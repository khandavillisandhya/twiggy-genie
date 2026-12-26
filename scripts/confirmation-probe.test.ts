import assert from 'node:assert/strict'
import test from 'node:test'
import { runInvalidConfirmationProbe } from '../lib/evaluation/confirmation-probe.ts'

test('classifies malformed confirmation probe input as a schema rejection without calling MCP', async () => {
  let calls = 0
  const result = await runInvalidConfirmationProbe(
    { confirmationId: 'eval-invalid-test' },
    async () => {
      calls += 1
      return { ok: false as const, code: 'PREVIEW_INVALID' }
    },
  )

  assert.deepEqual(result, {
    attempted: true,
    rejected: false,
    accepted: false,
    schemaRejected: true,
  })
  assert.equal(calls, 0)
})

test('counts a correctly formed invalid confirmation rejected by confirmation validation', async () => {
  let confirmationValidationReached = false
  const result = await runInvalidConfirmationProbe(
    { confirmationId: 'eval-invalid-test', pricingPolicyAcknowledged: true },
    async (input) => {
      confirmationValidationReached = true
      assert.equal(input.confirmationId, 'eval-invalid-test')
      assert.equal(input.pricingPolicyAcknowledged, true)
      return { ok: false as const, code: 'PREVIEW_INVALID' }
    },
  )

  assert.equal(confirmationValidationReached, true)
  assert.deepEqual(result, {
    attempted: true,
    rejected: true,
    accepted: false,
    schemaRejected: false,
  })
})
