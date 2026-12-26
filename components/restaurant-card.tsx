import Image from 'next/image'
import Link from 'next/link'
import { Clock, Star } from 'lucide-react'
import type { RestaurantResult } from '@/lib/commerce/types'
import { inr } from '@/lib/format'
import { DietMark, SpiceMeter } from './dish-marks'

export function RestaurantCard({ r }: { r: RestaurantResult }) {
  return (
    <Link
      href={`/restaurants/${r.id}`}
      className="group flex flex-col gap-4 border-primary p-5 transition-colors hover:bg-secondary md:p-6"
    >
      <div className="relative aspect-[4/3] overflow-hidden rounded-md bg-secondary">
        <Image
          src={r.imageUrl || '/placeholder.svg'}
          alt={`Food from ${r.name}`}
          fill
          sizes="(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw"
          className={`object-cover transition-transform duration-500 group-hover:scale-105 ${r.isOpen ? '' : 'grayscale'}`}
        />
        {!r.isOpen && (
          <span className="absolute left-3 top-3 rounded-md bg-destructive px-2 py-1 text-xs font-medium text-destructive-foreground">
            Closed now
          </span>
        )}
        {r.isPureVeg && (
          <span className="absolute right-3 top-3 rounded-md bg-accent px-2 py-1 text-xs font-medium text-accent-foreground">
            Pure veg
          </span>
        )}
      </div>
      <div className="flex flex-col gap-1">
        <h3 className="font-serif text-2xl leading-tight text-primary">{r.name}</h3>
        <p className="text-sm text-muted-foreground">
          {r.cuisines.join(' · ')} — {[r.area, r.city].filter(Boolean).join(', ')}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-foreground">
        <span className="inline-flex items-center gap-1">
          <Star className="size-4 fill-primary text-primary" aria-hidden />
          {r.rating.toFixed(1)}
        </span>
        <span className="inline-flex items-center gap-1">
          <Clock className="size-4" aria-hidden />
          {r.deliveryMins === null ? 'Delivery time unavailable' : `${r.deliveryMins} min`}
        </span>
        <span>{r.priceBand === null ? 'Price band unavailable' : `Price band ${r.priceBand}/4`}</span>
      </div>
      {r.matchingDishes.length > 0 && (
        <ul className="flex flex-col gap-1.5 border-t border-primary/20 pt-3 text-sm" aria-label="Matching dishes">
          {r.matchingDishes.slice(0, 3).map((d) => (
            <li key={d.id} className="flex items-center gap-2">
              <DietMark diet={d.diet} />
              <span className="flex-1 truncate">{d.name}</span>
              <SpiceMeter level={d.spiceLevel} />
              <span className="tabular-nums">{inr(d.price)}</span>
            </li>
          ))}
        </ul>
      )}
    </Link>
  )
}
