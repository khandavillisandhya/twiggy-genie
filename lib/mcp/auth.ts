import 'server-only'
import { and, eq, gt } from 'drizzle-orm'
import { db } from '@/lib/db'
import { session as authSessions } from '@/lib/db/schema'

export async function resolveMcpBearerToken(token: string): Promise<string | null> {
  const [row] = await db
    .select({ userId: authSessions.userId })
    .from(authSessions)
    .where(and(eq(authSessions.token, token), gt(authSessions.expiresAt, new Date())))
    .limit(1)
  return row?.userId ?? null
}
