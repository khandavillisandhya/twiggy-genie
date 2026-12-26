'use client'

import Link from 'next/link'
import { useOrders } from '@/hooks/use-commerce'
import { dateLabel, inr, statusLabel } from '@/lib/format'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState } from './states'

export function OrdersList() {
  const { data, error, isLoading, mutate } = useOrders()

  if (error) return <ErrorState message={error.message} onRetry={() => mutate()} />
  if (isLoading || !data) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-20 bg-secondary" />
        <Skeleton className="h-20 bg-secondary" />
      </div>
    )
  }
  if (data.orders.length === 0) {
    return (
      <EmptyState
        title="No orders yet"
        body="Orders you confirm will show up here with a simulated status timeline. No live restaurant or delivery updates are available."
        action={
          <Link href="/genie" className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm text-primary-foreground">
            Ask Genie
          </Link>
        }
      />
    )
  }

  return (
    <ul className="flex flex-col divide-y divide-primary/15 rounded-xl border border-primary">
      {data.orders.map((o) => (
        <li key={o.id}>
          <Link href={`/orders/${o.id}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 hover:bg-secondary">
            <div className="min-w-0">
              <p className="font-serif text-xl text-primary">{o.restaurantName}</p>
              <p className="text-xs text-muted-foreground">
                {dateLabel(o.placedAt)} · {o.items.reduce((s, i) => s + i.quantity, 0)} item(s) ·{' '}
                <span className="font-mono">{o.id}</span>
              </p>
            </div>
            <div className="flex items-center gap-3 text-sm">
              <span className="tabular-nums">{inr(o.total)}</span>
              <span className="rounded-md bg-accent px-2 py-1 text-xs text-accent-foreground">{statusLabel(o.status)}</span>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  )
}
