import { randomBytes, randomUUID } from 'node:crypto'
import { db } from '@/lib/db'
import { profiles, session, user } from '@/lib/db/schema'
import { profileSchema } from '@/lib/commerce/schemas'
import { CommerceError } from '@/lib/commerce/errors'
import { handle } from '@/lib/api-server'
import { isEvalTokenAuthorized } from '@/lib/evaluation/eval-token-auth'

const EVAL_SESSION_TTL_MS = 24 * 60 * 60 * 1000

export const POST = handle(async (request: Request) => {
  const evaluationSecret = process.env.EVAL_TOKEN_SECRET
  if (!evaluationSecret) {
    throw new CommerceError('NOT_FOUND', 'Evaluation token issuance is not enabled.')
  }
  if (!isEvalTokenAuthorized(request.headers.get('authorization'), evaluationSecret)) {
    throw new CommerceError('UNAUTHORIZED', 'A valid evaluation bearer token is required.')
  }

  const input = profileSchema.parse(await request.json())
  const userId = `eval_${randomUUID()}`
  const token = randomBytes(32).toString('base64url')
  const now = new Date()
  const expiresAt = new Date(now.getTime() + EVAL_SESSION_TTL_MS)

  await db.transaction(async (tx) => {
    await tx.insert(user).values({
      id: userId,
      name: input.name ?? 'Twiggy Evaluation User',
      email: `${userId}@evaluation.invalid`,
      createdAt: now,
      updatedAt: now,
    })
    await tx.insert(profiles).values({
      userId,
      phone: input.phone ?? null,
      address: input.address,
      city: input.city,
      diet: input.diet,
      allergens: input.allergens,
      budget: input.budget,
      updatedAt: now,
    })
    await tx.insert(session).values({
      id: randomUUID(),
      token,
      userId,
      expiresAt,
      createdAt: now,
      updatedAt: now,
    })
  })

  return { token, expiresAt: expiresAt.toISOString() }
})
