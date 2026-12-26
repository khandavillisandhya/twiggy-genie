import 'server-only'
import { groq } from '@ai-sdk/groq'

const DEFAULT_MODEL = 'openai/gpt-oss-20b'

export function isGroqConfigured() {
  return Boolean(process.env.GROQ_API_KEY?.trim())
}

export function getAIModelId() {
  return process.env.AI_MODEL?.trim() || DEFAULT_MODEL
}

export function getAIModel() {
  if (!isGroqConfigured()) {
    throw new Error('GROQ_API_KEY is not configured.')
  }
  return groq(getAIModelId())
}

export function getAIProviderOptions() {
  if (!getAIModelId().startsWith('openai/gpt-oss-')) return undefined
  return {
    groq: {
      reasoningEffort: 'low' as const,
      reasoningFormat: 'parsed' as const,
      parallelToolCalls: false,
    },
  }
}
