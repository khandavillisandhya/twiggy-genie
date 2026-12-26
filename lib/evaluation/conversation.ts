import type { GroqProviderDiagnostic } from '@/lib/ai/errors'

export type ConversationEvaluationMode = 'deterministic' | 'model-backed'

export type ConversationEvaluationCase = {
  id: string
  mode: ConversationEvaluationMode
  passed: boolean
  constraintViolation: boolean
  toolCalls: number
  latencyMs: number
  measuredModelCost: number | null
  currency: string | null
  reason: string
  diagnostics?: {
    modelSteps: Array<{
      responseTimeMs: number | null
      stepTimeMs: number | null
      timeToFirstOutputMs: number | null
      reasoningCharacters: number
      tools: Array<{
        name: string
        outcome: 'pending' | 'success' | 'error'
        durationMs: number | null
      }>
    }>
    events: Array<{ event: string; elapsedMs: number; toolName?: string }>
    providerError?: GroqProviderDiagnostic
    verificationError?: 'assertion-failed' | 'unexpected'
  }
}

type ModeMetrics = {
  mode: ConversationEvaluationMode
  tasks: number
  passed: number
  failed: number
  successRatePercent: number
  constraintViolations: number
  constraintViolationRatePercent: number
  averageToolCalls: number
  averageLatencyMs: number
  modelCost: {
    measuredTotal: number | null
    currency: string | null
    reason: string | null
  }
}

function percent(count: number, total: number) {
  return total === 0 ? 0 : Number(((count / total) * 100).toFixed(2))
}

function aggregateMode(
  mode: ConversationEvaluationMode,
  cases: ConversationEvaluationCase[],
): ModeMetrics {
  const tasks = cases.length
  const passed = cases.filter((result) => result.passed).length
  const constraintViolations = cases.filter((result) => result.constraintViolation).length
  const measuredCosts = cases.filter(
    (result): result is ConversationEvaluationCase & { measuredModelCost: number; currency: string } =>
      result.measuredModelCost !== null && result.currency !== null,
  )
  const currencies = new Set(measuredCosts.map((result) => result.currency))
  const hasUnmeasuredModelCall = cases.some((result) => result.measuredModelCost === null)
  const modelCost =
    measuredCosts.length === 0
      ? { measuredTotal: null, currency: null, reason: 'No priced model usage was measured.' }
      : currencies.size !== 1 || hasUnmeasuredModelCall
        ? { measuredTotal: null, currency: null, reason: 'Model cost was unavailable for one or more cases or currencies differed.' }
        : {
            measuredTotal: Number(measuredCosts.reduce((sum, result) => sum + result.measuredModelCost, 0).toFixed(6)),
            currency: measuredCosts[0].currency,
            reason: null,
          }

  return {
    mode,
    tasks,
    passed,
    failed: tasks - passed,
    successRatePercent: percent(passed, tasks),
    constraintViolations,
    constraintViolationRatePercent: percent(constraintViolations, tasks),
    averageToolCalls: tasks === 0 ? 0 : Number((cases.reduce((sum, result) => sum + result.toolCalls, 0) / tasks).toFixed(2)),
    averageLatencyMs: tasks === 0 ? 0 : Number((cases.reduce((sum, result) => sum + result.latencyMs, 0) / tasks).toFixed(2)),
    modelCost,
  }
}

export function aggregateConversationEvaluation(cases: ConversationEvaluationCase[]) {
  return {
    deterministic: aggregateMode('deterministic', cases.filter((result) => result.mode === 'deterministic')),
    modelBacked: aggregateMode('model-backed', cases.filter((result) => result.mode === 'model-backed')),
  }
}

export function getConversationEvaluationStatus(
  metrics: ReturnType<typeof aggregateConversationEvaluation>,
  modelBackedRequired: boolean,
): 'PASS' | 'FAIL' {
  if (metrics.deterministic.failed > 0) return 'FAIL'
  if (modelBackedRequired && (metrics.modelBacked.tasks === 0 || metrics.modelBacked.failed > 0)) return 'FAIL'
  return 'PASS'
}
