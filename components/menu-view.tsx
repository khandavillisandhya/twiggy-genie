'use client'

import Image from 'next/image'
import Link from 'next/link'
import useSWR from 'swr'
import { useDeferredValue, useMemo, useState } from 'react'
import { ArrowRight, Clock, Search, Star } from 'lucide-react'
import { fetcher, keys, type MenuResponse } from '@/lib/api'
import { useCart, useCartMutation } from '@/hooks/use-commerce'
import { inr } from '@/lib/format'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'
import { DishCard } from './dish-card'
import { EmptyState, ErrorState } from './states'

const DIET_FILTERS = [
  ['', 'All'],
  ['veg', 'Veg'],
  ['egg', 'Egg'],
  ['non_veg', 'Non-veg'],
] as const

export function MenuView({ restaurantId }: { restaurantId: string }) {
  const { data, error, isLoading, mutate } = useSWR<MenuResponse>(keys.menu(restaurantId), fetcher)
  const { data: cart } = useCart()
  const { update, pendingId } = useCartMutation()
  const [category, setCategory] = useState('')
  const [diet, setDiet] = useState<string>('')
  const [safeOnly, setSafeOnly] = useState(false)
  const [query, setQuery] = useState('')
  const q = useDeferredValue(query).trim().toLowerCase()

  const items = useMemo(() => {
    if (!data) return []
    return data.items.filter(
      (d) =>
        (!category || d.category === category) &&
        (!diet || d.diet === diet) &&
        (!safeOnly || d.safety.allowed) &&
        (!q || `${d.name} ${(d.ingredients ?? []).join(' ')}`.toLowerCase().includes(q)),
    )
  }, [data, category, diet, safeOnly, q])

  const qtyById = useMemo(() => new Map(cart?.items.map((i) => [i.menuItemId, i.quantity]) ?? []), [cart])

  if (error) return <ErrorState message={error.message} onRetry={() => mutate()} />
  if (isLoading || !data) {
    return (
      <div className="flex flex-col gap-8 pt-8">
        <Skeleton className="h-64 w-full rounded-xl bg-secondary" />
        <div className="grid gap-4 md:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-56 bg-secondary" />
          ))}
        </div>
      </div>
    )
  }

  const r = data.restaurant
  const cartHere = cart?.restaurant?.id === r.id ? cart : null

  return (
    <div className="flex flex-col gap-10">
      <section className="mt-8 grid overflow-hidden rounded-xl bg-accent md:grid-cols-[1.3fr_1fr]">
        <div className="flex flex-col justify-center gap-4 p-8 md:p-12">
          <Link href="/restaurants" className="text-sm text-primary underline underline-offset-4">
            All restaurants
          </Link>
          <h1 className="font-serif text-5xl leading-none text-primary text-balance md:text-7xl">{r.name}</h1>
          <p className="text-base leading-relaxed text-foreground">
            {r.cuisines.join(' · ')} — {[r.area, r.city].filter(Boolean).join(', ')}
          </p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <span className="inline-flex items-center gap-1">
              <Star className="size-4 fill-primary text-primary" aria-hidden />
              {r.rating.toFixed(1)}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="size-4" aria-hidden />
              {r.deliveryMins === null ? 'Delivery time unavailable' : `${r.deliveryMins} min delivery`}
            </span>
            <span>{r.deliveryFee === null ? 'Delivery fee unavailable' : `${inr(r.deliveryFee)} delivery fee`}</span>
            {r.priceBand !== null && <span>Price band {r.priceBand}/4</span>}
            {r.openHours && <span>Hours {r.openHours}</span>}
            <span
              className={cn(
                'rounded-md px-2 py-0.5 text-xs font-medium',
                r.isOpen ? 'bg-primary text-primary-foreground' : 'bg-destructive text-destructive-foreground',
              )}
            >
              {r.isOpen ? 'Open now' : 'Closed — ordering unavailable'}
            </span>
          </div>
        </div>
        <div className="relative min-h-56">
          <Image src={r.imageUrl || '/placeholder.svg'} alt={`Food from ${r.name}`} fill sizes="(min-width: 768px) 40vw, 100vw" className="object-cover" priority />
        </div>
      </section>

      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span className="mr-1 text-lg text-foreground">Shop by category:</span>
          {['', ...data.categories].map((c) => (
            <button
              key={c || 'all'}
              type="button"
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
              className={cn(
                'h-9 rounded-md px-3 text-sm',
                category === c ? 'bg-primary text-primary-foreground' : 'bg-accent text-accent-foreground hover:bg-accent/70',
              )}
            >
              {c || 'All'}
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <label className="relative block md:w-96">
            <span className="sr-only">Search dishes</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-primary" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search dishes or ingredients"
              className="h-11 w-full rounded-md border border-primary bg-background pl-9 pr-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
            />
          </label>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Diet filter">
            {DIET_FILTERS.map(([v, l]) => (
              <button
                key={v || 'all'}
                type="button"
                aria-pressed={diet === v}
                onClick={() => setDiet(v)}
                className={cn('h-9 rounded-md border px-3 text-sm', diet === v ? 'border-primary bg-primary text-primary-foreground' : 'border-primary/30')}
              >
                {l}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={safeOnly}
              onClick={() => setSafeOnly((s) => !s)}
              className={cn('h-9 rounded-md border px-3 text-sm', safeOnly ? 'border-primary bg-primary text-primary-foreground' : 'border-primary/30')}
            >
              Safe for me
            </button>
          </div>
        </div>
      </div>

      {items.length === 0 ? (
        <EmptyState title="No dishes match" body="Try another category or clear the filters." />
      ) : (
        <div className="grid border-l border-t border-primary sm:grid-cols-2 lg:grid-cols-3">
          {items.map((d) => (
            <div key={d.id} className="border-b border-r border-primary">
              <DishCard
                dish={d}
                quantity={qtyById.get(d.id) ?? 0}
                restaurantOpen={r.isOpen}
                pending={pendingId === d.id}
                onSet={(qty, mode) =>
                  update(
                    { menuItemId: d.id, quantity: qty, mode },
                    mode === 'add' ? `${d.name} added to cart` : undefined,
                  )
                }
              />
            </div>
          ))}
        </div>
      )}

      {cartHere && cartHere.itemCount > 0 && (
        <div className="sticky bottom-4 z-30 mx-auto flex w-full max-w-xl items-center justify-between gap-4 rounded-lg bg-primary px-5 py-3 text-primary-foreground shadow-lg">
          <span className="flex flex-col text-sm">
            <span>{cartHere.itemCount} item{cartHere.itemCount === 1 ? '' : 's'} · demo total {inr(cartHere.total)}</span>
            <span className="text-xs text-primary-foreground/80">Delivery fees and taxes excluded</span>
          </span>
          <Link href="/cart" className="inline-flex h-10 items-center gap-2 rounded-md bg-accent px-4 text-sm text-accent-foreground">
            View cart <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
      )}
    </div>
  )
}
