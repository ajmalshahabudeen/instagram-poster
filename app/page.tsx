"use client"
import { useCallback, useEffect, useRef, useState } from "react"
import {
  FiCalendar,
  FiEdit3,
  FiInstagram,
  FiLogOut,
  FiMusic,
  FiUsers,
} from "react-icons/fi"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar"
import { Accounts } from "@/components/poster/accounts"
import { AudioLibrary } from "@/components/poster/audio"
import { Composer } from "@/components/poster/compose"
import { Queue } from "@/components/poster/queue"
import {
  api,
  ApiError,
  Blank,
  Field,
  Notice,
  useAction,
} from "@/components/poster/shared"
import type { Snapshot } from "@/lib/poster-types"

const pages = {
  Queue: FiCalendar,
  Compose: FiEdit3,
  Audio: FiMusic,
  Accounts: FiUsers,
}
type Page = keyof typeof pages
const titles = {
  Queue: "Publishing queue",
  Compose: "Compose a post",
  Audio: "Audio library",
  Accounts: "Instagram accounts",
}
function Navigation({
  page,
  go,
  logout,
}: {
  page: Page
  go: (p: Page) => void
  logout: () => void
}) {
  const { setOpenMobile } = useSidebar()
  return (
    <Sidebar>
      <SidebarHeader className="px-4 py-5">
        <div className="flex items-center gap-2 font-semibold">
          <FiInstagram className="size-5" />
          Instagram Poster
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarMenu>
            {(Object.keys(pages) as Page[]).map((name) => {
              const Icon = pages[name]
              return (
                <SidebarMenuItem key={name}>
                  <SidebarMenuButton
                    isActive={page === name}
                    onPress={() => {
                      go(name)
                      setOpenMobile(false)
                    }}
                  >
                    <Icon />
                    {name}
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )
            })}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <Button variant="ghost" className="justify-start" onPress={logout}>
          <FiLogOut />
          Sign out
        </Button>
      </SidebarFooter>
    </Sidebar>
  )
}
export default function Dashboard() {
  const [auth, setAuth] = useState<"loading" | "in" | "out">("loading")
  const [data, setData] = useState<Snapshot>({
    accounts: [],
    tracks: [],
    posts: [],
  })
  const [accountId, setAccount] = useState("")
  const [page, setPage] = useState<Page>("Queue")
  const [password, setPassword] = useState("")
  const [online, setOnline] = useState(false)
  const [fault, setFault] = useState("")
  const [revision, setRevision] = useState(0)
  const lastRequest = useRef(0)
  const action = useAction()
  const refresh = useCallback(() => setRevision((n) => n + 1), [])
  const go = useCallback((p: Page) => {
    setPage(p)
    window.scrollTo(0, 0)
  }, [])
  const connected = useCallback(
    (id: string) => {
      setAccount(id)
      refresh()
    },
    [refresh]
  )
  useEffect(() => {
    let active = true
    const seq = ++lastRequest.current
    api<Snapshot>("state?accountId=" + encodeURIComponent(accountId))
      .then((s) => {
        if (!active || lastRequest.current !== seq) return
        setFault("")
        setAuth("in")
        setData(s)
        if (!accountId && s.accounts.length) setAccount(s.accounts[0].id)
      })
      .catch((e) => {
        if (active) {
          if (e instanceof ApiError && e.status === 401) setAuth("out")
          else setFault(e.message)
        }
      })
    return () => {
      active = false
    }
  }, [accountId, revision])
  useEffect(() => {
    const expire = () => setAuth("out")
    window.addEventListener("poster:expired", expire)
    return () => window.removeEventListener("poster:expired", expire)
  }, [])
  useEffect(() => {
    if (auth !== "in") return
    let active = true,
      socket: WebSocket,
      retry: ReturnType<typeof setTimeout>
    function connect() {
      socket = new WebSocket(
        (location.protocol === "https:" ? "wss://" : "ws://") +
          location.host +
          "/api/events"
      )
      socket.onopen = () => {
        if (active) {
          setOnline(true)
          refresh()
        }
      }
      socket.onmessage = (e) => {
        if (!active) return
        const message = JSON.parse(e.data)
        if (message.event === "refresh") refresh()
        if (message.event === "upload")
          window.dispatchEvent(new CustomEvent("poster:upload", { detail: message }))
      }
      socket.onclose = () => {
        if (active) {
          setOnline(false)
          refresh()
          retry = setTimeout(connect, 2500)
        }
      }
    }
    connect()
    const poll = setInterval(refresh, 30000)
    return () => {
      active = false
      clearInterval(poll)
      clearTimeout(retry)
      socket.close()
    }
  }, [auth, refresh])
  if (auth === "loading")
    return (
      <main className="grid min-h-svh place-items-center p-6">
        {fault ? (
          <div className="grid gap-3">
            <Notice message={fault} />
            <Button onPress={refresh}>Retry</Button>
          </div>
        ) : (
          <p role="status">Opening dashboard…</p>
        )}
      </main>
    )
  if (auth === "out")
    return (
      <main className="grid min-h-svh place-items-center bg-muted/30 p-5">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <FiInstagram className="mb-3 size-7" />
            <CardTitle className="text-2xl">Instagram Poster</CardTitle>
            <CardDescription>
              Sign in to manage your publishing queue.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              className="grid gap-4"
              onSubmit={(e) => {
                e.preventDefault()
                void action.run(async () => {
                  await api("login", { password })
                  setPassword("")
                  refresh()
                })
              }}
            >
              <Field label="Dashboard password">
                <Input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </Field>
              <Notice message={action.error} />
              <Button type="submit" isDisabled={action.busy}>
                Sign in
              </Button>
            </form>
          </CardContent>
        </Card>
      </main>
    )
  const account = data.accounts.find((a) => a.id === accountId)
  return (
    <SidebarProvider>
      <Navigation
        page={page}
        go={go}
        logout={() =>
          void action.run(async () => {
            await api("logout", {})
            setAuth("out")
            setAccount("")
            setData({ accounts: [], tracks: [], posts: [] })
            go("Queue")
          })
        }
      />
      <SidebarInset className="min-w-0">
        <header className="flex min-h-16 items-center gap-3 border-b px-4 md:px-8">
          <SidebarTrigger aria-label="Open navigation" />
          <span className="text-sm font-medium md:hidden">
            Instagram Poster
          </span>
          <div className="ml-auto flex items-center gap-3">
            <Badge variant="outline" className="hidden sm:inline-flex">
              {online ? "Live updates" : "Reconnecting"}
            </Badge>
            {!!data.accounts.length && (
              <NativeSelect
                aria-label="Active Instagram account"
                className="max-w-40"
                value={accountId}
                onChange={(e) => {
                  setData((old) => ({ ...old, posts: [], tracks: [] }))
                  setAccount(e.target.value)
                }}
              >
                {data.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    @{a.username}
                  </option>
                ))}
              </NativeSelect>
            )}
          </div>
        </header>
        <main className="mx-auto grid w-full max-w-5xl gap-5 p-4 pb-16 md:gap-7 md:p-8">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">
              {titles[page]}
            </h1>
            {account && page !== "Accounts" && (
              <p className="mt-1 text-sm text-muted-foreground">
                @{account.username}
              </p>
            )}
          </div>
          <Notice message={fault || action.error} />
          {account?.status === "reconnect" && page !== "Accounts" && (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              Publishing is paused for this account.
              <Button variant="outline" onPress={() => go("Accounts")}>
                Reconnect account
              </Button>
            </div>
          )}
          {page === "Accounts" ? (
            <Accounts accounts={data.accounts} onConnect={connected} />
          ) : !account ? (
            <Blank
              title="Connect your first account"
              icon={<FiInstagram />}
              action={
                <Button onPress={() => go("Accounts")}>
                  Connect Instagram
                </Button>
              }
            >
              Add an Instagram account to queue posts and find music.
            </Blank>
          ) : page === "Compose" ? (
            <Composer
              key={account.id}
              account={account}
              tracks={data.tracks}
              onDone={() => {
                refresh()
                go("Queue")
              }}
            />
          ) : page === "Audio" ? (
            <AudioLibrary
              key={account.id}
              accountId={account.id}
              tracks={data.tracks}
              refresh={refresh}
            />
          ) : (
            <Queue
              key={account.id}
              accountId={account.id}
              posts={data.posts}
              refresh={refresh}
              compose={() => go("Compose")}
            />
          )}
        </main>
      </SidebarInset>
    </SidebarProvider>
  )
}
