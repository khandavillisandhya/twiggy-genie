import { timingSafeEqual } from 'node:crypto'

export function isEvalTokenAuthorized(authorization: string | null, secret: string | undefined) {
  if (!secret || secret.length < 32 || !authorization) return false
  const match = /^Bearer ([A-Za-z0-9._~+/-]{32,256})$/.exec(authorization)
  if (!match) return false

  const supplied = Buffer.from(match[1])
  const expected = Buffer.from(secret)
  return supplied.length === expected.length && timingSafeEqual(supplied, expected)
}
