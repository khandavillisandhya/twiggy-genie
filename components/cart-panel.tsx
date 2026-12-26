'use client'

import Image from 'next/image'
import Link from 'next/link'
import { AlertTriangle, Loader2, Minus, Plus, RotateCw, Trash2 } from 'lucide-react'
import { useCart, useCartMutation } from '@/hooks/use-commerce'
import type { CartView } from '@/lib/commerce/types'
import { HIGH_VALUE_THRESHOLD } from '@/lib/commerce/types'
import { inr } from '@/lib/format'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'
import { DietMark } from './dish-marks'
import { ErrorState } from './states'

export function CartTotals({ cart }: { cart: CartView }) {
  return (
    <dl className="flex flex-col gap-1.5 text-sm">
      <div className="flex justify-between">
        <dt>Subtotal</dt>
        <dd className="tabular-nums">{inr(cart.subtotal)}</dd>
      </div>
      <div className="flex justify-between">
        <dt>Delivery fee</dt>
        <dd>Unknown</dd>
      </div>
      <div className="flex justify-between">
        <dt>GST</dt>
        <dd>Not calculated</dd>
      </div>
      <div className="mt-1 flex justify-between border-t border-primary/30 pt-2 text-base font-medium">
        <dt>Demo total</dt>
        <dd className="tabular-nums">{inr(cart.total)}</dd>
      </div>
      <p className="text-xs text-muted-foreground">{cart.pricingDisclosure}</p>
    </dl>
  )
}

export function BudgetStatus({ cart }: { cart: CartView }) {
  const over = cart.budgetStatus === 'over'
  const amount = cart.subtotal
  const pct = Math.min(100, Math.round((amount / cart.budget) * 100))
  return (
    <div className="flex flex-col gap-2 rounded-md bg-secondary p-3 text-xs">
      <div className="flex items-center justify-between">
        <span>
          Default budget <span className="font-medium">{inr(cart.budget)}</span>
        </span>
        <span className={cn('font-medium', over ? 'text-destructive' : 'text-primary')}>
          {over ? `${inr(amount - cart.budget)} over` : `${inr(cart.budget - amount)} left`}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-background" aria-hidden>
        <div className={cn('h-full rounded-full', over ? 'bg-destructive' : 'bg-primary')} style={{ width: `${pct}%` }} />
      </div>
      <p className="text-muted-foreground">Budget checks use item subtotal only; delivery fees and taxes are excluded.</p>
      {cart.highValue && (
        <p className="flex items-start gap-1 text-destructive">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          Above {inr(HIGH_VALUE_THRESHOLD)} — an extra confirmation is required at checkout.
        </p>
      )}
    </div>
  )
}

export function CartPanel({ footer, dense }: { footer?: (cart: CartView) => React.ReactNode; dense?: boolean }) {
  const { data: cart, error, isLoading, isValidating, mutate } = useCart()
  const { update, pendingId } = useCartMutation()

  if (error) return <ErrorState message={error.message} onRetry={() => mutate()} />
  if (isLoading || !cart) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-6 w-1/2 bg-secondary" />
        <Skeleton className="h-16 bg-secondary" />
        <Skeleton className="h-16 bg-secondary" />
      </div>
    )
  }

  return (
    <section aria-label="Cart" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {cart.restaurant && (
            <Image
              src={cart.restaurant.imageUrl || '/placeholder.svg'}
              alt={cart.restaurant.name}
              width={56}
              height={56}
              className="size-14 shrink-0 rounded-md border border-primary/20 object-cover"
            />
          )}
          <div className="min-w-0">
            <h2 className={cn('font-serif text-primary', dense ? 'text-2xl' : 'text-3xl')}>Your cart</h2>
            {cart.restaurant && (
              <Link href={`/restaurants/${cart.restaurant.id}`} className="line-clamp-1 text-sm underline underline-offset-4">
                {cart.restaurant.name}, {cart.restaurant.area}
              </Link>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => mutate()}
          className="flex size-9 items-center justify-center rounded-md border border-primary/30 text-primary hover:bg-secondary"
          aria-label="Refresh cart"
        >
          <RotateCw className={cn('size-4', isValidating && 'animate-spin')} />
        </button>
      </div>

      {cart.items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-md border border-dashed border-primary/40 px-4 py-8 text-center">
          <p className="font-serif text-2xl text-primary">Your cart is empty</p>
          <p className="text-sm text-muted-foreground">Browse restaurants or ask Genie for ideas.</p>
          <div className="flex gap-2">
            <Link href="/restaurants" className="inline-flex h-10 items-center rounded-md bg-accent px-4 text-sm text-accent-foreground">
              Browse
            </Link>
            <Link href="/genie" className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm text-primary-foreground">
              Ask Genie
            </Link>
          </div>
        </div>
      ) : (
        <>
          {cart.restaurant && !cart.restaurant.isOpen && (
            <p className="rounded-md bg-destructive/5 px-3 py-2 text-sm text-destructive">
              {cart.restaurant.name} is closed. You can&apos;t order from it right now.
            </p>
          )}
          <ul className="flex flex-col divide-y divide-primary/15">
            {cart.items.map((line) => {
              const busy = pendingId === line.menuItemId
              return (
                <li key={line.menuItemId} className="flex flex-col gap-2 py-3">
                  <div className="flex items-start gap-2">
                    <DietMark diet={line.diet} className="mt-1" />
                    <div className="flex-1">
                      <p className="text-sm font-medium leading-snug">{line.name}</p>
                      <p className="text-xs text-muted-foreground">{cart.restaurant?.name}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {inr(line.price)} each · {inr(line.lineTotal)}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => update({ menuItemId: line.menuItemId, quantity: 0, mode: 'set' }, `${line.name} removed`)}
                      className="flex size-8 items-center justify-center rounded-md text-destructive hover:bg-destructive/10 disabled:opacity-50"
                      aria-label={`Remove ${line.name}`}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                  {!line.safety.allowed && (
                    <p className="text-xs text-destructive">Blocked: {line.safety.reasons.join('; ')}</p>
                  )}
                  <div className="flex h-9 w-32 items-center justify-between rounded-md border border-primary">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => update({ menuItemId: line.menuItemId, quantity: line.quantity - 1, mode: 'set' })}
                      className="flex h-full w-9 items-center justify-center disabled:opacity-50"
                      aria-label={`Decrease ${line.name}`}
                    >
                      <Minus className="size-3.5" />
                    </button>
                    <span className="text-sm tabular-nums" aria-label={`Quantity ${line.quantity}`}>
                      {busy ? <Loader2 className="size-4 animate-spin" /> : line.quantity}
                    </span>
                    <button
                      type="button"
                      disabled={busy || line.quantity >= 20}
                      onClick={() => update({ menuItemId: line.menuItemId, quantity: line.quantity + 1, mode: 'set' })}
                      className="flex h-full w-9 items-center justify-center disabled:opacity-50"
                      aria-label={`Increase ${line.name}`}
                    >
                      <Plus className="size-3.5" />
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
          <CartTotals cart={cart} />
          <BudgetStatus cart={cart} />
          {footer?.(cart)}
        </>
      )}
    </section>
  )
}
