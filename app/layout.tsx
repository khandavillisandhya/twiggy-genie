import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import { Inter, Tinos } from 'next/font/google'
import { Toaster } from 'sonner'
import { SiteHeader } from '@/components/site-header'
import './globals.css'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })
const tinos = Tinos({ subsets: ['latin'], weight: ['400', '700'], variable: '--font-tinos' })

export const metadata: Metadata = {
  title: 'Twiggy Genie — Order food by just asking',
  description:
    'Twiggy Genie is an AI food-ordering assistant. Discover restaurants, build your cart and order by chatting, with your diet and allergens always respected.',
  generator: 'v0.app',
}

export const viewport: Viewport = {
  themeColor: '#f5f1e8',
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${inter.variable} ${tinos.variable} bg-background`}>
      <body className="min-h-dvh antialiased">
        <SiteHeader />
        {children}
        <Toaster
          position="bottom-right"
          toastOptions={{
            classNames: {
              toast: '!bg-primary !text-primary-foreground !border-primary',
              description: '!text-primary-foreground/80',
              actionButton: '!bg-accent !text-accent-foreground',
            },
          }}
        />
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
