import { redirect } from 'next/navigation'
import { AuthForm } from '@/components/auth-form'
import { AuthShell } from '@/components/auth-shell'
import { getSessionUser } from '@/lib/api-server'

export const metadata = { title: 'Sign in — Twiggy Genie' }

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await getSessionUser()) redirect('/')
  const { next } = await searchParams
  return (
    <AuthShell title="Welcome back" subtitle="Sign in to pick up your cart, orders and Genie conversations.">
      <AuthForm mode="sign-in" next={next} />
    </AuthShell>
  )
}
