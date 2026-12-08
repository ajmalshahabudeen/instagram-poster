"use client"
import { useState } from "react"
import { FiCalendar } from "react-icons/fi"
import { Badge } from "@/components/ui/badge"
import { Button, LinkButton } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { NativeSelect } from "@/components/ui/native-select"
import {
  Table,
  TableHeader,
  TableHead,
  TableRow,
  TableBody,
  TableCell,
} from "@/components/ui/table"
import {
  api,
  Blank,
  displayTime,
  Field,
  instant,
  localInput,
  Notice,
  Thumb,
  useAction,
} from "./shared"
import type { Post } from "@/lib/poster-types"

const labels: Record<string, string> = {
  scheduled: "Scheduled",
  preparing: "Preparing media",
  publishing: "Publishing",
  published: "Published",
  held: "Needs review",
  uncertain: "Check Instagram",
  failed: "Failed",
  cancelled: "Cancelled",
}
const editable = ["scheduled", "held", "failed", "uncertain"]
export function Queue({
  accountId,
  posts,
  refresh,
  compose,
}: {
  accountId: string
  posts: Post[]
  refresh: () => void
  compose: () => void
}) {
  const [filter, setFilter] = useState("all")
  const [selected, setSelected] = useState<string[]>([])
  const [editor, setEditor] = useState(false)
  const [due, setDue] = useState("")
  const [gap, setGap] = useState(60)
  const [caption, setCaption] = useState("")
  const [reviewed, setReviewed] = useState(false)
  const action = useAction()
  const visible = posts.filter(
    (p) =>
      filter === "all" ||
      (filter === "review"
        ? ["held", "failed", "uncertain"].includes(p.status)
        : p.status === filter)
  )
  const picked = visible.filter(
    (p) => selected.includes(p.id) && editable.includes(p.status)
  )
  const uncertain = picked.some((p) => p.status === "uncertain")
  function select(ids: string[]) {
    setSelected(ids)
    setEditor(false)
    setReviewed(false)
  }
  async function apply(kind: "schedule" | "cancel", now = false, clock = new Date()) {
    if (
      kind === "schedule" &&
      !now &&
      (!due || Date.parse(instant(due)) <= clock.getTime())
    )
      throw new Error("Choose a future time.")
    await api("queue", {
      accountId,
      ids: picked.map((p) => p.id),
      action: kind,
      due:
        kind === "cancel"
          ? undefined
          : now
            ? clock.toISOString()
            : instant(due),
      interval: now ? 0 : gap,
      reviewed,
      caption: editor && picked.length === 1 ? caption : undefined,
    })
    select([])
    refresh()
  }
  function toggle(p: Post) {
    return (
      <Checkbox
        aria-label={"Select " + p.items[0].asset.name}
        isDisabled={!editable.includes(p.status)}
        isSelected={selected.includes(p.id)}
        onChange={(on) =>
          select(
            on ? [...selected, p.id] : selected.filter((id) => id !== p.id)
          )
        }
      />
    )
  }
  function summary(p: Post) {
    return (
      <div className="flex min-w-0 items-center gap-3">
        <Thumb asset={p.items[0].asset} />
        <div className="min-w-0">
          <p className="max-w-64 truncate font-medium">
            {p.caption || p.items[0].asset.name}
          </p>
          <p className="text-xs text-muted-foreground">
            {p.format === "carousel"
              ? "Carousel · " + p.items.length + " files"
              : p.format === "reel"
                ? "Reel"
                : "Feed post"}
            {p.track && " · " + p.track.title}
          </p>
        </div>
      </div>
    )
  }
  function status(p: Post) {
    return (
      <div className="grid justify-items-start gap-1">
        <Badge variant={p.status === "published" ? "default" : "secondary"}>
          {labels[p.status] ?? p.status}
        </Badge>
        {p.reason && (
          <p className="max-w-xs text-xs whitespace-normal text-muted-foreground">
            {p.reason}
          </p>
        )}
        {p.permalink && (
          <LinkButton
            variant="link"
            size="sm"
            href={p.permalink}
            target="_blank"
            rel="noreferrer"
          >
            View on Instagram
          </LinkButton>
        )}
      </div>
    )
  }
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <NativeSelect
          aria-label="Queue filter"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value)
            select([])
          }}
        >
          {[
            ["all", "All posts"],
            ["scheduled", "Scheduled"],
            ["review", "Needs review"],
            ["published", "Published"],
            ["cancelled", "Cancelled"],
          ].map(([v, t]) => (
            <option key={v} value={v}>
              {t}
            </option>
          ))}
        </NativeSelect>
        <Button onPress={compose}>Compose post</Button>
      </div>
      {!!visible.filter((p) => editable.includes(p.status)).length && (
        <Button
          variant="ghost"
          size="sm"
          className="justify-self-start"
          onPress={() =>
            select(
              picked.length
                ? []
                : visible
                    .filter((p) => editable.includes(p.status))
                    .slice(0, 100)
                    .map((p) => p.id)
            )
          }
        >
          {picked.length ? "Clear selection" : "Select editable posts"}
        </Button>
      )}
      {!!picked.length && (
        <Card>
          <CardContent>
            <p className="font-medium">{picked.length} selected</p>
            {uncertain && (
              <label className="flex items-center gap-3 text-sm">
                <Checkbox
                  aria-label="I checked Instagram"
                  isSelected={reviewed}
                  onChange={setReviewed}
                />
                I checked Instagram for these posts.
              </label>
            )}
            {editor && (
              <>
                <Field label="Publish at · Asia/Kolkata">
                  <Input
                    type="datetime-local"
                    value={due}
                    onChange={(e) => setDue(e.target.value)}
                  />
                </Field>
                {picked.length === 1 ? (
                  <Field label="Caption">
                    <Textarea
                      maxLength={2200}
                      value={caption}
                      onChange={(e) => setCaption(e.target.value)}
                    />
                  </Field>
                ) : (
                  <Field label="Interval in minutes">
                    <Input
                      type="number"
                      min={0}
                      value={gap}
                      onChange={(e) =>
                        setGap(Math.max(0, Number(e.target.value)))
                      }
                    />
                  </Field>
                )}
              </>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                isDisabled={action.busy || (uncertain && !reviewed)}
                onPress={() => {
                  if (editor) void action.run(() => apply("schedule"))
                  else {
                    setCaption(picked[0].caption)
                    setDue(
                      localInput(
                        Math.max(
                          Date.now() + 3600000,
                          Date.parse(picked[0].due)
                        )
                      )
                    )
                    setEditor(true)
                  }
                }}
              >
                {editor ? "Save schedule" : "Edit schedule"}
              </Button>
              <Button
                variant="outline"
                isDisabled={action.busy || (uncertain && !reviewed)}
                onPress={() => void action.run(() => apply("schedule", true))}
              >
                Publish now
              </Button>
              <Button
                variant="outline"
                isDisabled={action.busy}
                onPress={() => void action.run(() => apply("cancel"))}
              >
                Cancel posts
              </Button>
            </div>
            <Notice message={action.error} />
          </CardContent>
        </Card>
      )}
      {!visible.length ? (
        <Blank
          title={posts.length ? "No matching posts" : "Your queue is empty"}
          icon={<FiCalendar />}
        >
          {posts.length
            ? "Choose another status to see your posts."
            : "Compose a feed post, carousel, or Reel to get started."}
        </Blank>
      ) : (
        <>
          <div className="grid gap-3 md:hidden">
            {visible.map((p) => (
              <Card key={p.id} size="sm">
                <CardContent>
                  <div className="flex items-center gap-3">
                    {toggle(p)}
                    {summary(p)}
                  </div>
                  <p className="text-sm">{displayTime(p.due)} IST</p>
                  {status(p)}
                </CardContent>
              </Card>
            ))}
          </div>
          <div className="hidden rounded-lg border md:block">
            <Table aria-label="Publishing queue">
              <TableHeader>
                <TableHead id="select" className="w-12">
                  <span className="sr-only">Select</span>
                </TableHead>
                <TableHead id="post" isRowHeader>Post</TableHead>
                <TableHead id="due">Publish time · IST</TableHead>
                <TableHead id="status">Status</TableHead>
              </TableHeader>
              <TableBody>
                {visible.map((p) => (
                  <TableRow key={p.id} id={p.id} textValue={p.caption || p.items[0].asset.name}>
                    <TableCell>{toggle(p)}</TableCell>
                    <TableCell>{summary(p)}</TableCell>
                    <TableCell>{displayTime(p.due)}</TableCell>
                    <TableCell>{status(p)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  )
}
