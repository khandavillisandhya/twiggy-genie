import { createTools } from '@/lib/commerce/tools'
import { handle, requireUserId } from '@/lib/api-server'

export const POST = handle(async () => {
  const userId = await requireUserId()
  return createTools({ userId, source: 'web' }).preview_order()
})
