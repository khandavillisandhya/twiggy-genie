import { GenieWorkspace } from '@/components/genie-workspace'
import { requireOnboarded } from '@/lib/guards'

export const metadata = { title: 'Ask Genie — Twiggy Genie' }

export default async function GeniePage() {
  const { profile } = await requireOnboarded('/genie')
  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-6 px-4 pb-20 pt-8 md:px-8">
      <div className="flex flex-col gap-1">
        <h1 className="font-serif text-4xl text-primary md:text-5xl">Ask Genie</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Delivering to {profile.city}. Genie can search, fill your cart and prepare a preview, but only you can place the order.
        </p>
      </div>
      <GenieWorkspace firstName={profile.name.split(' ')[0] || 'there'} userId={profile.userId} />
    </main>
  )
}
