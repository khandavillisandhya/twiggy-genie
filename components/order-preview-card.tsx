'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, Clock, Loader2, MapPin } from 'lucide-react'
import { toast } from 'sonner'
import { useSWRConfig } from 'swr'
import { api, ApiError, keys } from '@/lib/api'
import { useCart, useCommerceSync } from '@/hooks/use-commerce'
import { HIGH_VALUE_THRESHOLD, type Order, type OrderPreview } from '@/lib/commerce/types'
import { inr, statusLabel } from '@/lib/format'
import { CartTotals } from './cart-panel'

const REFRESH_CODES = new Set([
  'CART_CHANGED',
  'PREVIEW_EXPIRED',
  'PREVIEW_INVALID',
  'CART_EMPTY',
  'RESTAURANT_CLOSED',
  'ITEM_UNAVAILABLE',
])

function useSecondsLeft(expiresAt: string) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  return Math.max(0, Math.floor((new Date(expiresAt).getTime() - now) / 1000))
}

export function OrderSuccess({ order, duplicate }: { order: Order; duplicate?: boolean }) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-primary bg-accent p-5" role="status">
      <div className="flex items-center gap-2 text-primary">
        <CheckCircle2 className="size-5" aria-hidden />
        <p className="font-serif text-2xl">{duplicate ? 'Order already placed' : 'Order placed'}</p>
      </div>
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <dt className="text-muted-foreground">Order ID</dt>
        <dd className="font-mono text-xs">{order.id}</dd>
        <dt className="text-muted-foreground">Status</dt>
        <dd>{statusLabel(order.status)}</dd>
        <dt className="text-muted-foreground">{order.pricingMode === 'demo_subtotal' ? 'Demo total' : 'Previously recorded total'}</dt>
        <dd>{inr(order.total)}</dd>
        <dt className="text-muted-foreground">Delivery fee</dt>
        <dd>Unknown</dd>
        <dt className="text-muted-foreground">GST</dt>
        <dd>{order.pricingMode === 'demo_subtotal' ? 'Not calculated' : 'Breakdown unavailable'}</dd>
        <dt className="text-muted-foreground">Estimated delivery</dt>
        <dd>{order.etaMinutes === null ? 'ETA unavailable' : `${order.etaMinutes} min`}</dd>
      </dl>
      <p className="text-xs text-muted-foreground">{order.pricingDisclosure}</p>
      <Link href={`/orders/${order.id}`} className="inline-flex h-10 w-fit items-center rounded-md bg-primary px-4 text-sm text-primary-foreground">
        Track this order
      </Link>
    </div>
  )
}

type Props = {
  preview: OrderPreview
  onEdit: () => void
  onRefresh: () => Promise<void> | void
  onPlaced?: (order: Order) => void
  onConfirm?: (input: { confirmationId: string; pricingPolicyAcknowledged: boolean; highValueAcknowledged?: boolean }) => Promise<{ order: Order; duplicate: boolean }>
}

export function OrderPreviewCard({ preview, onEdit, onRefresh, onPlaced, onConfirm }: Props) {
  const { data: liveCart } = useCart()
  const sync = useCommerceSync()
  const { mutate } = useSWRConfig()
  const [ack, setAck] = useState(false)
  const [pricingAck, setPricingAck] = useState(false)
  const [pending, setPending] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<{ code: string; message: string } | null>(null)
  const [placed, setPlaced] = useState<{ order: Order; duplicate: boolean } | null>(null)
  const secondsLeft = useSecondsLeft(preview.expiresAt)

  const inFlight = useRef(false)

  const stale = !placed && !!liveCart && liveCart.version !== preview.cart.version
  const expired = !placed && secondsLeft === 0
  const needsRefresh = stale || expired || (!!error && REFRESH_CODES.has(error.code))
  const { cart } = preview

  if (placed) return <OrderSuccess order={placed.order} duplicate={placed.duplicate} />

  async function confirm() {
    // A ref (not state) so a fast double click cannot fire two requests before re-render.
    if (inFlight.current) return
    if (!pricingAck || (preview.requiresHighValueAck && !ack)) return
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      const confirmationInput = {
        confirmationId: preview.confirmationId,
        pricingPolicyAcknowledged: pricingAck,
        highValueAcknowledged: preview.requiresHighValueAck ? ack : undefined,
      }
      const res = onConfirm
        ? await onConfirm(confirmationInput)
        : await api.placeOrder(confirmationInput)
      setPlaced(res)
      sync()
      mutate(keys.orders)
      toast.success(res.duplicate ? `Order ${res.order.id} was already placed` : `Order ${res.order.id} placed`)
      onPlaced?.(res.order)
    } catch (e) {
      const err =
        e instanceof ApiError ? { code: e.code, message: e.message } : { code: 'INTERNAL', message: 'Could not place order' }
      if (err.code === 'HIGH_VALUE_ACK_REQUIRED') setAck(false)
      setError(err)
      sync()
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  async function refresh() {
    setRefreshing(true)
    setError(null)
    try {
      await onRefresh()
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <section aria-label="Order preview" className="flex flex-col gap-4 rounded-xl border border-primary bg-background p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Order preview</p>
          <h3 className="font-serif text-3xl leading-tight text-primary">{cart.restaurant?.name}</h3>
          <p className="text-sm text-muted-foreground">{cart.restaurant?.area}</p>
        </div>
        <p className="rounded-md bg-secondary px-2 py-1 font-mono text-xs" title="Server-issued confirmation ID">
          {preview.confirmationId}
        </p>
      </div>

      <ul className="flex flex-col divide-y divide-primary/15 text-sm">
        {cart.items.map((i) => (
          <li key={i.menuItemId} className="flex justify-between gap-3 py-2">
            <span>
              {i.quantity} × {i.name} <span className="text-muted-foreground">@ {inr(i.price)}</span>
            </span>
            <span className="tabular-nums">{inr(i.lineTotal)}</span>
          </li>
        ))}
      </ul>

      <CartTotals cart={cart} />

      <div className="grid gap-2 text-sm sm:grid-cols-2">
        <p className="flex items-start gap-2">
          <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <span>
            {preview.deliveryAddress}, {preview.city}
          </span>
        </p>
        <p className="flex items-start gap-2">
          <Clock className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <span>{preview.etaMinutes === null ? 'ETA unavailable' : `Arrives in about ${preview.etaMinutes} min`}</span>
        </p>
      </div>

      {preview.warnings.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-md bg-secondary p-3 text-xs">
          {preview.warnings.map((w) => (
            <li key={w} className="flex items-start gap-1.5">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-destructive" aria-hidden />
              {w}
            </li>
          ))}
        </ul>
      )}

      {!needsRefresh && (
        <label className="flex items-start gap-2 rounded-md border border-primary/40 p-3 text-sm">
          <input type="checkbox" checked={pricingAck} onChange={(e) => setPricingAck(e.target.checked)} className="mt-1 size-4 accent-primary" />
          <span>I understand this is a demo total equal to the item subtotal; delivery fees and taxes are excluded.</span>
        </label>
      )}

      {preview.requiresHighValueAck && !needsRefresh && (
        <label className="flex items-start gap-2 rounded-md border border-destructive/40 p-3 text-sm">
          <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-1 size-4 accent-primary" />
          <span>
            I confirm this item subtotal of <strong>{inr(cart.total)}</strong> is above {inr(HIGH_VALUE_THRESHOLD)} and I want to place it.
          </span>
        </label>
      )}

      {needsRefresh ? (
        <div role="alert" className="flex flex-col gap-3 rounded-md bg-destructive/5 p-3 text-sm text-destructive">
          <p>
            {error?.message ??
              (expired ? 'This preview expired. Generate a fresh one to continue.' : 'Your cart changed after this preview. Review the updated order.')}
          </p>
          <button
            type="button"
            onClick={refresh}
            disabled={refreshing}
            className="inline-flex h-10 w-fit items-center gap-2 rounded-md bg-primary px-4 text-primary-foreground disabled:opacity-60"
          >
            {refreshing && <Loader2 className="size-4 animate-spin" aria-hidden />}
            Review updated order
          </button>
        </div>
      ) : (
        <>
          {error && (
            <p role="alert" className="rounded-md bg-destructive/5 p-3 text-sm text-destructive">
              {error.message}
              {(error.code === 'NETWORK' || error.code === 'INTERNAL') &&
                ' It is safe to try again: this confirmation can only ever create one order.'}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Preview valid for {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}. Nothing is ordered until you confirm.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={confirm}
              disabled={pending || !pricingAck || (preview.requiresHighValueAck && !ack)}
              className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-md bg-primary px-5 text-base text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {pending
                ? 'Placing order…'
                : preview.requiresHighValueAck
                  ? `Confirm ${inr(cart.total)} order`
                  : 'Confirm and Place Order'}
            </button>
            <button
              type="button"
              onClick={onEdit}
              disabled={pending}
              className="inline-flex h-12 items-center justify-center rounded-md border border-primary px-5 text-base text-primary hover:bg-secondary"
            >
              Go Back and Edit
            </button>
          </div>
        </>
      )}
    </section>
  )
}
