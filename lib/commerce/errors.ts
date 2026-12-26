export type CommerceErrorCode =
  | 'UNAUTHORIZED'
  | 'PROFILE_REQUIRED'
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'CITY_RESTRICTION'
  | 'RESTAURANT_CLOSED'
  | 'ITEM_UNAVAILABLE'
  | 'DIET_VIOLATION'
  | 'ALLERGEN_VIOLATION'
  | 'ALLERGEN_UNVERIFIED'
  | 'DIFFERENT_RESTAURANT'
  | 'CART_INCONSISTENT'
  | 'CART_EMPTY'
  | 'PRICING_ACK_REQUIRED'
  | 'PREVIEW_INVALID'
  | 'PREVIEW_EXPIRED'
  | 'PREVIEW_ALREADY_USED'
  | 'CART_CHANGED'
  | 'HIGH_VALUE_ACK_REQUIRED'
  | 'CANCEL_NOT_ALLOWED'

const STATUS: Record<CommerceErrorCode, number> = {
  UNAUTHORIZED: 401,
  PROFILE_REQUIRED: 412,
  VALIDATION: 400,
  NOT_FOUND: 404,
  CITY_RESTRICTION: 403,
  RESTAURANT_CLOSED: 409,
  ITEM_UNAVAILABLE: 409,
  DIET_VIOLATION: 422,
  ALLERGEN_VIOLATION: 422,
  ALLERGEN_UNVERIFIED: 422,
  DIFFERENT_RESTAURANT: 409,
  CART_INCONSISTENT: 409,
  CART_EMPTY: 409,
  PRICING_ACK_REQUIRED: 428,
  PREVIEW_INVALID: 404,
  PREVIEW_EXPIRED: 410,
  PREVIEW_ALREADY_USED: 409,
  CART_CHANGED: 409,
  HIGH_VALUE_ACK_REQUIRED: 428,
  CANCEL_NOT_ALLOWED: 409,
}

export function isCommerceErrorCode(value: string): value is CommerceErrorCode {
  return Object.hasOwn(STATUS, value)
}

export class CommerceError extends Error {
  readonly code: CommerceErrorCode
  readonly status: number
  constructor(code: CommerceErrorCode, message: string) {
    super(message)
    this.code = code
    this.status = STATUS[code]
  }
}
