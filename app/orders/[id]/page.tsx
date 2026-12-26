import Link from 'next/link'
import { OrderTracker } from '@/components/order-tracker'
import { requireOnboarded } from '@/lib/guards'

export const metadata = { title: 'Track order — Twiggy Genie' }

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  await requireOnboarded(`/orders/${id}`)
  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-6 px-4 pb-20 pt-8 md:px-8">
      <Link href="/orders" className="w-fit text-sm underline underline-offset-4">
        All orders
      </Link>
      <OrderTracker id={id} />
    </main>
  )
}
