import { PageHero } from '@/components/page-hero'
import { RestaurantBrowser } from '@/components/restaurant-browser'
import { requireOnboarded } from '@/lib/guards'

export const metadata = { title: 'Restaurants — Twiggy Genie' }

export default async function RestaurantsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { profile } = await requireOnboarded('/restaurants')
  const { q } = await searchParams
  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-12 px-4 pb-20 md:px-8">
      <PageHero
        title="Restaurants"
        subtitle={`Kitchens delivering to ${profile.city}. Dishes shown are already filtered for your dietary profile and allergens.`}
      />
      <RestaurantBrowser initialQuery={q ?? ''} />
    </main>
  )
}
