import Image from 'next/image'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/api-server'
import { getProfile } from '@/lib/commerce/service'

export default async function Home() {
  const user = await getSessionUser()
  if (user) redirect((await getProfile(user.id)) ? '/genie' : '/onboarding')

  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-10 px-4 pb-20 pt-8 md:px-8">
      <section className="grid items-center gap-8 overflow-hidden rounded-xl bg-accent md:grid-cols-2">
        <div className="flex flex-col gap-5 p-8 md:p-12">
          <h1 className="font-serif text-5xl leading-none text-primary text-balance md:text-7xl">Order food by just asking.</h1>
          <p className="max-w-md text-pretty text-base leading-relaxed text-foreground">
            Tell Genie what you feel like eating. It finds dishes that respect your diet and allergens, fills your cart, and waits for
            your confirmation before anything is ordered.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href="/sign-up" className="inline-flex h-12 items-center rounded-md bg-primary px-6 text-base text-primary-foreground hover:bg-primary/90">
              Get started
            </Link>
            <Link href="/sign-in" className="inline-flex h-12 items-center rounded-md border border-primary px-6 text-base text-primary hover:bg-secondary">
              Sign in
            </Link>
          </div>
        </div>
        <Image
          src="/images/hero-thali.jpg"
          alt="A full Indian thali with curries, rice and breads"
          width={900}
          height={700}
          priority
          className="h-full max-h-[32rem] w-full object-cover"
        />
      </section>
    </main>
  )
}
