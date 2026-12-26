import { handle, requireUserId } from '@/lib/api-server'
import { placeOrderSchema } from '@/lib/commerce/schemas'
import { callMcpToolForUser } from '@/lib/mcp/client'

export const POST = handle(async (request: Request) => {
  const userId = await requireUserId()
  const input = placeOrderSchema.parse(await request.json())
  return callMcpToolForUser(userId, 'place_order', input)
})
