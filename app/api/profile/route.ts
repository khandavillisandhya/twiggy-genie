import { getProfile, upsertProfile } from '@/lib/commerce/service'
import { profileSchema } from '@/lib/commerce/schemas'
import { getSessionUser, handle, requireUserId } from '@/lib/api-server'

export const GET = handle(async () => {
  const u = await getSessionUser()
  if (!u) return { user: null, profile: null }
  return { user: { id: u.id, name: u.name, email: u.email }, profile: await getProfile(u.id) }
})

export const PUT = handle(async (req: Request) => {
  const userId = await requireUserId()
  const input = profileSchema.parse(await req.json())
  return { profile: await upsertProfile(userId, input) }
})
