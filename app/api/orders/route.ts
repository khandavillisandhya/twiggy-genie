import { createTools } from '@/lib/commerce/tools'
import { listOrders } from '@/lib/commerce/service'
import { placeOrderSchema } from '@/lib/commerce/schemas'
import { handle, requireUserId } from '@/lib/api-server'

export const GET = handle(async () => {
  const userId = await requireUserId()
  return { orders: await listOrders(userId) }
})

export const POST = handle(async (req: Request) => {
  const userId = await requireUserId()
  const input = placeOrderSchema.parse(await req.json())
  return createTools({ userId, source: 'web' }).place_order(input)
})
