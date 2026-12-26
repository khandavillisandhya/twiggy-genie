import { createTools } from '@/lib/commerce/tools'
import { searchSchema } from '@/lib/commerce/schemas'
import { handle, requireUserId } from '@/lib/api-server'
import { searchParamsToObject } from '@/lib/search-params'

export const GET = handle(async (req: Request) => {
  const userId = await requireUserId()
  const filters = searchSchema.parse(searchParamsToObject(new URL(req.url).searchParams))
  return createTools({ userId, source: 'web' }).search_restaurants(filters)
})
