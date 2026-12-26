import { listToolRuns } from '@/lib/commerce/tools'
import { handle, requireUserId } from '@/lib/api-server'

export const GET = handle(async () => {
  const userId = await requireUserId()
  return { runs: await listToolRuns(userId) }
})
