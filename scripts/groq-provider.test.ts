import assert from 'node:assert/strict'
import test from 'node:test'
import { getAIModel, getAIModelId, getAIProviderOptions, isGroqConfigured } from '../lib/ai/config.ts'
import { groqProviderDiagnostic, logGroqProviderError, safeGroqErrorMessage } from '../lib/ai/errors.ts'

test('fails clearly when GROQ_API_KEY is missing and defaults to the requested model', () => {
  const originalKey = process.env.GROQ_API_KEY
  const originalModel = process.env.AI_MODEL
  try {
    delete process.env.GROQ_API_KEY
    delete process.env.AI_MODEL
    assert.equal(isGroqConfigured(), false)
    assert.equal(getAIModelId(), 'openai/gpt-oss-20b')
    assert.throws(() => getAIModel(), /GROQ_API_KEY is not configured/)

    process.env.AI_MODEL = 'openai/gpt-oss-20b'
    assert.equal(getAIModelId(), 'openai/gpt-oss-20b')
  } finally {
    if (originalKey === undefined) delete process.env.GROQ_API_KEY
    else process.env.GROQ_API_KEY = originalKey
    if (originalModel === undefined) delete process.env.AI_MODEL
    else process.env.AI_MODEL = originalModel
  }
})

test('uses bounded reasoning and serial tool calls for GPT-OSS', () => {
  const originalModel = process.env.AI_MODEL
  try {
    process.env.AI_MODEL = 'openai/gpt-oss-20b'
    assert.deepEqual(getAIProviderOptions(), {
      groq: { reasoningEffort: 'low', reasoningFormat: 'parsed', parallelToolCalls: false },
    })
    process.env.AI_MODEL = 'llama-3.3-70b-versatile'
    assert.equal(getAIProviderOptions(), undefined)
  } finally {
    if (originalModel === undefined) delete process.env.AI_MODEL
    else process.env.AI_MODEL = originalModel
  }
})

test('sanitizes invalid-key, rate-limit, and timeout errors without echoing credentials', () => {
  const fakeCredential = 'not-a-real-groq-key'
  const invalidKeyMessage = safeGroqErrorMessage(
    new Error(`401 Unauthorized: ${fakeCredential}`),
  )
  assert.match(invalidKeyMessage, /GROQ_API_KEY/)
  assert.equal(invalidKeyMessage.includes(fakeCredential), false)
  assert.match(safeGroqErrorMessage(new Error('429 rate limit')), /too many requests/i)
  const rejectedRequest = safeGroqErrorMessage(new Error('400 invalid_request_error'))
  assert.match(rejectedRequest, /Groq rejected/i)
  assert.match(rejectedRequest, /check your cart/i)
  const timeoutMessage = safeGroqErrorMessage(new Error('Request timed out'))
  assert.match(timeoutMessage, /timed out/i)
  assert.match(timeoutMessage, /check your cart before retrying/i)
  assert.doesNotMatch(timeoutMessage, /cart was not changed/i)
})

test('extracts retry-wrapped Groq rate limits without retaining account identifiers', () => {
  const providerError = Object.assign(
    new Error('Rate limit reached for model `openai/gpt-oss-20b` in organization `org_private-id` on requests per day (RPD): Limit 100, Used 100, Requested 1. Please try again in 14m24s.'),
    {
      statusCode: 429,
      responseBody: JSON.stringify({
        error: {
          message: 'Rate limit reached for model `openai/gpt-oss-20b` in organization `org_private-id` on requests per day (RPD): Limit 100, Used 100, Requested 1. Please try again in 14m24s.',
          type: 'requests',
          code: 'rate_limit_exceeded',
        },
      }),
    },
  )
  const retryError = Object.assign(new Error('Failed after 3 attempts.'), {
    name: 'AI_RetryError',
    lastError: providerError,
  })

  const diagnostic = groqProviderDiagnostic(retryError)
  assert.equal(diagnostic.statusCode, 429)
  assert.equal(diagnostic.category, 'rate-limit')
  assert.equal(diagnostic.code, 'rate_limit_exceeded')
  assert.equal(diagnostic.type, 'requests')
  assert.equal(diagnostic.detail, 'Requests-per-day quota exhausted (100/100; retry after 14m24s).')
  assert.doesNotMatch(JSON.stringify(diagnostic), /org_private-id/)
  assert.match(safeGroqErrorMessage(retryError), /too many requests/i)
  assert.doesNotMatch(safeGroqErrorMessage(retryError), /org_private-id/)
})

test('reports a provider rejection code without retaining its raw message', () => {
  const rejected = Object.assign(new Error('Invalid request.'), {
    statusCode: 400,
    responseBody: JSON.stringify({
      error: {
        message: 'Invalid field after private user content.',
        type: 'invalid_request_error',
        code: 'invalid_tool_call',
      },
    }),
  })

  assert.deepEqual(groqProviderDiagnostic(rejected), {
    name: 'Error',
    statusCode: 400,
    category: 'invalid-request',
    code: 'invalid_tool_call',
    type: 'invalid_request_error',
    detail: 'Provider rejected the request (invalid_tool_call).',
  })
  assert.doesNotMatch(JSON.stringify(groqProviderDiagnostic(rejected)), /private user content/)
})

test('logs only sanitized provider diagnostics and omits credentials and personal data', () => {
  const apiKey = 'gsk_fake-secret-value-0123456789abcdef'
  const authHeader = `Bearer ${apiKey}`
  const privateUserData = 'customer@example.invalid'
  const providerMessage = `Invalid request for ${privateUserData}; authorization ${authHeader}`
  const responseBody = JSON.stringify({
    error: {
      message: providerMessage,
      type: 'invalid_request_error',
      code: 'invalid_tool_call',
    },
  })
  const rejected = Object.assign(new Error(providerMessage), {
    statusCode: 400,
    responseBody,
    requestHeaders: { authorization: authHeader },
  })
  const logged: unknown[][] = []
  const logger = { error: (...values: unknown[]) => logged.push(values) }

  const diagnostic = logGroqProviderError(rejected, logger)
  const output = JSON.stringify(logged)

  assert.equal(diagnostic.statusCode, 400)
  assert.equal(diagnostic.category, 'invalid-request')
  assert.equal(diagnostic.code, 'invalid_tool_call')
  assert.equal(diagnostic.type, 'invalid_request_error')
  assert.equal(logged.length, 1)
  assert.equal(logged[0][0], '[groq] provider error')
  assert.doesNotMatch(output, new RegExp(apiKey))
  assert.doesNotMatch(output, new RegExp(privateUserData))
  assert.doesNotMatch(output, /Invalid request for/)
  assert.doesNotMatch(output, /responseBody|requestHeaders|authorization/i)
})

test('logs only numeric quota detail and drops unsafe retry text', () => {
  const quota = Object.assign(new Error('Requests per day (RPD): Limit 100, Used 100, Requested 1. Please try again in 14m24s.'), {
    statusCode: 429,
    responseBody: JSON.stringify({
      error: {
        message: 'Requests per day (RPD): Limit 100, Used 100, Requested 1. Please try again in 14m24s.',
        type: 'requests',
        code: 'rate_limit_exceeded',
      },
    }),
  })
  const logged: unknown[][] = []
  logGroqProviderError(quota, { error: (...values: unknown[]) => logged.push(values) })
  const output = JSON.stringify(logged)

  assert.match(output, /429/)
  assert.match(output, /rate-limit/)
  assert.match(output, /rate_limit_exceeded/)
  assert.match(output, /Requests-per-day quota exhausted \(100\/100; retry after 14m24s\)/)

  const unsafeQuota = Object.assign(new Error('Requests per day (RPD): Limit 100, Used 100, Requested 1. Please try again in customer@example.invalid.'), {
    statusCode: 429,
    responseBody: JSON.stringify({
      error: {
        message: 'Requests per day (RPD): Limit 100, Used 100, Requested 1. Please try again in customer@example.invalid.',
        type: 'requests',
        code: 'rate_limit_exceeded',
      },
    }),
  })
  const unsafeLogged: unknown[][] = []
  logGroqProviderError(unsafeQuota, { error: (...values: unknown[]) => unsafeLogged.push(values) })
  assert.doesNotMatch(JSON.stringify(unsafeLogged), /customer@example\.invalid/)
  assert.match(JSON.stringify(unsafeLogged), /Provider rate limit exceeded\./)
})
