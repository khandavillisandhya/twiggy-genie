import { createHmac, timingSafeEqual } from 'node:crypto'

export type ActiveRestaurantContext = { id: string; name: string; city: string }
export type PendingDishChoice = {
  action: 'add' | 'remove' | 'set'
  quantity: number
  dishIds: string[]
}

export type GenieConversationContext = {
  activeRestaurant: ActiveRestaurantContext | null
  selectedDishId: string | null
  pendingAction: 'add' | null
  pendingDishChoice: PendingDishChoice | null
}

type SignedContext = GenieConversationContext & {
  userId: string
  conversationId: string
  expiresAt: number
}

const CONTEXT_TTL_MS = 30 * 60 * 1000
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/

export const EMPTY_GENIE_CONVERSATION_CONTEXT: GenieConversationContext = {
  activeRestaurant: null,
  selectedDishId: null,
  pendingAction: null,
  pendingDishChoice: null,
}

export function signGenieConversationContext(
  userId: string,
  context: GenieConversationContext,
  secret = process.env.BETTER_AUTH_SECRET,
  conversationId = 'default',
) {
  if (!secret) return null
  const payload: SignedContext = {
    ...context,
    userId,
    conversationId,
    expiresAt: Date.now() + CONTEXT_TTL_MS,
  }
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${encoded}.${signature(encoded, secret)}`
}

export function verifyGenieConversationContext(
  token: unknown,
  userId: string,
  secret = process.env.BETTER_AUTH_SECRET,
  conversationId = 'default',
): GenieConversationContext {
  if (typeof token !== 'string' || token.length > 4096 || !secret) {
    return { ...EMPTY_GENIE_CONVERSATION_CONTEXT }
  }
  const [encoded, suppliedSignature, extra] = token.split('.')
  if (!encoded || !suppliedSignature || extra !== undefined) {
    return { ...EMPTY_GENIE_CONVERSATION_CONTEXT }
  }
  const expected = Buffer.from(signature(encoded, secret))
  const supplied = Buffer.from(suppliedSignature)
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    return { ...EMPTY_GENIE_CONVERSATION_CONTEXT }
  }

  try {
    const value: unknown = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'))
    if (!isSignedContext(value, userId, conversationId) || value.expiresAt <= Date.now()) {
      return { ...EMPTY_GENIE_CONVERSATION_CONTEXT }
    }
    return {
      activeRestaurant: value.activeRestaurant,
      selectedDishId: value.selectedDishId,
      pendingAction: value.pendingAction,
      pendingDishChoice: value.pendingDishChoice,
    }
  } catch {
    return { ...EMPTY_GENIE_CONVERSATION_CONTEXT }
  }
}

export function classifyContextualReply(
  text: string,
  context: GenieConversationContext,
): 'accept-add' | 'decline-add' | 'unresolved-reply' | 'other' {
  if (isBareAffirmative(text)) {
    return context.pendingAction === 'add' && context.selectedDishId && context.activeRestaurant
      ? 'accept-add'
      : 'unresolved-reply'
  }
  if (isBareNegative(text)) {
    return context.pendingAction === 'add' && context.selectedDishId && context.activeRestaurant
      ? 'decline-add'
      : 'unresolved-reply'
  }
  return 'other'
}

export function mentionsMenuCandidate(
  text: string,
  candidates: readonly { id: string; name: string; restaurantId: string }[],
) {
  const normalized = text.toLocaleLowerCase()
  return candidates
    .filter((candidate) => candidate.name.trim().length > 0 && normalized.includes(candidate.name.toLocaleLowerCase()))
    .sort((left, right) => right.name.length - left.name.length)[0] ?? null
}

export function isBareAffirmative(text: string) {
  const normalized = text.trim().toLowerCase().replace(/[.!?]+$/g, '').trim()
  return /^(?:yes|yeah|yep|sure|please|go ahead|do it|that sounds good|sounds good)(?:(?:,\s*|\s+)please)?$/.test(normalized)
}

export function isBareNegative(text: string) {
  const normalized = text.trim().toLowerCase().replace(/[.!?]+$/g, '').trim()
  return /^(?:no|no,\s*thanks|no thanks|no thank you|not now|don't|do not)$/.test(normalized)
}

export function matchesPendingDishAdd(
  text: string,
  context: GenieConversationContext | undefined,
  dishId: string,
  restaurantId: string,
) {
  return isBareAffirmative(text) &&
    context?.pendingAction === 'add' &&
    context.selectedDishId === dishId &&
    context.activeRestaurant?.id === restaurantId
}

function signature(payload: string, secret: string) {
  return createHmac('sha256', secret).update(payload).digest('base64url')
}

function isSignedContext(value: unknown, userId: string, conversationId: string): value is SignedContext {
  if (!value || typeof value !== 'object') return false
  const context = value as Partial<SignedContext>
  const restaurant = context.activeRestaurant
  const restaurantIsValid = restaurant === null || (!!restaurant &&
    SAFE_ID.test(restaurant.id) && typeof restaurant.name === 'string' && restaurant.name.length <= 160 &&
    typeof restaurant.city === 'string' && restaurant.city.length <= 80)
  const choice = context.pendingDishChoice
  const choiceIsValid = choice === null || (!!choice &&
    (choice.action === 'add' || choice.action === 'remove' || choice.action === 'set') &&
    Number.isInteger(choice.quantity) && choice.quantity >= 0 && choice.quantity <= 20 &&
    Array.isArray(choice.dishIds) && choice.dishIds.length > 1 && choice.dishIds.length <= 50 &&
    choice.dishIds.every((id) => typeof id === 'string' && SAFE_ID.test(id)))
  return context.userId === userId &&
    context.conversationId === conversationId &&
    typeof context.expiresAt === 'number' &&
    restaurantIsValid &&
    (context.selectedDishId === null || typeof context.selectedDishId === 'string' && SAFE_ID.test(context.selectedDishId)) &&
    (context.pendingAction === null || context.pendingAction === 'add') &&
    choiceIsValid
}
