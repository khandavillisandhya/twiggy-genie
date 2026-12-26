export function PageHero({
  title,
  subtitle,
  children,
  compact,
}: {
  title: string
  subtitle?: string
  children?: React.ReactNode
  compact?: boolean
}) {
  return (
    <section
      className={`mt-8 flex flex-col items-center justify-center gap-4 rounded-xl bg-accent px-6 text-center ${
        compact ? 'py-10 md:py-12' : 'py-14 md:py-20'
      }`}
    >
      <h1 className="font-serif text-5xl leading-none text-primary text-balance md:text-7xl">{title}</h1>
      {subtitle && <p className="max-w-2xl text-pretty text-base leading-relaxed text-foreground">{subtitle}</p>}
      {children}
    </section>
  )
}
