import { createTools } from '@/lib/commerce/tools'
import { handle, requireUserId } from '@/lib/api-server'

export const POST = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const userId = await requireUserId()
  const { id } = await ctx.params
  return { order: await createTools({ userId, source: 'web' }).cancel_order(id) }
})
