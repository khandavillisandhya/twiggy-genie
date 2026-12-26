'use client'

import { useState } from 'react'
import { api, ApiError } from '@/lib/api'
import { useCommerceSync } from '@/hooks/use-commerce'
import type { OrderPreview } from '@/lib/commerce/types'
import { OrderPreviewCard } from './order-preview-card'

/**
 * Renders the preview returned by Genie's preview_order tool call. The
 * confirmation ID shown and submitted is exactly the one the backend issued.
 */
export function ChatOrderPreview({ initial }: { initial: OrderPreview }) {
  const sync = useCommerceSync()
  const [preview, setPreview] = useState(initial)
  const [dismissed, setDismissed] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function refresh() {
    setError(null)
    try {
      setPreview(await api.previewOrder())
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not refresh the preview')
    } finally {
      sync()
    }
  }

  if (dismissed) {
    return (
      <p className="rounded-md border border-dashed border-primary/40 px-3 py-2 text-xs text-muted-foreground">
        Preview closed. Edit your cart, then ask Genie or use the cart panel to review the order again.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <OrderPreviewCard
        preview={preview}
        onEdit={() => setDismissed(true)}
        onRefresh={refresh}
        onConfirm={api.confirmGenieOrder}
      />
      {error && (
        <p role="alert" className="rounded-md bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
