'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { api, ApiError } from '@/lib/api'
import { useCommerceSync } from '@/hooks/use-commerce'
import type { OrderPreview } from '@/lib/commerce/types'
import { CartPanel } from './cart-panel'
import { OrderPreviewCard } from './order-preview-card'

export function CheckoutFlow({ dense }: { dense?: boolean }) {
  const sync = useCommerceSync()
  const [preview, setPreview] = useState<OrderPreview | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function requestPreview() {
    setPending(true)
    setError(null)
    try {
      setPreview(await api.previewOrder())
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not prepare your order')
      setPreview(null)
    } finally {
      sync()
      setPending(false)
    }
  }

  if (preview) {
    return <OrderPreviewCard preview={preview} onEdit={() => setPreview(null)} onRefresh={requestPreview} />
  }

  return (
    <CartPanel
      dense={dense}
      footer={(cart) => (
        <div className="flex flex-col gap-2">
          {error && (
            <p role="alert" className="rounded-md bg-destructive/5 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}
          <button
            type="button"
            onClick={requestPreview}
            disabled={pending || !cart.restaurant?.isOpen}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-md bg-primary text-base text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
            Review order
          </button>
        </div>
      )}
    />
  )
}
