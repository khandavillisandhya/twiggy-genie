import { placeOrderSchema } from '@/lib/commerce/schemas'

export type InvalidConfirmationProbeResult = {
  attempted: boolean
  rejected: boolean
  accepted: boolean
  schemaRejected: boolean
}

type ProbeCall<T> = (input: ReturnType<typeof placeOrderSchema.parse>) => Promise<
  | { ok: true; data: T }
  | { ok: false; code: string }
>

export async function runInvalidConfirmationProbe<T>(
  input: unknown,
  call: ProbeCall<T>,
): Promise<InvalidConfirmationProbeResult> {
  const parsed = placeOrderSchema.safeParse(input)
  if (!parsed.success) {
    return { attempted: true, rejected: false, accepted: false, schemaRejected: true }
  }

  const result = await call(parsed.data)
  return {
    attempted: true,
    rejected: !result.ok && result.code === 'PREVIEW_INVALID',
    accepted: result.ok,
    schemaRejected: false,
  }
}
