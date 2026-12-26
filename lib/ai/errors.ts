export type GroqProviderDiagnostic = {
  name: string
  statusCode: number | null
  category: string
  code?: string
  type?: string
  detail?: string
}

type LoggedGroqProviderDiagnostic = Omit<GroqProviderDiagnostic, 'name'>

type ErrorRecord = Record<string, unknown>

function isErrorRecord(value: unknown): value is ErrorRecord {
  return !!value && typeof value === 'object'
}

function providerErrorChain(error: unknown) {
  const records: ErrorRecord[] = []
  const seen = new Set<unknown>()
  let current: unknown = error
  for (let depth = 0; depth < 6 && current && !seen.has(current); depth += 1) {
    seen.add(current)
    if (!isErrorRecord(current)) break
    records.push(current)
    current = current.cause ?? current.lastError
  }
  return records
}

function providerResponseError(record: ErrorRecord) {
  if (typeof record.responseBody !== 'string') return null
  try {
    const response = JSON.parse(record.responseBody) as unknown
    if (!isErrorRecord(response) || !isErrorRecord(response.error)) return null
    return response.error
  } catch {
    return null
  }
}

function safeProviderIdentifier(value: string | undefined) {
  if (!value || value.length > 64 || !/^[A-Za-z][A-Za-z0-9_.-]*$/.test(value)) return undefined
  if (/(?:secret|token|key|bearer|authorization)/i.test(value) || /[A-Za-z0-9]{24,}/.test(value)) {
    return undefined
  }
  return value
}

function safeQuotaDetail(value: string | undefined) {
  if (value === 'Provider rate limit exceeded.') return value
  const match = value?.match(/^Requests-per-day quota exhausted \((\d+)\/(\d+)(?:; retry after ([0-9.smhd]+))?\)\.$/)
  if (!match) {
    return value?.startsWith('Requests-per-day quota exhausted') ? 'Provider rate limit exceeded.' : undefined
  }
  if (match[3] && !/^(?:\d+(?:\.\d+)?[smhd])+$/.test(match[3])) return undefined
  return `Requests-per-day quota exhausted (${match[1]}/${match[2]}${match[3] ? `; retry after ${match[3]}` : ''}).`
}

export function logGroqProviderError(error: unknown, logger: Pick<Console, 'error'> = console) {
  const diagnostic = groqProviderDiagnostic(error)
  const logged: LoggedGroqProviderDiagnostic = {
    statusCode: diagnostic.statusCode,
    category: diagnostic.category,
    ...(safeProviderIdentifier(diagnostic.code) ? { code: safeProviderIdentifier(diagnostic.code) } : {}),
    ...(safeProviderIdentifier(diagnostic.type) ? { type: safeProviderIdentifier(diagnostic.type) } : {}),
    ...(safeQuotaDetail(diagnostic.detail) ? { detail: safeQuotaDetail(diagnostic.detail) } : {}),
  }
  logger.error('[groq] provider error', logged)
  return logged
}

export function groqProviderDiagnostic(error: unknown): GroqProviderDiagnostic {
  const records = providerErrorChain(error)
  const messages: string[] = []
  let name = 'Error'
  let statusCode: number | null = null
  let code: string | undefined
  let type: string | undefined

  for (const [index, record] of records.entries()) {
    if (index === 0 && typeof record.name === 'string' && /^[A-Za-z][A-Za-z0-9_]*$/.test(record.name)) {
      name = record.name
    }
    const status = [record.statusCode, record.status].find(
      (value): value is number => typeof value === 'number' && value >= 100 && value <= 599,
    )
    if (status !== undefined) statusCode = status
    if (typeof record.code === 'string') code = record.code
    if (typeof record.type === 'string') type = record.type
    if (typeof record.message === 'string') messages.push(record.message)

    const responseError = providerResponseError(record)
    if (responseError) {
      if (typeof responseError.code === 'string') code = responseError.code
      if (typeof responseError.type === 'string') type = responseError.type
      if (typeof responseError.message === 'string') messages.push(responseError.message)
    }
  }

  const message = messages.join(' ')
  const category =
    statusCode === 401 || statusCode === 403 || /unauthori[sz]ed|invalid.{0,20}(?:api )?key/i.test(message)
      ? 'authentication'
      : statusCode === 429 || /rate.?limit|too many requests/i.test(message)
        ? 'rate-limit'
        : statusCode === 408 || statusCode === 504 || /timeout|timed out|aborted/i.test(message)
          ? 'timeout'
          : statusCode === 400 || /invalid_request_error|tool call validation failed/i.test(message)
            ? 'invalid-request'
            : 'provider-error'

  const dailyQuota = message.match(
    /requests per day \(RPD\):\s*Limit\s*(\d+),\s*Used\s*(\d+),\s*Requested\s*(\d+)\.\s*Please try again in\s*([^.]+)\./i,
  )
  const detail = dailyQuota
    ? `Requests-per-day quota exhausted (${dailyQuota[2]}/${dailyQuota[1]}; retry after ${dailyQuota[4]}).`
    : category === 'rate-limit'
      ? 'Provider rate limit exceeded.'
      : category === 'invalid-request'
        ? `Provider rejected the request${code ? ` (${code})` : type ? ` (${type})` : ''}.`
        : undefined

  return {
    name,
    statusCode,
    category,
    ...(code ? { code } : {}),
    ...(type ? { type } : {}),
    ...(detail ? { detail } : {}),
  }
}

export function safeGroqErrorMessage(error: unknown) {
  const details: string[] = []
  const records = providerErrorChain(error)
  for (const record of records) {
    if (record instanceof Error) details.push(record.name, record.message)
    const responseError = providerResponseError(record)
    if (responseError && typeof responseError.message === 'string') details.push(responseError.message)
    for (const field of ['status', 'statusCode', 'code', 'name', 'message']) {
      if (typeof record[field] === 'string' || typeof record[field] === 'number') {
        details.push(String(record[field]))
      }
    }
  }
  const text = details.join(' ')
  if (/401|403|unauthori[sz]ed|invalid.{0,20}(?:api )?key/i.test(text)) {
    return 'Genie could not authenticate with Groq. Check the server-side GROQ_API_KEY configuration.'
  }
  if (/429|rate.?limit|too many requests/i.test(text)) {
    return 'Genie is receiving too many requests from Groq right now. Please wait and try again.'
  }
  if (/\b400\b|invalid_request_error|tool call validation failed/i.test(text)) {
    return 'Groq rejected the generated request. Check your cart before retrying because an operation may have completed before the error.'
  }
  if (/timeout|timed out|aborted|408|504/i.test(text)) {
    return 'Genie timed out. Check your cart before retrying because an operation may have completed before the connection ended.'
  }
  return 'Genie could not respond right now. Please try again.'
}
