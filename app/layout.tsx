import type { Metadata } from "next"
import "./globals.css"
import { ThemeProvider } from "@/components/theme-provider"
import { GlobalScrollbars } from "@/components/global-scrollbars"
import { Outfit, Oxanium } from "next/font/google"
import { cn } from "@/lib/utils"

const oxaniumHeading = Oxanium({
  subsets: ["latin"],
  variable: "--font-heading",
})

const outfit = Outfit({ subsets: ["latin"], variable: "--font-sans" })

export const metadata: Metadata = {
  title: "Instagram Poster",
  description:
    "Schedule Instagram posts, Reels, and carousels from your local dashboard.",
}
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      data-overlayscrollbars-initialize=""
      className={cn("font-sans", outfit.variable, oxaniumHeading.variable)}
    >
      <body data-overlayscrollbars-initialize="" className="font-sans antialiased">
        <ThemeProvider>
          <GlobalScrollbars>{children}</GlobalScrollbars>
        </ThemeProvider>
      </body>
    </html>
  )
}
