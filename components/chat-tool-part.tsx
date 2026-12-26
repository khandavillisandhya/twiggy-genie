'use client'

import { getToolName, type DynamicToolUIPart, type ToolUIPart } from 'ai'
import type { CartView, OrderPreview, ToolRunStatus } from '@/lib/commerce/types'
import { inr } from '@/lib/format'
import { ChatOrderPreview } from './chat-order-preview'
import { StatusPill } from './tool-history'

export type AnyToolPart = ToolUIPart | DynamicToolUIPart

const TOOL_VERB: Record<string, string> = {
  search_restaurants: 'Searching restaurants',
  get_menu: 'Reading the menu',
  add_to_cart: 'Updating your cart',
  view_cart: 'Checking your cart',
  preview_order: 'Preparing order preview',
  place_order: 'Placing order',
  track_order: 'Tracking order',
  cancel_order: 'Cancelling order',
}

type MenuOutput = {
  restaurant: { name: string; isOpen: boolean; deliveryMins: number | null }
  items: Array<{
    id: string
    name: string
    price: number
    diet: 'veg' | 'egg' | 'non_veg'
    spiceLevel: number
    available: boolean
    allergens: string[] | null
    safety: { allowed: boolean; allergenInfo: 'verified' | 'unverified' }
  }>
}

type SearchOutput = {
  city: string
  results: Array<{
    id: string
    name: string
    cuisines: string[]
    rating: number
    deliveryMins: number | null
    isOpen: boolean
    priceBand: number | null
    matchingDishes: Array<{ id: string; name: string; price: number }>
  }>
}

type TrackOutput = {
  orders: Array<{ id: string; status: string; etaMinutes: number | null }>
}

export function partStatus(part: AnyToolPart, tool: string): ToolRunStatus {
  switch (part.state) {
    case 'input-streaming':
      return 'pending'
    case 'input-available':
    case 'approval-requested':
    case 'approval-responded':
      return 'running'
    case 'output-error':
    case 'output-denied':
      return 'failed'
    default:
      return tool === 'preview_order' ? 'awaiting_confirmation' : 'completed'
  }
}

export function summarizeInput(input: unknown) {
  if (!input || typeof input !== 'object') return '—'
  const entries = Object.entries(input as Record<string, unknown>).filter(
    ([, v]) => v !== undefined && v !== '' && v !== false,
  )
  if (entries.length === 0) return '—'
  return entries.map(([k, v]) => `${k}=${typeof v === 'string' ? JSON.stringify(v) : String(v)}`).join(', ')
}

export function ChatToolPart({
  part,
  onSelectRestaurant,
}: {
  part: AnyToolPart
  onSelectRestaurant: (restaurantId: string, restaurantName: string) => void
}) {
  const tool = getToolName(part)
  const status = partStatus(part, tool)

  if (tool === 'preview_order' && part.state === 'output-available') {
    return <ChatOrderPreview initial={part.output as OrderPreview} />
  }

  if (tool === 'get_menu' && part.state === 'output-available') {
    const menu = part.output as MenuOutput
    const recommended = menu.items.filter((item) => item.available && item.safety.allowed)
    return (
      <section className="flex flex-col gap-2 rounded-lg border border-primary/20 bg-background p-3" aria-label={`Menu from ${menu.restaurant.name}`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="font-medium">{menu.restaurant.name}</h4>
          <span className="text-xs text-muted-foreground">
            {menu.restaurant.isOpen ? 'Open' : 'Closed'}
            {menu.restaurant.deliveryMins === null ? '' : ` · ${menu.restaurant.deliveryMins} min`}
          </span>
        </div>
        {recommended.length === 0 ? (
          <p className="text-xs text-muted-foreground">No available dishes in this menu currently meet your profile and request constraints.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {recommended.slice(0, 6).map((item) => (
              <li key={item.id} className="flex items-start justify-between gap-2 rounded-md bg-secondary/70 p-2 text-sm">
                <span>
                  {item.name}
                  <span className="block text-xs text-muted-foreground">
                    {item.diet === 'non_veg' ? 'Non-veg' : item.diet === 'egg' ? 'Egg' : 'Veg'} · spice {item.spiceLevel}/5
                    {item.safety.allergenInfo === 'unverified'
                      ? ' · Allergen information unverified; check before ordering.'
                      : item.allergens && item.allergens.length > 0
                        ? ` · Contains: ${item.allergens.join(', ')}`
                        : ''}
                  </span>
                </span>
                <span className="shrink-0 font-medium tabular-nums">{inr(item.price)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    )
  }

  if (tool === 'search_restaurants' && part.state === 'output-available') {
    const search = part.output as SearchOutput
    return (
      <section className="flex flex-col gap-2 rounded-lg border border-primary/20 bg-background p-3" aria-label={`Restaurants in ${search.city}`}>
        <h4 className="font-medium">Restaurants in {search.city}</h4>
        {search.results.length === 0 ? (
          <p className="text-xs text-muted-foreground">No restaurants were found for this search in {search.city}.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {search.results.slice(0, 6).map((restaurant) => (
              <li key={restaurant.id} className="rounded-md bg-secondary/70 p-2 text-sm">
                <span className="font-medium">{restaurant.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {restaurant.cuisines.join(', ')} · {restaurant.rating.toFixed(1)}★ · {restaurant.isOpen ? 'Open' : 'Closed'}
                  {restaurant.deliveryMins === null ? '' : ` · ${restaurant.deliveryMins} min`}
                  {restaurant.priceBand === null ? '' : ` · price band ${restaurant.priceBand}`}
                </span>
                {restaurant.matchingDishes.length > 0 && (
                  <span className="mt-1 block text-xs text-muted-foreground">
                    Matches: {restaurant.matchingDishes.map((dish) => `${dish.name} ${inr(dish.price)}`).join(', ')}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onSelectRestaurant(restaurant.id, restaurant.name)}
                  className="mt-2 rounded-md border border-primary/40 px-2 py-1 text-xs font-medium text-primary hover:bg-background"
                >
                  Show menu
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    )
  }

  let detail: string | null = null
  if (part.state === 'output-available' && (tool === 'add_to_cart' || tool === 'view_cart')) {
    const cart = part.output as CartView
    detail = cart.itemCount
      ? `${cart.itemCount} item(s) · demo total ${inr(cart.total)}`
      : 'Cart is empty'
  }
  if (part.state === 'output-available' && tool === 'track_order') {
    const tracked = part.output as TrackOutput
    detail = tracked.orders.length
      ? tracked.orders.map((order) => `${order.id}: ${order.status}${order.etaMinutes === null ? '' : ` · ${order.etaMinutes} min`}`).join('; ')
      : 'No orders yet'
  }

  return (
    <div className="flex flex-col gap-1 rounded-md border border-primary/20 bg-secondary/60 px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-foreground">{TOOL_VERB[tool] ?? tool}</span>
        <code className="font-mono text-[11px] text-muted-foreground">{tool}</code>
        <StatusPill status={status} />
        {detail && <span className="text-muted-foreground">{detail}</span>}
      </div>
      {part.state === 'output-error' && <p className="text-destructive">{part.errorText}</p>}
    </div>
  )
}
