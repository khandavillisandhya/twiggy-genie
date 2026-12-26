import { ProfileForm } from '@/components/profile-form'
import { PageHero } from '@/components/page-hero'
import { SignOutButton } from '@/components/sign-out-button'
import { requireOnboarded } from '@/lib/guards'

export const metadata = { title: 'Preferences — Twiggy Genie' }

export default async function ProfilePage() {
  const { user, profile } = await requireOnboarded('/profile')
  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-12 px-4 pb-20 md:px-8">
      <PageHero title="Your preferences" subtitle={`Signed in as ${user.email}. Genie and the cart enforce these on every order.`} compact />
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-12">
        <ProfileForm mode="edit" initial={profile} />
        <div className="flex items-center justify-between border-t border-primary/20 pt-8">
          <p className="text-sm text-muted-foreground">Done for now?</p>
          <SignOutButton />
        </div>
      </div>
    </main>
  )
}
