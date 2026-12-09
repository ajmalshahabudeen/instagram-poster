# `components/` Documentation

## Files & Subfolders

- `components/global-scrollbars.tsx`
  - **Purpose:** Client module that registers `OverlayScrollbars`' `ClickScrollPlugin` once, exports `mountDetachedScrollbars` with the shared `os-theme-detached` configuration (`visibility: "auto"`, `autoHide: "never"`, `dragScroll: true`, `clickScroll: true`), and exports `<GlobalScrollbars />` to initialize OverlayScrollbars on `document.body`.
  - **Creation / Updates:** Created to provide global OverlayScrollbars initialization and a shared mounting helper for `ScrollArea`.

- `components/theme-provider.tsx`
  - **Purpose:** Client `ThemeProvider` wrapping `next-themes` (`attribute="class"`, `defaultTheme="system"`, `enableSystem`) and registering the `d` keyboard shortcut (`ThemeHotkey`) to toggle between light and dark themes.
  - **Creation / Updates:** Pre-existing theme provider.

- `components/poster/`
  - **Purpose:** Feature UI modules (`accounts.tsx`, `audio.tsx`, `compose.tsx`, `queue.tsx`, `shared.tsx`) implementing Instagram account connection, audio search/bookmarking, batch composition, and queue management.
  - **Creation / Updates:** Pre-existing feature components.

- `components/ui/`
  - **Purpose:** Reusable UI component primitives (see `components/ui/docs.md`).
  - **Creation / Updates:** Pre-existing shadcn component collection, with `scroll-area.tsx` updated for `OverlayScrollbars`.
