import Link from 'next/link'

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2" aria-label="Twiggy Genie home">
      <span className="flex h-9 items-center rounded border border-primary bg-accent px-1.5 font-serif text-2xl leading-none text-primary">
        tg
      </span>
      <span className="font-serif text-2xl text-primary md:text-[28px]">Twiggy Genie</span>
    </Link>
  )
}
