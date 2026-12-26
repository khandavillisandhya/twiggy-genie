'use client'

import { AlertTriangle, Clock, Loader2, Minus, Plus, ShieldCheck, Star } from 'lucide-react'
import type { MenuItem } from '@/lib/commerce/types'
import { inr } from '@/lib/format'
import { DietMark, SpiceMeter } from './dish-marks'

type Props = {
  dish: MenuItem
  quantity: number
  restaurantOpen: boolean
  pending: boolean
  onSet: (qty: number, mode: 'add' | 'set') => void
}

export function DishCard({ dish, quantity, restaurantOpen, pending, onSet }: Props) {
  const blocked = !dish.safety.allowed
  const canAdd = restaurantOpen && dish.available && !blocked

  return (
    <article className="flex h-full flex-col gap-3 p-5 md:p-6">
      <div className="flex items-start gap-2">
        <DietMark diet={dish.diet} className="mt-1.5" />
        <h3 className="flex-1 font-serif text-2xl leading-tight text-primary">{dish.name}</h3>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className="font-medium tabular-nums">{inr(dish.price)}</span>
        <SpiceMeter level={dish.spiceLevel} />
        {dish.isJain && <span className="rounded bg-accent px-1.5 py-0.5 text-xs text-accent-foreground">Jain</span>}
        {dish.rating !== null && (
          <span className="inline-flex items-center gap-1">
            <Star className="size-3.5 fill-primary text-primary" aria-hidden />
            {dish.rating.toFixed(1)}
          </span>
        )}
        {dish.prepMinutes !== null && (
          <span className="inline-flex items-center gap-1">
            <Clock className="size-3.5" aria-hidden />
            {dish.prepMinutes} min prep
          </span>
        )}
      </div>
      {/* Restaurant-supplied text: rendered as plain text only. */}
      <p className="text-pretty text-sm leading-relaxed text-foreground/80">{dish.description}</p>
      {dish.ingredients && dish.ingredients.length > 0 && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          <span className="font-medium text-foreground">Ingredients:</span> {dish.ingredients.join(', ')}
        </p>
      )}
      {dish.safety.allergenInfo === 'unverified' ? (
        <p className="flex items-start gap-1.5 text-xs text-destructive">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          Allergen information not verified by the restaurant.
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          <span className="font-medium text-foreground">Allergens:</span>{' '}
          {dish.allergens && dish.allergens.length ? dish.allergens.join(', ') : 'none declared'}
        </p>
      )}

      <div className="mt-auto flex flex-col gap-2 pt-2">
        {blocked && (
          <p className="flex items-start gap-1.5 rounded-md bg-destructive/5 px-2 py-1.5 text-xs text-destructive" role="note">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            Not for you: {dish.safety.reasons.join('; ')}
          </p>
        )}
        {!blocked && dish.safety.allergenInfo === 'verified' && (
          <p className="flex items-center gap-1.5 text-xs text-primary">
            <ShieldCheck className="size-3.5" aria-hidden /> Fits your profile
          </p>
        )}
        {!dish.available && <p className="text-xs text-destructive">Currently unavailable</p>}

        {quantity > 0 ? (
          <div className="flex h-11 items-center justify-between rounded-md bg-primary text-primary-foreground">
            <button
              type="button"
              disabled={pending}
              onClick={() => onSet(quantity - 1, 'set')}
              className="flex h-full w-12 items-center justify-center disabled:opacity-60"
              aria-label={`Remove one ${dish.name}`}
            >
              <Minus className="size-4" />
            </button>
            <span className="tabular-nums" aria-live="polite">
              {pending ? <Loader2 className="size-4 animate-spin" aria-label="Updating" /> : `${quantity} in cart`}
            </span>
            <button
              type="button"
              disabled={pending || !canAdd}
              onClick={() => onSet(quantity + 1, 'set')}
              className="flex h-full w-12 items-center justify-center disabled:opacity-40"
              aria-label={`Add one more ${dish.name}`}
            >
              <Plus className="size-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={pending || !canAdd}
            onClick={() => onSet(1, 'add')}
            className="flex h-11 items-center justify-center gap-2 rounded-md border border-primary bg-accent text-sm text-accent-foreground hover:bg-accent/70 disabled:cursor-not-allowed disabled:border-primary/20 disabled:bg-secondary disabled:text-muted-foreground"
          >
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Plus className="size-4" aria-hidden />}
            {!restaurantOpen ? 'Restaurant closed' : blocked ? 'Blocked by your profile' : 'Add to cart'}
          </button>
        )}
      </div>
    </article>
  )
}
