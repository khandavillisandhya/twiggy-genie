import { trackOrder } from '@/lib/commerce/service'
import { handle, requireUserId } from '@/lib/api-server'

// Polled by the tracking page; reads directly so polling doesn't flood tool history.
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const userId = await requireUserId()
  const { id } = await ctx.params
  return { order: await trackOrder(userId, id) }
})
