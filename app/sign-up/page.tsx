import { redirect } from 'next/navigation'
import { AuthForm } from '@/components/auth-form'
import { AuthShell } from '@/components/auth-shell'
import { getSessionUser } from '@/lib/api-server'

export const metadata = { title: 'Create account — Twiggy Genie' }

export default async function SignUpPage() {
  if (await getSessionUser()) redirect('/')
  return (
    <AuthShell
      title="Eat well, just ask"
      subtitle="Create an account, tell us how you eat, and let Genie find food that fits your diet, allergens and budget."
    >
      <AuthForm mode="sign-up" />
    </AuthShell>
  )
}
