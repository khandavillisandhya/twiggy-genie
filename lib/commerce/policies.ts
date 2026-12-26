import { CommerceError } from './errors.ts'
import { DEMO_PRICING_DISCLOSURE, HIGH_VALUE_THRESHOLD, type OrderStatus } from './types.ts'

export function assertRestaurantCity(restaurantCity: string, userCity: string) {
  if (restaurantCity !== userCity) {
    throw new CommerceError('CITY_RESTRICTION', 'This restaurant does not deliver to your profile city.')
  }
}

export function assertRestaurantOpen(name: string, isOpen: boolean) {
  if (!isOpen) throw new CommerceError('RESTAURANT_CLOSED', `${name} is closed right now.`)
}

export function assertDishAvailable(name: string, available: boolean) {
  if (!available) throw new CommerceError('ITEM_UNAVAILABLE', `${name} is currently unavailable.`)
}

export function assertCartOwner(requestingUserId: string, cartUserId: string) {
  if (requestingUserId !== cartUserId) {
    throw new CommerceError('NOT_FOUND', 'Cart not found.')
  }
}

export function assertCartRestaurantConsistency(
  cartRestaurantId: string | null | undefined,
  itemRestaurantIds: string[],
) {
  const restaurantIds = new Set(itemRestaurantIds)
  if (
    restaurantIds.size > 1 ||
    (cartRestaurantId && [...restaurantIds].some((restaurantId) => restaurantId !== cartRestaurantId))
  ) {
    throw new CommerceError('CART_INCONSISTENT', 'Your cart contains dishes from more than one restaurant. Clear it before continuing.')
  }
}

export function assertPreviewNotExpired(expiresAt: number, now: number) {
  if (expiresAt <= now) {
    throw new CommerceError('PREVIEW_EXPIRED', 'This order preview expired. Please review your order again.')
  }
}

export function calculateCartPricing(subtotal: number, budget: number) {
  const total = subtotal
  return {
    deliveryFee: null,
    taxes: null,
    total,
    pricingDisclosure: DEMO_PRICING_DISCLOSURE as typeof DEMO_PRICING_DISCLOSURE,
    budgetStatus: subtotal > budget ? 'over' as const : 'within' as const,
    highValue: subtotal > HIGH_VALUE_THRESHOLD,
  }
}

export function assertPricingPolicyAcknowledged(acknowledged: boolean | undefined) {
  if (!acknowledged) {
    throw new CommerceError('PRICING_ACK_REQUIRED', 'Please acknowledge that demo totals exclude delivery fees and taxes before placing the order.')
  }
}

export function assertHighValueAcknowledged(required: boolean, acknowledged: boolean | undefined, threshold: number) {
  if (required && !acknowledged) {
    throw new CommerceError(
      'HIGH_VALUE_ACK_REQUIRED',
      `This order is above ₹${threshold}. Please confirm the amount explicitly.`,
    )
  }
}

export function lifecycleOffsets(etaMinutes: number | null) {
  if (etaMinutes === null) {
    // These are simulator stage offsets only; they are never returned as an ETA.
    return {
      PLACED: 0,
      ACCEPTED: 1,
      PREPARING: 3,
      OUT_FOR_DELIVERY: 5,
      DELIVERED: 10,
    } as const
  }
  const accepted = Math.min(1, etaMinutes * 0.25)
  const preparing = Math.min(3, etaMinutes * 0.5)
  const outForDelivery = Math.max(preparing, etaMinutes * 0.75)
  return {
    PLACED: 0,
    ACCEPTED: accepted,
    PREPARING: preparing,
    OUT_FOR_DELIVERY: outForDelivery,
    DELIVERED: Math.max(outForDelivery, etaMinutes),
  } as const satisfies Record<Exclude<OrderStatus, 'CANCELLED'>, number>
}

export function lifecycleReachedIndex(
  elapsedMinutes: number,
  offsets: {
    PLACED: number
    ACCEPTED: number
    PREPARING: number
    OUT_FOR_DELIVERY: number
    DELIVERED: number
  },
) {
  const steps = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const
  let reachedIndex = 0
  steps.forEach((step, index) => {
    if (elapsedMinutes >= offsets[step]) reachedIndex = index
  })
  return reachedIndex
}
