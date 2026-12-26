import { CheckoutFlow } from '@/components/checkout-flow'
import { PageHero } from '@/components/page-hero'
import { ToolHistory } from '@/components/tool-history'
import { requireOnboarded } from '@/lib/guards'

export const metadata = { title: 'Cart — Twiggy Genie' }

export default async function CartPage() {
  await requireOnboarded('/cart')
  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-10 px-4 pb-20 md:px-8">
      <PageHero title="Cart & checkout" subtitle="Totals are calculated by the server. Nothing is ordered until you confirm the preview." compact />
      <div className="grid gap-8 lg:grid-cols-[1fr_380px]">
        <div className="mx-auto w-full max-w-2xl">
          <CheckoutFlow />
        </div>
        <aside>
          <ToolHistory defaultOpen />
        </aside>
      </div>
    </main>
  )
}
