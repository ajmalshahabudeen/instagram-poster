"use client"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog"
import {
  Card,
  CardHeader,
  CardContent,
  CardTitle,
  CardDescription,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { api, Field, Notice, useAction } from "./shared"
import type { Account } from "@/lib/poster-types"

type Login = {
  state: string
  message: string
  accountId?: string
  ticket?: string
}
function DisconnectAccount({
  account,
  disabled,
  refresh,
}: {
  account: Account
  disabled: boolean
  refresh: () => void
}) {
  const [open, setOpen] = useState(false)
  const action = useAction()
  return (
    <AlertDialogTrigger
      isOpen={open}
      onOpenChange={(next) => {
        if (action.busy) return
        action.setError("")
        setOpen(next)
      }}
    >
      <Button
        variant="outline"
        size="sm"
        isDisabled={disabled}
        aria-label={`Disconnect @${account.username}`}
      >
        Disconnect
      </Button>
      <AlertDialog>
        <AlertDialogTitle>Disconnect @{account.username}?</AlertDialogTitle>
        <AlertDialogDescription>
          This removes this dashboard’s saved Instagram session. Scheduled posts
          will be held for review. Your media, saved audio, and publishing
          history stay available.
        </AlertDialogDescription>
        <Notice message={action.error} />
        <AlertDialogFooter>
          <AlertDialogCancel autoFocus isDisabled={action.busy}>
            Cancel
          </AlertDialogCancel>
          <Button
            variant="destructive"
            isDisabled={action.busy}
            onPress={() =>
              void action.run(async () => {
                await api(`accounts/${account.id}/disconnect`, {})
                setOpen(false)
                refresh()
              })
            }
          >
            {action.busy ? "Disconnecting…" : "Disconnect account"}
          </Button>
        </AlertDialogFooter>
      </AlertDialog>
    </AlertDialogTrigger>
  )
}
export function Accounts({
  accounts,
  onConnect,
  refresh,
}: {
  accounts: Account[]
  onConnect: (id: string) => void
  refresh: () => void
}) {
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [code, setCode] = useState("")
  const [expected, setExpected] = useState("")
  const [ticket, setTicket] = useState("")
  const [login, setLogin] = useState<Login>()
  const action = useAction()
  useEffect(() => {
    if (!ticket) return
    let active = true
    async function poll() {
      try {
        const next = await api<Login>("accounts/login/" + ticket)
        if (!active) return
        setLogin(next)
        if (["connected", "error"].includes(next.state)) {
          setTicket("")
          if (next.accountId) {
            setExpected("")
            setUsername("")
            onConnect(next.accountId)
          }
        }
      } catch (e) {
        if (active) {
          setLogin({ state: "error", message: (e as Error).message })
          setTicket("")
        }
      }
    }
    const timer = setInterval(poll, 900)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [ticket, onConnect])
  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>
            {expected ? "Reconnect account" : "Connect an account"}
          </CardTitle>
          <CardDescription>
            Sign in with your Instagram credentials.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              void action.run(async () => {
                if (ticket) {
                  await api("accounts/login/" + ticket, { code })
                  setCode("")
                  return
                }
                const res = await api<Login>("accounts/connect", {
                  username,
                  password,
                  accountId: expected || null,
                })
                setPassword("")
                setLogin(res)
                setTicket(res.ticket!)
              })
            }}
          >
            {!ticket && (
              <>
                <Field label="Instagram username">
                  <Input
                    autoComplete="username"
                    value={username}
                    required
                    onChange={(e) => setUsername(e.target.value)}
                  />
                </Field>
                <Field label="Instagram password">
                  <Input
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    required
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </Field>
              </>
            )}
            {login && (
              <p role="status" className="text-sm text-muted-foreground">
                {login.message}
              </p>
            )}
            {ticket && login?.state === "verification" && (
              <Field label="Verification code">
                <Input
                  value={code}
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  pattern="[0-9]{6,8}"
                  required
                  onChange={(e) => setCode(e.target.value)}
                />
              </Field>
            )}
            <Notice message={action.error} />
            <Button
              type="submit"
              isDisabled={
                action.busy || (!!ticket && login?.state !== "verification")
              }
            >
              {ticket
                ? login?.state === "verification"
                  ? "Verify code"
                  : "Connecting…"
                : "Connect account"}
            </Button>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Your accounts</CardTitle>
        </CardHeader>
        <CardContent>
          {!accounts.length && (
            <p className="text-sm text-muted-foreground">
              Your Instagram accounts will appear here after sign-in.
            </p>
          )}
          {accounts.map((a) => (
            <div
              key={a.id}
              className="flex flex-wrap items-center justify-between gap-2 border-b py-2 last:border-0"
            >
              <strong>@{a.username}</strong>
              <Badge variant="secondary">
                {a.status === "connected"
                  ? "Connected"
                  : a.status === "disconnected"
                    ? "Disconnected"
                    : "Reconnect needed"}
              </Badge>
              {a.status !== "disconnected" && (
                <DisconnectAccount
                  account={a}
                  disabled={!!ticket}
                  refresh={refresh}
                />
              )}
              {a.status !== "connected" && (
                <Button
                  variant="outline"
                  isDisabled={!!ticket}
                  onPress={() => {
                    setUsername(a.username)
                    setExpected(a.id)
                    setLogin(undefined)
                  }}
                >
                  Reconnect
                </Button>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}
