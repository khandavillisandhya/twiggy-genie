'use client'

import useSWR, { useSWRConfig } from 'swr'
import { useCallback, useState } from 'react'
import { toast } from 'sonner'
import { api, ApiError, fetcher, keys, type ProfileResponse } from '@/lib/api'
import type { CartView, Order, ToolRun } from '@/lib/commerce/types'

export function useProfile() {
  return useSWR<ProfileResponse>(keys.profile, fetcher)
}

export function useCart(enabled = true) {
  return useSWR<CartView>(enabled ? keys.cart : null, fetcher)
}

export function useToolRuns() {
  return useSWR<{ runs: ToolRun[] }>(keys.toolRuns, fetcher, {
    refreshInterval: (data) => (data?.runs.some((r) => r.status === 'running') ? 1500 : 0),
  })
}

export function useOrders() {
  return useSWR<{ orders: Order[] }>(keys.orders, fetcher, { refreshInterval: 20000 })
}

export function useOrder(id: string) {
  return useSWR<{ order: Order }>(keys.order(id), fetcher, {
    refreshInterval: (data) =>
      data && (data.order.status === 'DELIVERED' || data.order.status === 'CANCELLED') ? 0 : 10000,
  })
}

/** Keeps cart, tool history and order previews in sync after any commerce change. */
export function useCommerceSync() {
  const { mutate } = useSWRConfig()
  return useCallback(
    (cart?: CartView) => {
      if (cart) mutate(keys.cart, cart, { revalidate: false })
      else mutate(keys.cart)
      mutate(keys.toolRuns)
    },
    [mutate],
  )
}

export function useCartMutation() {
  const sync = useCommerceSync()
  const [pendingId, setPendingId] = useState<string | null>(null)

  const update = useCallback(
    async (input: Parameters<typeof api.updateCart>[0], label?: string) => {
      setPendingId(input.menuItemId)
      try {
        const cart = await api.updateCart(input)
        sync(cart)
        if (label) toast.success(label)
        return cart
      } catch (e) {
        sync()
        if (e instanceof ApiError && e.code === 'DIFFERENT_RESTAURANT') {
          toast.error('Cart has dishes from another restaurant', {
            description: e.message,
            action: {
              label: 'Replace cart',
              onClick: () => void update({ ...input, replaceCart: true }, label),
            },
          })
        } else {
          toast.error(e instanceof ApiError ? e.message : 'Could not update cart')
        }
        return null
      } finally {
        setPendingId(null)
      }
    },
    [sync],
  )

  return { update, pendingId }
}
