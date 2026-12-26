'use client'

import useSWR from 'swr'
import { useDeferredValue, useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { fetcher, keys, type SearchResponse } from '@/lib/api'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { RestaurantCard } from './restaurant-card'
import { EmptyState, ErrorState } from './states'

const CUISINES = ['Biryani', 'Chinese', 'Desserts', 'Healthy', 'North Indian', 'Seafood', 'South Indian', 'Street Food']
const PRICES = [0, 150, 300, 500, 750]
const RATINGS = [0, 4, 4.5]
const DELIVERY = [0, 25, 30, 45]

function Pill({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'h-9 shrink-0 rounded-md px-3 text-sm transition-colors',
        active ? 'bg-primary text-primary-foreground' : 'bg-accent text-accent-foreground hover:bg-accent/70',
      )}
    >
      {children}
    </button>
  )
}

export function RestaurantBrowser({ initialQuery = '' }: { initialQuery?: string }) {
  const [query, setQuery] = useState(initialQuery)
  const [cuisine, setCuisine] = useState('')
  const [vegOnly, setVegOnly] = useState(false)
  const [maxPrice, setMaxPrice] = useState(0)
  const [minRating, setMinRating] = useState(0)
  const [maxMins, setMaxMins] = useState(0)
  const [openOnly, setOpenOnly] = useState(false)
  const deferredQuery = useDeferredValue(query)

  const qs = useMemo(() => {
    const p = new URLSearchParams()
    if (deferredQuery.trim()) p.set('query', deferredQuery.trim())
    if (cuisine) p.set('cuisine', cuisine)
    if (vegOnly) p.set('vegOnly', 'true')
    if (maxPrice) p.set('maxDishPrice', String(maxPrice))
    if (minRating) p.set('minRating', String(minRating))
    if (maxMins) p.set('maxDeliveryMins', String(maxMins))
    if (openOnly) p.set('openOnly', 'true')
    return p.toString()
  }, [deferredQuery, cuisine, vegOnly, maxPrice, minRating, maxMins, openOnly])

  const { data, error, isLoading, mutate } = useSWR<SearchResponse>(keys.restaurants(qs), fetcher, {
    keepPreviousData: true,
  })

  const reset = () => {
    setQuery('')
    setCuisine('')
    setVegOnly(false)
    setMaxPrice(0)
    setMinRating(0)
    setMaxMins(0)
    setOpenOnly(false)
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-5">
        <label className="relative block">
          <span className="sr-only">Search restaurants, cuisines or dishes</span>
          <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-primary" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search restaurants, cuisines or dishes — e.g. dosa, paneer, biryani"
            className="h-14 w-full rounded-lg border border-primary bg-background pl-12 pr-4 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/30"
          />
        </label>

        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-base text-foreground">Cuisine:</span>
          {CUISINES.map((c) => (
            <Pill key={c} active={cuisine === c} onClick={() => setCuisine(cuisine === c ? '' : c)}>
              {c}
            </Pill>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
          <Pill active={vegOnly} onClick={() => setVegOnly((v) => !v)}>
            Veg only
          </Pill>
          <Pill active={openOnly} onClick={() => setOpenOnly((v) => !v)}>
            Open now
          </Pill>
          <FilterSelect label="Dish price" value={maxPrice} onChange={setMaxPrice} options={PRICES.map((p) => [p, p ? `Under ₹${p}` : 'Any'])} />
          <FilterSelect label="Rating" value={minRating} onChange={setMinRating} options={RATINGS.map((r) => [r, r ? `${r}+` : 'Any'])} />
          <FilterSelect label="Delivery" value={maxMins} onChange={setMaxMins} options={DELIVERY.map((m) => [m, m ? `≤ ${m} min` : 'Any'])} />
        </div>
      </div>

      <div aria-live="polite" className="sr-only">
        {data ? `${data.results.length} restaurants found` : ''}
      </div>

      {error ? (
        <ErrorState message={error.message} onRetry={() => mutate()} />
      ) : isLoading && !data ? (
        <div className="grid border-l border-t border-primary sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex flex-col gap-4 border-b border-r border-primary p-6">
              <Skeleton className="aspect-[4/3] w-full bg-secondary" />
              <Skeleton className="h-6 w-2/3 bg-secondary" />
              <Skeleton className="h-4 w-1/2 bg-secondary" />
            </div>
          ))}
        </div>
      ) : data && data.results.length === 0 ? (
        <EmptyState
          title="No restaurants found"
          body={`Nothing in ${data.city} matches these filters and your dietary profile. Try loosening a filter.`}
          action={
            <button type="button" onClick={reset} className="h-10 rounded-md bg-primary px-4 text-sm text-primary-foreground">
              Clear filters
            </button>
          }
        />
      ) : data ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">
            {data.results.length} restaurant{data.results.length === 1 ? '' : 's'} delivering in {data.city}
          </p>
          <div className={cn('grid border-l border-t border-primary sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4', isLoading && 'opacity-60')}>
            {data.results.map((r) => (
              <div key={r.id} className="border-b border-r border-primary">
                <RestaurantCard r={r} />
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: number
  onChange: (n: number) => void
  options: [number, string][]
}) {
  return (
    <label className="flex items-center gap-2 text-foreground">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-9 rounded-md border border-primary/40 bg-background px-2 text-sm"
      >
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  )
}
