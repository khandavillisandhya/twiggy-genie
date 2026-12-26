'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Menu, ShoppingCart, X } from 'lucide-react'
import { useCart } from '@/hooks/use-commerce'

export function HeaderCartLink() {
  const { data } = useCart()
  const count = data?.itemCount ?? 0
  return (
    <Link href="/cart" className="flex items-center gap-2 text-[15px] text-foreground" aria-label={`Cart, ${count} items`}>
      <ShoppingCart className="size-5" aria-hidden />
      <span className="hidden sm:inline">Cart</span>
      <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-xs font-medium text-accent-foreground">
        {count}
      </span>
    </Link>
  )
}

export function MobileNav({ items }: { items: { href: string; label: string }[] }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="lg:hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="mobile-nav"
        className="flex size-10 items-center justify-center rounded-md border border-primary text-primary"
      >
        {open ? <X className="size-5" /> : <Menu className="size-5" />}
        <span className="sr-only">{open ? 'Close menu' : 'Open menu'}</span>
      </button>
      {open && (
        <nav
          id="mobile-nav"
          aria-label="Mobile"
          className="absolute inset-x-0 top-20 flex flex-col border-b border-primary bg-secondary px-4 py-2"
        >
          {items.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              onClick={() => setOpen(false)}
              className="border-b border-primary/15 py-3 text-base text-foreground last:border-0"
            >
              {n.label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  )
}
