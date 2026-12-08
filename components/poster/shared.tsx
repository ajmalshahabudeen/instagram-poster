"use client"
import Image from "next/image"
import { cloneElement, useId, useState, type ReactElement } from "react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Label } from "@/components/ui/label"
import type { Asset } from "@/lib/poster-types"

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message)
  }
}
export async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(
    "/api/" + path,
    body === undefined
      ? { cache: "no-store" }
      : {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Poster-Request": "1",
          },
          body: JSON.stringify(body),
        }
  )
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    if (response.status === 401 && path !== "login")
      window.dispatchEvent(new Event("poster:expired"))
    throw new ApiError(
      response.status,
      data.detail || "Request failed. Try again."
    )
  }
  return response.json()
}
export function useAction() {
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  async function run(fn: () => Promise<void>) {
    setBusy(true)
    setError("")
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Try again.")
    } finally {
      setBusy(false)
    }
  }
  return { error, busy, run, setError }
}
export function Notice({ message }: { message: string }) {
  return message ? (
    <Alert role="alert">
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  ) : null
}
export function Field({
  label,
  children,
}: {
  label: string
  children: ReactElement<{ id?: string }>
}) {
  const id = useId()
  return (
    <div className="grid min-w-0 gap-2">
      <Label htmlFor={id}>{label}</Label>
      {cloneElement(children, { id })}
    </div>
  )
}
export function Blank({
  title,
  children,
  action,
  icon,
}: {
  title: string
  children: React.ReactNode
  action?: React.ReactNode
  icon?: React.ReactNode
}) {
  return (
    <Empty className="border py-14">
      <EmptyHeader>
        {icon && <EmptyMedia variant="icon">{icon}</EmptyMedia>}
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{children}</EmptyDescription>
      </EmptyHeader>
      {action}
    </Empty>
  )
}
export function Thumb({ asset }: { asset: Asset }) {
  return (
    <Image
      unoptimized
      src={"/api/media/" + asset.id + "/thumb"}
      width={56}
      height={56}
      alt={asset.name}
      className="size-12 shrink-0 rounded-md bg-muted object-cover"
    />
  )
}
export const zone = "Asia/Kolkata"
export function localInput(time: number | string) {
  return new Date(new Date(time).getTime() + 330 * 60000)
    .toISOString()
    .slice(0, 16)
}
export function instant(input: string) {
  return new Date(input + ":00+05:30").toISOString()
}
export function displayTime(value: string) {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: zone,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value))
}
