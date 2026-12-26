import { createTools } from '@/lib/commerce/tools'
import { menuFilterSchema } from '@/lib/commerce/schemas'
import { handle, requireUserId } from '@/lib/api-server'
import { searchParamsToObject } from '@/lib/search-params'

export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const userId = await requireUserId()
  const { id } = await ctx.params
  const filters = menuFilterSchema.parse(searchParamsToObject(new URL(req.url).searchParams))
  return createTools({ userId, source: 'web' }).get_menu(id, filters)
})
