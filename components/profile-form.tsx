'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useSWRConfig } from 'swr'
import { api, ApiError, keys } from '@/lib/api'
import { ALLERGENS, CITIES, DIETS, DIET_LABELS, type Diet, type Profile } from '@/lib/commerce/types'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

type Props = {
  mode: 'onboarding' | 'edit'
  initial?: Partial<Profile> & { name?: string }
}

export function ProfileForm({ mode, initial }: Props) {
  const router = useRouter()
  const { mutate } = useSWRConfig()
  const [diet, setDiet] = useState<Diet>(initial?.diet ?? 'veg')
  const [allergens, setAllergens] = useState<string[]>(initial?.allergens ?? [])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [pending, setPending] = useState(false)

  function toggleAllergen(a: string) {
    setAllergens((cur) => (cur.includes(a) ? cur.filter((x) => x !== a) : [...cur, a]))
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const input = {
      name: String(f.get('name') ?? '').trim(),
      phone: String(f.get('phone') ?? '').trim() || null,
      address: String(f.get('address') ?? '').trim(),
      city: String(f.get('city') ?? ''),
      diet,
      allergens,
      budget: Number(f.get('budget')),
    }
    const next: Record<string, string> = {}
    if (input.name.length < 2) next.name = 'Enter your name.'
    if (input.address.length < 8) next.address = 'Enter your full delivery address.'
    if (!CITIES.includes(input.city as (typeof CITIES)[number])) next.city = 'Choose your city.'
    if (!Number.isInteger(input.budget) || input.budget < 100) next.budget = 'Budget must be at least ₹100.'
    if (input.phone && !/^[0-9+\-\s]{7,16}$/.test(input.phone)) next.phone = 'Enter a valid phone number.'
    setErrors(next)
    if (Object.keys(next).length) return

    setPending(true)
    try {
      await api.saveProfile(input)
      await Promise.all([mutate(keys.profile), mutate(keys.cart)])
      toast.success(mode === 'onboarding' ? 'Profile saved. Welcome to Twiggy Genie!' : 'Preferences updated', {
        description: mode === 'edit' ? 'Any open order preview was cleared so it can be re-checked.' : undefined,
      })
      router.push(mode === 'onboarding' ? '/' : '/profile')
      router.refresh()
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not save your profile')
    } finally {
      setPending(false)
    }
  }

  const fieldError = (k: string) =>
    errors[k] ? (
      <p id={`${k}-error`} className="text-sm text-destructive">
        {errors[k]}
      </p>
    ) : null

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-8">
      <fieldset className="grid gap-5 md:grid-cols-2">
        <legend className="mb-4 font-serif text-3xl text-primary">Contact & delivery</legend>
        <div className="flex flex-col gap-2">
          <Label htmlFor="name">Name</Label>
          <Input id="name" name="name" defaultValue={initial?.name} aria-invalid={!!errors.name} aria-describedby="name-error" className="h-11" />
          {fieldError('name')}
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="phone">Phone (optional)</Label>
          <Input id="phone" name="phone" type="tel" defaultValue={initial?.phone ?? ''} aria-invalid={!!errors.phone} aria-describedby="phone-error" className="h-11" />
          {fieldError('phone')}
        </div>
        <div className="flex flex-col gap-2 md:col-span-2">
          <Label htmlFor="address">Delivery address</Label>
          <Textarea id="address" name="address" rows={2} defaultValue={initial?.address} aria-invalid={!!errors.address} aria-describedby="address-error" placeholder="Flat, building, street, area" />
          {fieldError('address')}
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="city">City</Label>
          <select
            id="city"
            name="city"
            defaultValue={initial?.city ?? ''}
            aria-invalid={!!errors.city}
            aria-describedby="city-error"
            className="h-11 rounded-lg border border-input bg-background px-3 text-sm"
          >
            <option value="" disabled>
              Select your city
            </option>
            {CITIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          {fieldError('city')}
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="budget">Default budget per order (₹)</Label>
          <Input id="budget" name="budget" type="number" inputMode="numeric" min={100} step={50} defaultValue={initial?.budget ?? 500} aria-invalid={!!errors.budget} aria-describedby="budget-error" className="h-11" />
          {fieldError('budget')}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 font-serif text-3xl text-primary">Dietary preference</legend>
        <div role="radiogroup" aria-label="Dietary preference" className="flex flex-wrap gap-2">
          {DIETS.map((d) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={diet === d}
              onClick={() => setDiet(d)}
              className={cn(
                'h-10 rounded-md px-4 text-sm transition-colors',
                diet === d ? 'bg-primary text-primary-foreground' : 'bg-accent text-accent-foreground hover:bg-accent/70',
              )}
            >
              {DIET_LABELS[d]}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 font-serif text-3xl text-primary">Allergens</legend>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Dishes containing these, or with unverified allergen information, will be blocked from your cart.
        </p>
        <div className="flex flex-wrap gap-2">
          {ALLERGENS.map((a) => {
            const on = allergens.includes(a)
            return (
              <button
                key={a}
                type="button"
                aria-pressed={on}
                onClick={() => toggleAllergen(a)}
                className={cn(
                  'h-10 rounded-md border px-4 text-sm capitalize transition-colors',
                  on ? 'border-primary bg-primary text-primary-foreground' : 'border-primary/30 bg-background text-foreground hover:border-primary',
                )}
              >
                {a}
              </button>
            )
          })}
        </div>
      </fieldset>

      <button
        type="submit"
        disabled={pending}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-md bg-primary px-8 text-base text-primary-foreground hover:bg-primary/90 disabled:opacity-60 md:w-fit"
      >
        {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
        {mode === 'onboarding' ? 'Save and start ordering' : 'Save preferences'}
      </button>
    </form>
  )
}
