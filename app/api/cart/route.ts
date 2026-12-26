import { createTools } from '@/lib/commerce/tools'
import { clearCart } from '@/lib/commerce/service'
import { cartMutationSchema } from '@/lib/commerce/schemas'
import { handle, requireUserId } from '@/lib/api-server'

export const GET = handle(async () => {
  const userId = await requireUserId()
  return createTools({ userId, source: 'web' }).view_cart()
})

export const POST = handle(async (req: Request) => {
  const userId = await requireUserId()
  const input = cartMutationSchema.parse(await req.json())
  return createTools({ userId, source: 'web' }).add_to_cart(input)
})

export const DELETE = handle(async () => {
  const userId = await requireUserId()
  return clearCart(userId)
})
