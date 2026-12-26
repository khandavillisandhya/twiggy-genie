import { Flame } from 'lucide-react'
import { cn } from '@/lib/utils'

const DIET_TEXT = { veg: 'Veg', egg: 'Contains egg', non_veg: 'Non-veg' } as const

export function DietMark({ diet, className }: { diet: 'veg' | 'egg' | 'non_veg'; className?: string }) {
  const veg = diet === 'veg'
  return (
    <span
      className={cn(
        'inline-flex size-4 shrink-0 items-center justify-center rounded-[3px] border-[1.5px]',
        veg ? 'border-primary' : 'border-destructive',
        className,
      )}
      title={DIET_TEXT[diet]}
    >
      <span className={cn('size-2 rounded-full', veg ? 'bg-primary' : 'bg-destructive')} />
      <span className="sr-only">{DIET_TEXT[diet]}</span>
    </span>
  )
}

export function SpiceMeter({ level }: { level: number }) {
  if (level === 0) return <span className="text-xs text-muted-foreground">Mild</span>
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`Spice level ${level} of 3`}>
      {[1, 2, 3].map((i) => (
        <Flame
          key={i}
          aria-hidden
          className={cn('size-3.5', i <= level ? 'fill-destructive text-destructive' : 'text-primary/25')}
        />
      ))}
    </span>
  )
}
