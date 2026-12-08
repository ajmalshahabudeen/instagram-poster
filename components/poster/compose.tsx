"use client"
import { useState } from "react"
import { FiArrowUp, FiArrowDown, FiX } from "react-icons/fi"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { NativeSelect } from "@/components/ui/native-select"
import { Progress } from "@/components/ui/progress"
import type { Account, Asset, Draft, Format, Track } from "@/lib/poster-types"
import {
  api,
  Field,
  instant,
  localInput,
  Notice,
  Thumb,
  useAction,
} from "./shared"
import { MusicSearch } from "./audio"

function upload(accountId: string, file: File, progress: (n: number) => void) {
  return new Promise<Asset>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const uploadId = crypto.randomUUID()
    let serverProgress = false
    function received(event: Event) {
      const message = (event as CustomEvent).detail
      if (message.uploadId === uploadId) {
        serverProgress = true
        progress(message.percent)
      }
    }
    xhr.open("POST", "/api/media?accountId=" + accountId)
    xhr.setRequestHeader("X-Upload-Id", uploadId)
    xhr.setRequestHeader("X-Poster-Request", "1")
    xhr.responseType = "json"
    xhr.upload.onprogress = (e) => {
      if (!serverProgress && e.lengthComputable) progress(Math.round((e.loaded * 100) / e.total))
    }
    xhr.onload = () =>
      xhr.status === 200
        ? resolve(xhr.response)
        : reject(
            new Error(
              xhr.response?.detail || "Upload failed. Try the file again."
            )
          )
    xhr.onerror = () => reject(new Error("Connection lost during upload."))
    const body = new FormData()
    body.append("file", file)
    window.addEventListener("poster:upload", received)
    xhr.onloadend = () => window.removeEventListener("poster:upload", received)
    xhr.send(body)
  })
}
export function Composer({
  account,
  tracks,
  onDone,
}: {
  account: Account
  tracks: Track[]
  onDone: () => void
}) {
  const [assets, setAssets] = useState<Asset[]>([])
  const [format, setFormat] = useState<Format>("feed")
  const [caption, setCaption] = useState("")
  const [audio, setAudio] = useState("")
  const [extra, setExtra] = useState<Track[]>([])
  const [search, setSearch] = useState(false)
  const [when, setWhen] = useState("now")
  const [start, setStart] = useState(() => localInput(Date.now() + 3600000))
  const [gap, setGap] = useState(60)
  const [rows, setRows] = useState<Draft[]>([])
  const [batchId, setBatchId] = useState("")
  const [fileStatus, setFileStatus] = useState("")
  const [pct, setPct] = useState(0)
  const action = useAction()
  const available = [
    ...tracks,
    ...extra.filter((t) => !tracks.some((s) => t.id === s.id)),
  ]
  function preview() {
    if (!assets.length) throw new Error("Add at least one file.")
    if (format === "carousel" && (assets.length < 2 || assets.length > 10))
      throw new Error("Select 2–10 files for a carousel.")
    if (audio === "random" && !tracks.length)
      throw new Error("Save a track in Audio first.")
    if (
      when === "later" &&
      (!start || Date.parse(instant(start)) <= Date.now())
    )
      throw new Error("Choose a future start time.")
    const groups = format === "carousel" ? [assets] : assets.map((a) => [a])
    const base = when === "now" ? Date.now() : Date.parse(instant(start))
    setRows(
      groups.map((group, i) => ({
        format,
        caption,
        assets: group.map((a) => a.id),
        trackId:
          format === "feed" && group[0].kind === "video"
            ? null
            : audio === "random"
              ? tracks[Math.floor(Math.random() * tracks.length)].id
              : audio || null,
        due: new Date(
          base + (when === "later" ? i * gap * 60000 : 0)
        ).toISOString(),
      }))
    )
    setBatchId(crypto.randomUUID())
  }
  function edit(i: number, patch: Partial<Draft>) {
    setRows((old) => old.map((r, j) => (j === i ? { ...r, ...patch } : r)))
    setBatchId(crypto.randomUUID())
  }
  function move(i: number, delta: number) {
    setAssets((old) => {
      const next = [...old]
      ;[next[i], next[i + delta]] = [next[i + delta], next[i]]
      return next
    })
  }
  if (rows.length)
    return (
      <div className="grid gap-4">
        <div>
          <h2 className="text-lg font-semibold">Review batch</h2>
          <p className="text-sm text-muted-foreground">
            {rows.length} {rows.length === 1 ? "post" : "posts"} for @
            {account.username} · Asia/Kolkata
          </p>
        </div>
        {rows.map((row, i) => {
          const files = row.assets.map((id) => assets.find((a) => a.id === id)!)
          const embedded = row.format === "feed" && files[0].kind === "video"
          return (
            <Card key={files[0].id}>
              <CardHeader>
                <CardTitle>
                  {row.format === "carousel" ? "Carousel" : files[0].name}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap gap-2">
                  {files.map((a) => (
                    <Thumb key={a.id} asset={a} />
                  ))}
                </div>
                <Field label="Caption">
                  <Textarea
                    maxLength={2200}
                    value={row.caption}
                    onChange={(e) => edit(i, { caption: e.target.value })}
                  />
                </Field>
                {row.format !== "carousel" && (
                  <Field label="Format">
                    <NativeSelect
                      value={row.format}
                      onChange={(e) => {
                        const type = e.target.value as Format
                        edit(i, {
                          format: type,
                          trackId:
                            type === "feed" && files[0].kind === "video"
                              ? null
                              : row.trackId,
                        })
                      }}
                    >
                      <option value="feed">Feed post</option>
                      <option value="reel">Reel</option>
                    </NativeSelect>
                  </Field>
                )}
                {embedded ? (
                  <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                    This video uses embedded audio.
                    <Button
                      variant="outline"
                      onPress={() => edit(i, { format: "reel" })}
                    >
                      Switch to Reel
                    </Button>
                  </div>
                ) : (
                  <Field label="Audio">
                    <NativeSelect
                      value={row.trackId || ""}
                      onChange={(e) =>
                        edit(i, { trackId: e.target.value || null })
                      }
                    >
                      <option value="">Original audio</option>
                      {available.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title} · {t.artist}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>
                )}
                {when === "later" ? (
                  <Field label="Publish at · Asia/Kolkata">
                    <Input
                      type="datetime-local"
                      value={row.due ? localInput(row.due) : ""}
                      onChange={(e) =>
                        edit(i, {
                          due: e.target.value ? instant(e.target.value) : "",
                        })
                      }
                    />
                  </Field>
                ) : (
                  <p className="text-sm">Publish now</p>
                )}
              </CardContent>
            </Card>
          )
        })}
        <Notice message={action.error} />
        <div className="flex flex-wrap justify-between gap-3">
          <Button
            variant="outline"
            isDisabled={action.busy}
            onPress={() => setRows([])}
          >
            Back
          </Button>
          <Button
            isDisabled={action.busy}
            onPress={() =>
              void action.run(async () => {
                if (
                  when === "later" &&
                  rows.some((r) => !r.due || Date.parse(r.due) <= Date.now())
                )
                  throw new Error("Choose a future time for every post.")
                await api("batches", {
                  accountId: account.id,
                  batchId,
                  rows:
                    when === "now"
                      ? rows.map((r) => ({
                          ...r,
                          due: new Date().toISOString(),
                        }))
                      : rows,
                })
                onDone()
              })
            }
          >
            {when === "now" ? "Publish now" : "Schedule batch"}
          </Button>
        </div>
      </div>
    )
  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Media</CardTitle>
          <CardDescription>
            Choose images and videos in publishing order.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Field label="Add files">
            <Input
              type="file"
              multiple
              accept=".jpg,.jpeg,.png,.webp,.mp4,.mov,.m4v"
              disabled={action.busy}
              onChange={(e) => {
                const files = Array.from(e.target.files || [])
                e.target.value = ""
                void action.run(async () => {
                  try {
                    if (files.length + assets.length > 100)
                      throw new Error("A batch supports up to 100 files.")
                    for (const file of files) {
                      setPct(0)
                      setFileStatus(file.name)
                      const asset = await upload(account.id, file, setPct)
                      setAssets((old) => [...old, asset])
                    }
                  } finally {
                    setFileStatus("")
                  }
                })
              }}
            />
          </Field>
          {fileStatus && (
            <div role="status" className="grid gap-2 text-sm">
              {pct === 100 ? "Preparing" : "Uploading"} {fileStatus}
              <Progress aria-label="Upload progress" value={pct} />
            </div>
          )}
          {assets.map((a, i) => (
            <div key={a.id} className="flex items-center gap-2">
              <Thumb asset={a} />
              <span className="min-w-0 flex-1 truncate text-sm">{a.name}</span>
              <Button
                variant="ghost"
                size="icon"
                aria-label={"Move up " + a.name}
                isDisabled={i === 0}
                onPress={() => move(i, -1)}
              >
                <FiArrowUp />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={"Move down " + a.name}
                isDisabled={i === assets.length - 1}
                onPress={() => move(i, 1)}
              >
                <FiArrowDown />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={"Remove " + a.name}
                onPress={() =>
                  setAssets((old) => old.filter((item) => item.id !== a.id))
                }
              >
                <FiX />
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Post settings</CardTitle>
        </CardHeader>
        <CardContent>
          <Field label="Publish as">
            <NativeSelect
              value={format}
              onChange={(e) => setFormat(e.target.value as Format)}
            >
              <option value="feed">Separate feed posts</option>
              <option value="reel">Separate Reels</option>
              <option value="carousel">One feed carousel</option>
            </NativeSelect>
          </Field>
          <Field label="Batch caption">
            <Textarea
              maxLength={2200}
              placeholder="Write a caption…"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
            />
          </Field>
          <Field label="Audio">
            <NativeSelect
              value={audio}
              onChange={(e) => setAudio(e.target.value)}
            >
              <option value="">Original audio</option>
              <option value="random" disabled={!tracks.length}>
                Random saved track per post
              </option>
              {available.map((t) => (
                <option value={t.id} key={t.id}>
                  {t.title} · {t.artist}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Button
            variant="outline"
            className="self-start"
            onPress={() => setSearch(!search)}
          >
            {search ? "Close music search" : "Find Instagram music"}
          </Button>
          {search && (
            <MusicSearch
              accountId={account.id}
              tracks={tracks}
              onPick={(t) => {
                setExtra((list) => [...list.filter((x) => x.id !== t.id), t])
                setAudio(t.id)
                setSearch(false)
              }}
            />
          )}
          {format === "feed" && assets.some((a) => a.kind === "video") && (
            <p className="text-sm text-muted-foreground">
              Feed videos use embedded audio. Choose Reel in the preview to add
              a track.
            </p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Schedule</CardTitle>
        </CardHeader>
        <CardContent>
          <Field label="Timing">
            <NativeSelect
              value={when}
              onChange={(e) => setWhen(e.target.value)}
            >
              <option value="now">Post now</option>
              <option value="later">Schedule for later</option>
            </NativeSelect>
          </Field>
          {when === "later" && (
            <>
              <Field label="First post · Asia/Kolkata">
                <Input
                  type="datetime-local"
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
              </Field>
              {format !== "carousel" && (
                <Field label="Interval in minutes">
                  <Input
                    type="number"
                    min={1}
                    max={525600}
                    value={gap}
                    onChange={(e) =>
                      setGap(
                        Math.min(525600, Math.max(1, Number(e.target.value)))
                      )
                    }
                  />
                </Field>
              )}
            </>
          )}
        </CardContent>
      </Card>
      <Notice message={action.error} />
      <Button
        className="justify-self-end"
        isDisabled={action.busy || !assets.length}
        onPress={() => void action.run(async () => preview())}
      >
        Review batch
      </Button>
    </div>
  )
}
