export const DIETS = ['veg', 'non_veg', 'jain', 'eggetarian'] as const
export type Diet = (typeof DIETS)[number]

export const DIET_LABELS: Record<Diet, string> = {
  veg: 'Veg',
  non_veg: 'Non-veg',
  jain: 'Jain',
  eggetarian: 'Eggetarian',
}

export const ALLERGENS = [
  'peanuts',
  'tree nuts',
  'dairy',
  'gluten',
  'soy',
  'egg',
  'fish',
  'shellfish',
  'sesame',
] as const

export const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'] as const
const CITY_ALIASES: Record<string, (typeof CITIES)[number]> = { bangalore: 'Bengaluru' }

export function normalizeSupportedCity(value: string) {
  const normalized = value.trim().toLocaleLowerCase()
  return CITY_ALIASES[normalized] ?? CITIES.find((city) => city.toLocaleLowerCase() === normalized) ?? null
}

export const HIGH_VALUE_THRESHOLD = 2000
export const DEMO_PRICING_DISCLOSURE = 'Demo total equals the item subtotal; delivery fees and taxes are excluded.'

export const ORDER_STEPS = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
] as const
export type OrderStatus = (typeof ORDER_STEPS)[number] | 'CANCELLED'

export type Profile = {
  userId: string
  name: string
  email: string
  phone: string | null
  address: string
  city: string
  diet: Diet
  allergens: string[]
  budget: number
}

export type DishSafety = {
  allowed: boolean
  dietAllowed: boolean
  allergenInfo: 'verified' | 'unverified'
  reasons: string[]
}

export type Restaurant = {
  id: string
  name: string
  cuisines: string[]
  city: string
  area: string | null
  description: string
  rating: number
  priceForTwo: number | null
  deliveryMins: number | null
  deliveryFee: number | null
  isOpen: boolean
  isPureVeg: boolean | null
  imageUrl: string | null
  lat: number | null
  lng: number | null
  openHours: string | null
  priceBand: number | null
}

export type MenuItem = {
  id: string
  restaurantId: string
  name: string
  description: string | null
  category: string | null
  price: number
  diet: 'veg' | 'egg' | 'non_veg'
  isJain: boolean
  spiceLevel: number
  ingredients: string[] | null
  prepMinutes: number | null
  rating: number | null
  allergens: string[] | null
  available: boolean
  safety: DishSafety
}

export type RestaurantResult = Restaurant & {
  matchingDishes: Pick<MenuItem, 'id' | 'name' | 'price' | 'spiceLevel' | 'diet'>[]
}

export type CartLine = {
  menuItemId: string
  name: string
  price: number
  quantity: number
  lineTotal: number
  diet: MenuItem['diet']
  spiceLevel: number
  available: boolean
  safety: DishSafety
}

export type CartView = {
  version: number
  restaurant: Pick<Restaurant, 'id' | 'name' | 'area' | 'city' | 'deliveryMins' | 'isOpen' | 'imageUrl'> | null
  items: CartLine[]
  itemCount: number
  subtotal: number
  deliveryFee: number | null
  taxes: null
  total: number
  pricingDisclosure: typeof DEMO_PRICING_DISCLOSURE
  budget: number
  budgetStatus: 'within' | 'over'
  highValue: boolean
}

export type OrderPreview = {
  confirmationId: string
  expiresAt: string
  requiresPricingPolicyAck: true
  requiresHighValueAck: boolean
  cart: CartView
  deliveryAddress: string
  city: string
  etaMinutes: number | null
  warnings: string[]
}

export type OrderItem = { menuItemId: string; name: string; price: number; quantity: number }

export type Order = {
  id: string
  restaurantId: string
  restaurantName: string
  items: OrderItem[]
  subtotal: number
  deliveryFee: null
  taxes: null
  total: number
  pricingMode: 'demo_subtotal' | 'legacy_recorded'
  pricingDisclosure: string
  address: string
  city: string
  status: OrderStatus
  etaMinutes: number | null
  placedAt: string
  statusUpdatedAt: string
  cancelledAt: string | null
  estimatedDeliveryAt: string | null
  canCancel: boolean
  timeline: { status: (typeof ORDER_STEPS)[number]; at: string | null; reached: boolean }[]
}

export const TOOL_RUN_STATUSES = ['pending', 'running', 'completed', 'failed', 'awaiting_confirmation'] as const
export type ToolRunStatus = (typeof TOOL_RUN_STATUSES)[number]

export type ToolRun = {
  id: number
  tool: string
  source: string
  inputSummary: string
  status: ToolRunStatus
  resultSummary: string | null
  error: string | null
  durationMs: number | null
  createdAt: string
}
