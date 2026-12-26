import 'server-only'
import { headers } from 'next/headers'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { CommerceError } from '@/lib/commerce/errors'

export async function getSessionUser() {
  const session = await auth.api.getSession({ headers: await headers() })
  return session?.user ?? null
}

export async function requireUserId() {
  const u = await getSessionUser()
  if (!u) throw new CommerceError('UNAUTHORIZED', 'Please sign in to continue.')
  return u.id
}

export function errorResponse(e: unknown) {
  if (e instanceof CommerceError) {
    return NextResponse.json({ error: { code: e.code, message: e.message } }, { status: e.status })
  }
  if (e instanceof z.ZodError) {
    return NextResponse.json(
      { error: { code: 'VALIDATION', message: e.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ') } },
      { status: 400 },
    )
  }
  console.error('[api] unexpected error', e)
  return NextResponse.json({ error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' } }, { status: 500 })
}

export function handle<A extends unknown[]>(fn: (...args: A) => Promise<unknown>) {
  return async (...args: A) => {
    try {
      const data = await fn(...args)
      return NextResponse.json(data)
    } catch (e) {
      return errorResponse(e)
    }
  }
}
