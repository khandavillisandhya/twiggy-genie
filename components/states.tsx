import { AlertTriangle, RotateCw } from 'lucide-react'

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-primary/40 px-6 py-14 text-center">
      <p className="font-serif text-3xl text-primary">{title}</p>
      {body && <p className="max-w-md text-pretty text-sm leading-relaxed text-muted-foreground">{body}</p>}
      {action}
    </div>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/5 px-6 py-10 text-center">
      <AlertTriangle className="size-6 text-destructive" aria-hidden />
      <p className="text-sm text-destructive">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex h-10 items-center gap-2 rounded-md border border-primary px-4 text-sm text-primary hover:bg-secondary"
        >
          <RotateCw className="size-4" aria-hidden />
          Try again
        </button>
      )}
    </div>
  )
}
