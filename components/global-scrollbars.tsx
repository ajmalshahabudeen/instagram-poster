"use client"

import { useEffect } from "react"
import {
  ClickScrollPlugin,
  OverlayScrollbars,
  type InitializationTarget,
  type PartialOptions,
} from "overlayscrollbars"

let pluginsRegistered = false

const DETACHED_SCROLLBAR_OPTIONS: PartialOptions = {
  overflow: {
    x: "scroll",
    y: "scroll",
  },
  scrollbars: {
    theme: "os-theme-detached",
    visibility: "auto",
    autoHide: "never",
    dragScroll: true,
    clickScroll: true,
  },
}

/**
 * Registers OverlayScrollbars plugins once and initializes a detached custom
 * scrollbar instance on the supplied target.
 */
export function mountDetachedScrollbars(target: InitializationTarget) {
  if (!pluginsRegistered) {
    OverlayScrollbars.plugin(ClickScrollPlugin)
    pluginsRegistered = true
  }

  return OverlayScrollbars(target, DETACHED_SCROLLBAR_OPTIONS)
}

/**
 * Initializes OverlayScrollbars on document.body so page scrollbars across the
 * application use the detached floating pill UI.
 */
export function GlobalScrollbars() {
  useEffect(() => {
    const instance = mountDetachedScrollbars(document.body)

    return () => {
      instance.destroy()
    }
  }, [])

  return null
}
