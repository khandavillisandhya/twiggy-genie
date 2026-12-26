import { OrdersList } from '@/components/orders-list'
import { PageHero } from '@/components/page-hero'
import { requireOnboarded } from '@/lib/guards'

export const metadata = { title: 'My Orders — Twiggy Genie' }

export default async function OrdersPage() {
  await requireOnboarded('/orders')
  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-10 px-4 pb-20 md:px-8">
      <PageHero title="My orders" subtitle="Order status follows a simulated timeline based on the estimated delivery time; it is not updated by a restaurant or delivery service." compact />
      <OrdersList />
    </main>
  )
}
