'use client'

import { useId, useState } from 'react'
import { ChevronDown, Loader2, RotateCw } from 'lucide-react'
import { useToolRuns } from '@/hooks/use-commerce'
import type { ToolRunStatus } from '@/lib/commerce/types'
import { timeLabel } from '@/lib/format'
import { cn } from '@/lib/utils'

export const HISTORY_TOOLS = [
  'search_restaurants',
  'get_menu',
  'add_to_cart',
  'view_cart',
  'preview_order',
  'place_order',
  'track_order',
  'cancel_order',
] as const

/** A run whose server row has not been written yet, e.g. a tool call still streaming in the chat. */
export type LiveToolRun = {
  id: string
  tool: string
  status: Extract<ToolRunStatus, 'pending' | 'running'>
  inputSummary: string
}

const STATUS_LABEL: Record<ToolRunStatus, string> = {
  pending: 'Pending',
  running: 'Running',
  completed: 'Completed',
  failed: 'Failed',
  awaiting_confirmation: 'Awaiting Confirmation',
}

const STATUS_STYLE: Record<ToolRunStatus, string> = {
  completed: 'bg-primary text-primary-foreground',
  failed: 'bg-destructive text-destructive-foreground',
  awaiting_confirmation: 'bg-accent text-accent-foreground',
  running: 'bg-secondary text-foreground',
  pending: 'border border-dashed border-primary/40 text-muted-foreground',
}

// A server row left in "running" this long means the request died mid-execution.
const STALE_RUNNING_MS = 2 * 60 * 1000

export function StatusPill({ status }: { status: ToolRunStatus }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium',
        STATUS_STYLE[status] ?? 'bg-secondary',
      )}
    >
      {status === 'running' && <Loader2 className="size-3 animate-spin" aria-hidden />}
      {STATUS_LABEL[status] ?? status}
    </span>
  )
}

function formatDuration(ms: number) {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`
}

type Row = {
  key: string
  tool: string
  status: ToolRunStatus
  inputSummary: string
  resultSummary: string | null
  error: string | null
  durationMs: number | null
  meta: string | null
}

export function ToolHistory({ defaultOpen = false, live = [] }: { defaultOpen?: boolean; live?: LiveToolRun[] }) {
  const [open, setOpen] = useState(defaultOpen)
  const panelId = useId()
  const { data, error, isLoading, isValidating, mutate } = useToolRuns()

  const persisted: Row[] = (data?.runs ?? []).map((r) => {
    const interrupted = r.status === 'running' && Date.now() - new Date(r.createdAt).getTime() > STALE_RUNNING_MS
    return {
      key: `db-${r.id}`,
      tool: r.tool,
      status: interrupted ? 'failed' : r.status,
      inputSummary: r.inputSummary,
      resultSummary: r.resultSummary,
      error: interrupted ? 'Execution was interrupted before it finished.' : r.error,
      durationMs: r.durationMs,
      meta: `${r.source === 'genie' ? 'via Genie' : 'via app'} · ${timeLabel(r.createdAt)}`,
    }
  })
  const pending: Row[] = live
    .filter((l) => (HISTORY_TOOLS as readonly string[]).includes(l.tool))
    .map((l) => ({
      key: `live-${l.id}`,
      tool: l.tool,
      status: l.status,
      inputSummary: l.inputSummary,
      resultSummary: null,
      error: null,
      durationMs: null,
      meta: 'via Genie · now',
    }))
  const rows = [...pending, ...persisted]
  const activeCount = rows.filter((r) => r.status === 'pending' || r.status === 'running').length

  return (
    <section aria-label="MCP tool execution history" className="rounded-xl border border-primary bg-background">
      <div className="flex items-center justify-between gap-2 px-4 py-3">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls={panelId}
          className="flex flex-1 items-center gap-2 text-left"
        >
          <ChevronDown className={cn('size-4 text-primary transition-transform', open && 'rotate-180')} aria-hidden />
          <span className="font-serif text-xl text-primary">Tool activity</span>
          <span className="text-xs text-muted-foreground">
            ({rows.length}
            {activeCount > 0 && `, ${activeCount} active`})
          </span>
        </button>
        <button
          type="button"
          onClick={() => mutate()}
          aria-label="Refresh tool activity"
          className="flex size-8 items-center justify-center rounded-md text-primary hover:bg-secondary"
        >
          <RotateCw className={cn('size-4', isValidating && 'animate-spin')} aria-hidden />
        </button>
      </div>
      {open && (
        <div id={panelId} className="max-h-[28rem] overflow-y-auto border-t border-primary/20">
          {error ? (
            <div role="alert" className="flex flex-col items-start gap-2 p-4 text-sm text-destructive">
              <p>Could not load tool activity: {error.message}</p>
              <button type="button" onClick={() => mutate()} className="underline underline-offset-4">
                Try again
              </button>
            </div>
          ) : isLoading ? (
            <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden /> Loading tool activity…
            </p>
          ) : rows.length === 0 ? (
            <p className="p-4 text-sm leading-relaxed text-muted-foreground">
              No tool calls yet. Searches, cart changes and orders appear here.
            </p>
          ) : (
            <ol className="flex flex-col divide-y divide-primary/10" aria-live="polite">
              {rows.map((r) => (
                <li key={r.key} className="flex flex-col gap-1 px-4 py-2.5 text-xs leading-relaxed">
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="font-mono text-[13px] font-medium text-primary">{r.tool}</code>
                    <StatusPill status={r.status} />
                    <span className="text-muted-foreground">
                      {r.meta}
                      {r.durationMs != null && ` · ${formatDuration(r.durationMs)}`}
                    </span>
                  </div>
                  <p className="text-muted-foreground">
                    <span className="text-foreground">Input:</span> {r.inputSummary}
                  </p>
                  {r.resultSummary && (
                    <p>
                      <span className="text-muted-foreground">Output:</span> {r.resultSummary}
                    </p>
                  )}
                  {r.error && (
                    <p className="rounded bg-destructive/5 px-2 py-1 text-destructive">
                      <span className="font-medium">Error:</span> {r.error}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </section>
  )
}
