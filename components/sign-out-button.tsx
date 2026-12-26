'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useSWRConfig } from 'swr'
import { LogOut } from 'lucide-react'
import { authClient } from '@/lib/auth-client'

export function SignOutButton() {
  const router = useRouter()
  const { mutate } = useSWRConfig()
  const [pending, setPending] = useState(false)
  return (
    <button
      type="button"
      disabled={pending}
      onClick={async () => {
        setPending(true)
        await authClient.signOut()
        // Drop every cached user-specific response.
        await mutate(() => true, undefined, { revalidate: false })
        router.push('/sign-in')
        router.refresh()
      }}
      className="inline-flex h-11 items-center gap-2 rounded-md border border-primary px-5 text-sm text-primary hover:bg-secondary disabled:opacity-60"
    >
      <LogOut className="size-4" aria-hidden />
      Sign out
    </button>
  )
}
