# `app/` Documentation

## Files

- `app/globals.css`
  - **Purpose:** Global stylesheet importing Tailwind CSS v4, `tw-animate-css`, `shadcn/tailwind.css`, and `overlayscrollbars/overlayscrollbars.css`. Defines `:root` (light) and `.dark` (dark) design tokens plus global detached thin pill-button scrollbar styles (`.os-theme-detached` and native fallback scrollbar rules excluding OverlayScrollbars and hidden-scrollbar elements), using `#000000` on light theme and `#ffffff` on dark theme with transparent track backgrounds.
  - **Creation / Updates:** Pre-existing project stylesheet; updated with OverlayScrollbars CSS import, theme scrollbar variables, `.os-theme-detached` styling, and global fallback scrollbar rules.

- `app/layout.tsx`
  - **Purpose:** Root App Router Server Component layout (`RootLayout`) exporting `metadata`, configuring `Outfit` and `Oxanium` fonts via `next/font/google`, setting `data-overlayscrollbars-initialize=""` on `<html>` and `<body>`, and rendering `<ThemeProvider>` with `<GlobalScrollbars />` and `{children}`.
  - **Creation / Updates:** Pre-existing root layout; updated to add `data-overlayscrollbars-initialize=""` attributes and mount `<GlobalScrollbars />`.

- `app/page.tsx`
  - **Purpose:** Client `Dashboard` page managing authentication, WebSocket live updates (`/api/events`), active Instagram account selection, sidebar navigation, and switching between `Queue`, `Composer`, `AudioLibrary`, and `Accounts`.
  - **Creation / Updates:** Pre-existing application entry page.

- `app/icon.tsx`
  - **Purpose:** Generates 16px, 32px, and 48px PNG app icons via `next/og` `ImageResponse`.
  - **Creation / Updates:** Pre-existing icon generator.

- `app/api/health/route.ts`
  - **Purpose:** Force-dynamic `GET` health check endpoint that queries `prisma.account.count()` and returns `{ ok: true }`.
  - **Creation / Updates:** Pre-existing health route.

- `app/api/internal/route.ts`
  - **Purpose:** Node.js runtime `POST` internal store bridge authenticated with `x-poster-token` for backend operations (`snapshot`, `connect`, `account`, `reconnect`, `asset`, `track`, `saveTrack`, `schedule`, `change`, `sweep`, `claim`, `report`).
  - **Creation / Updates:** Pre-existing internal API route.
