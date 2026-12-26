import { redirect } from 'next/navigation'
import { ProfileForm } from '@/components/profile-form'
import { PageHero } from '@/components/page-hero'
import { getProfile } from '@/lib/commerce/service'
import { requirePageUser } from '@/lib/guards'

export const metadata = { title: 'Set up your profile — Twiggy Genie' }

export default async function OnboardingPage() {
  const user = await requirePageUser('/onboarding')
  if (await getProfile(user.id)) redirect('/')
  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-12 px-4 pb-20 md:px-8">
      <PageHero title="Tell us how you eat" subtitle="Genie uses this to find dishes that fit your diet, allergens and budget." />
      <div className="mx-auto w-full max-w-3xl">
        <ProfileForm mode="onboarding" initial={{ name: user.name }} />
      </div>
    </main>
  )
}
