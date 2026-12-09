"use client"

import * as React from "react"
import { cn } from "cn"
import { mountDetachedScrollbars } from "@/components/global-scrollbars"

function ScrollArea({
  className,
  children,
  onScroll,
  ref,
  ...props
}: React.ComponentProps<"div">) {
  const hostRef = React.useRef<HTMLDivElement>(null)
  const viewportRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    const host = hostRef.current
    const viewport = viewportRef.current
    if (!host || !viewport) {
      return
    }

    const instance = mountDetachedScrollbars({
      target: host,
      elements: {
        padding: false,
        viewport,
        content: false,
      },
    })

    return () => {
      instance.destroy()
    }
  }, [])

  const setRefs = React.useCallback(
    (node: HTMLDivElement | null) => {
      hostRef.current = node
      if (typeof ref === "function") {
        ref(node)
      } else if (ref) {
        ref.current = node
      }
    },
    [ref]
  )

  return (
    <div
      ref={setRefs}
      data-slot="scroll-area"
      className={cn(
        "relative flex flex-col overflow-hidden outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-1",
        className
      )}
      {...props}
    >
      <div
        ref={viewportRef}
        data-overlayscrollbars-initialize=""
        onScroll={onScroll}
        className="size-full max-h-[inherit] flex-1 overflow-auto outline-none"
      >
        {children}
      </div>
    </div>
  )
}

export { ScrollArea }
