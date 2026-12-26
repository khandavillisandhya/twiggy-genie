import 'server-only'
import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/api-server'
import { getProfile } from '@/lib/commerce/service'

export async function requirePageUser(next?: string) {
  const user = await getSessionUser()
  if (!user) redirect(next ? `/sign-in?next=${encodeURIComponent(next)}` : '/sign-in')
  return user
}

export async function requireOnboarded(next?: string) {
  const user = await requirePageUser(next)
  const profile = await getProfile(user.id)
  if (!profile) redirect('/onboarding')
  return { user, profile }
}
