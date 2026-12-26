import { MenuView } from '@/components/menu-view'
import { requireOnboarded } from '@/lib/guards'

export const metadata = { title: 'Menu — Twiggy Genie' }

export default async function RestaurantMenuPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  await requireOnboarded(`/restaurants/${id}`)
  return (
    <main className="mx-auto max-w-7xl px-4 pb-20 md:px-8">
      <MenuView restaurantId={id} />
    </main>
  )
}
