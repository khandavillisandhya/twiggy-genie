import Image from 'next/image'

export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto grid max-w-7xl gap-10 px-4 py-10 md:px-8 lg:grid-cols-2 lg:py-16">
      <section className="flex flex-col justify-center gap-8">
        <div className="flex flex-col gap-3">
          <h1 className="font-serif text-5xl leading-none text-primary text-balance md:text-7xl">{title}</h1>
          <p className="text-pretty text-base leading-relaxed text-foreground">{subtitle}</p>
        </div>
        <div className="max-w-md">{children}</div>
      </section>
      <div className="relative hidden lg:block">
        <div className="relative mx-auto aspect-[4/5] w-full max-w-md overflow-hidden rounded-t-full border-2 border-accent">
          <Image src="/images/hero-thali.jpg" alt="A vegetarian thali with dal, paneer, rice and rotis" fill className="object-cover" priority />
        </div>
      </div>
    </main>
  )
}
