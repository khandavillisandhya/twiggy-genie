'use client'

import { useState } from 'react'
import { Check, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useSWRConfig } from 'swr'
import { useCommerceSync, useOrder } from '@/hooks/use-commerce'
import { api, ApiError, keys } from '@/lib/api'
import { dateLabel, inr, statusLabel, timeLabel } from '@/lib/format'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'
import { ErrorState } from './states'

export function OrderTracker({ id }: { id: string }) {
  const { data, error, isLoading, mutate } = useOrder(id)
  const { mutate: globalMutate } = useSWRConfig()
  const sync = useCommerceSync()
  const [cancelling, setCancelling] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)

  if (error) return <ErrorState message={error.message} onRetry={() => mutate()} />
  if (isLoading || !data) return <Skeleton className="h-96 bg-secondary" />
  const { order } = data
  const cancelled = order.status === 'CANCELLED'

  async function cancel() {
    setCancelling(true)
    try {
      const res = await api.cancelOrder(order.id)
      mutate(res, { revalidate: false })
      globalMutate(keys.orders)
      toast.success(`Order ${order.id} cancelled`)
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Could not cancel the order')
      mutate()
    } finally {
      sync()
      setCancelling(false)
      setConfirmCancel(false)
    }
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_360px]">
      <section aria-label="Order status" className="flex flex-col gap-6 rounded-xl border border-primary p-5 md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="font-mono text-xs text-muted-foreground">{order.id}</p>
            <h2 className="font-serif text-3xl text-primary">{order.restaurantName}</h2>
            <p className="text-sm text-muted-foreground">
              Placed {dateLabel(order.placedAt)} at {timeLabel(order.placedAt)}
            </p>
          </div>
          <span
            className={cn(
              'rounded-md px-2 py-1 text-sm font-medium',
              cancelled ? 'bg-destructive/10 text-destructive' : 'bg-accent text-accent-foreground',
            )}
          >
            {statusLabel(order.status)}
          </span>
        </div>

        <ol className="flex flex-col gap-3">
          {order.timeline.map((step) => (
            <li key={step.status} className="flex items-center gap-3">
              <span
                className={cn(
                  'flex size-7 shrink-0 items-center justify-center rounded-full border',
                  step.reached ? 'border-primary bg-primary text-primary-foreground' : 'border-primary/30 text-muted-foreground',
                )}
              >
                {step.reached && <Check className="size-4" aria-hidden />}
              </span>
              <span className={cn('text-sm', !step.reached && 'text-muted-foreground')}>{statusLabel(step.status)}</span>
              {step.at && step.reached && <span className="ml-auto text-xs text-muted-foreground">{timeLabel(step.at)}</span>}
            </li>
          ))}
        </ol>

        {!cancelled && order.status !== 'DELIVERED' && (
          <p className="text-sm text-muted-foreground">
            {order.estimatedDeliveryAt
              ? `Estimated delivery around ${timeLabel(order.estimatedDeliveryAt)}.`
              : 'Estimated delivery time unavailable.'}
          </p>
        )}

        {order.canCancel &&
          (confirmCancel ? (
            <div className="flex flex-col gap-2 rounded-md border border-destructive/40 p-3 text-sm sm:flex-row sm:items-center">
              <p className="flex-1">Cancel this order? This cannot be undone.</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={cancel}
                  disabled={cancelling}
                  className="inline-flex h-10 items-center gap-2 rounded-md bg-destructive px-4 text-destructive-foreground disabled:opacity-60"
                >
                  {cancelling && <Loader2 className="size-4 animate-spin" aria-hidden />}
                  Yes, cancel
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmCancel(false)}
                  className="inline-flex h-10 items-center rounded-md border border-primary px-4 text-primary"
                >
                  Keep order
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmCancel(true)}
              className="inline-flex h-10 w-fit items-center rounded-md border border-destructive px-4 text-sm text-destructive hover:bg-destructive/5"
            >
              Cancel order
            </button>
          ))}
      </section>

      <aside className="flex flex-col gap-3 rounded-xl border border-primary/40 p-5 text-sm">
        <h3 className="font-serif text-2xl text-primary">Summary</h3>
        <ul className="flex flex-col divide-y divide-primary/15">
          {order.items.map((i) => (
            <li key={i.menuItemId} className="flex justify-between gap-3 py-2">
              <span>
                {i.quantity} × {i.name}
              </span>
              <span className="tabular-nums">{inr(i.price * i.quantity)}</span>
            </li>
          ))}
        </ul>
        <dl className="flex flex-col gap-1.5">
          <div className="flex justify-between">
            <dt>Subtotal</dt>
            <dd className="tabular-nums">{inr(order.subtotal)}</dd>
          </div>
          <div className="flex justify-between">
            <dt>Delivery fee</dt>
            <dd>Unknown</dd>
          </div>
          <div className="flex justify-between">
            <dt>GST</dt>
            <dd>{order.pricingMode === 'demo_subtotal' ? 'Not calculated' : 'Breakdown unavailable'}</dd>
          </div>
          <div className="mt-1 flex justify-between border-t border-primary/30 pt-2 font-medium">
            <dt>{order.pricingMode === 'demo_subtotal' ? 'Demo total' : 'Previously recorded total'}</dt>
            <dd className="tabular-nums">{inr(order.total)}</dd>
          </div>
        </dl>
        <p className="text-xs text-muted-foreground">{order.pricingDisclosure}</p>
        <p className="text-muted-foreground">
          Delivering to {order.address}, {order.city}
        </p>
      </aside>
    </div>
  )
}
