import type {
  CartView,
  MenuItem,
  Order,
  OrderPreview,
  Profile,
  Restaurant,
  RestaurantResult,
  ToolRun,
} from '@/lib/commerce/types'

export class ApiError extends Error {
  code: string
  status: number
  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...init?.headers },
      credentials: 'include',
    })
  } catch {
    throw new ApiError('NETWORK', 'Network error. Check your connection and try again.', 0)
  }
  const body = await res.json().catch(() => null)
  if (!res.ok) {
    throw new ApiError(
      body?.error?.code ?? 'INTERNAL',
      body?.error?.message ?? `Request failed (${res.status})`,
      res.status,
    )
  }
  return body as T
}

export const fetcher = <T,>(url: string) => request<T>(url)

export type ProfileResponse = {
  user: { id: string; name: string; email: string } | null
  profile: Profile | null
}
export type SearchResponse = { city: string; results: RestaurantResult[] }
export type MenuResponse = { restaurant: Restaurant; categories: string[]; items: MenuItem[] }
export type PlaceOrderResponse = { order: Order; duplicate: boolean }

export const keys = {
  profile: '/api/profile',
  cart: '/api/cart',
  toolRuns: '/api/tool-runs',
  orders: '/api/orders',
  order: (id: string) => `/api/orders/${id}`,
  menu: (id: string, qs = '') => `/api/restaurants/${id}/menu${qs ? `?${qs}` : ''}`,
  restaurants: (qs: string) => `/api/restaurants${qs ? `?${qs}` : ''}`,
}

export const api = {
  saveProfile: (input: Omit<Profile, 'userId' | 'email' | 'name'> & { name?: string }) =>
    request<{ profile: Profile }>(keys.profile, { method: 'PUT', body: JSON.stringify(input) }),
  updateCart: (input: { menuItemId: string; quantity: number; mode: 'add' | 'set'; replaceCart?: boolean }) =>
    request<CartView>(keys.cart, { method: 'POST', body: JSON.stringify(input) }),
  clearCart: () => request<CartView>(keys.cart, { method: 'DELETE' }),
  previewOrder: () => request<OrderPreview>('/api/orders/preview', { method: 'POST' }),
  placeOrder: (input: { confirmationId: string; pricingPolicyAcknowledged: boolean; highValueAcknowledged?: boolean }) =>
    request<PlaceOrderResponse>(keys.orders, { method: 'POST', body: JSON.stringify(input) }),
  confirmGenieOrder: (input: { confirmationId: string; pricingPolicyAcknowledged: boolean; highValueAcknowledged?: boolean }) =>
    request<PlaceOrderResponse>('/api/genie/order-confirmation', { method: 'POST', body: JSON.stringify(input) }),
  cancelOrder: (id: string) => request<{ order: Order }>(`/api/orders/${id}/cancel`, { method: 'POST' }),
}
