import Link from 'next/link'
import { getSessionUser } from '@/lib/api-server'
import { getProfile } from '@/lib/commerce/service'
import { HeaderCartLink, MobileNav } from './header-client'
import { Logo } from './logo'

export const NAV = [
  { href: '/restaurants', label: 'Restaurants' },
  { href: '/genie', label: 'Ask Genie' },
  { href: '/orders', label: 'My Orders' },
  { href: '/profile', label: 'Preferences' },
]

export async function SiteHeader() {
  const user = await getSessionUser()
  const profile = user ? await getProfile(user.id) : null
  const ready = !!profile

  return (
    <header className="sticky top-0 z-40 border-b border-primary bg-secondary">
      <div className="mx-auto flex h-20 max-w-7xl items-center justify-between gap-4 px-4 md:px-8">
        <nav aria-label="Primary" className="hidden flex-1 items-center gap-7 lg:flex">
          {ready &&
            NAV.map((n) => (
              <Link key={n.href} href={n.href} className="text-[15px] text-foreground hover:underline underline-offset-4">
                {n.label}
              </Link>
            ))}
        </nav>

        <div className="flex flex-1 justify-start lg:flex-none lg:justify-center">
          <Logo />
        </div>

        <div className="flex flex-1 items-center justify-end gap-4">
          {ready ? (
            <>
              <Link href="/profile" className="hidden max-w-44 text-right text-xs leading-tight text-foreground md:block">
                <span className="sr-only">Delivering to </span>
                <span className="line-clamp-1">{profile.address}</span>
                <span className="block">{profile.city}</span>
              </Link>
              <Link
                href="/genie"
                className="hidden h-11 items-center rounded-md bg-primary px-5 text-[15px] text-primary-foreground hover:bg-primary/90 sm:inline-flex"
              >
                Ask Genie
              </Link>
              <HeaderCartLink />
            </>
          ) : user ? (
            <Link href="/onboarding" className="inline-flex h-11 items-center rounded-md bg-primary px-5 text-[15px] text-primary-foreground">
              Finish setup
            </Link>
          ) : (
            <>
              <Link href="/sign-in" className="text-[15px] text-foreground hover:underline underline-offset-4">
                Sign in
              </Link>
              <Link href="/sign-up" className="inline-flex h-11 items-center rounded-md bg-primary px-5 text-[15px] text-primary-foreground hover:bg-primary/90">
                Get started
              </Link>
            </>
          )}
          {ready && <MobileNav items={NAV} />}
        </div>
      </div>
    </header>
  )
}
