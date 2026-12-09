"use client"
import { useEffect, useRef, useState } from "react"
import { parseDate, today } from "@internationalized/date"
import { FiCalendar } from "react-icons/fi"
import { Badge } from "@/components/ui/badge"
import { Button, LinkButton } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Card, CardContent } from "@/components/ui/card"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverTrigger } from "@/components/ui/popover"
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
  zone,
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
const needsReview = ["held", "failed", "uncertain"]
function inProgress(post: Post) {
  return post.status === "preparing" || post.status === "publishing"
}
function publishTime(post: Post) {
  return post.publishedAt ?? post.due
}
function dayOf(time: string) {
  return localInput(time).slice(0, 10)
}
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
  const [historyDate, setHistoryDate] = useState<string | null>(null)
  const [calendarOpen, setCalendarOpen] = useState(false)
  const queue = useRef<HTMLDivElement>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [editor, setEditor] = useState(false)
  const [due, setDue] = useState("")
  const [gap, setGap] = useState(60)
  const [caption, setCaption] = useState("")
  const [reviewed, setReviewed] = useState(false)
  const action = useAction()
  const todayKey = today(zone).toString()
  const historyKey = historyDate ?? todayKey
  const published = posts.filter((p) => p.status === "published")
  const historyDays = new Set(published.map((p) => dayOf(publishTime(p))))
  const days = [...historyDays].sort()
  const active = posts.filter((p) => p.status === "scheduled" || inProgress(p))
  const showHistory = filter === "all" || filter === "published"
  const historyLabel =
    historyKey === todayKey
      ? "Published today"
      : "Published · " +
        parseDate(historyKey).toDate(zone).toLocaleDateString("en-IN", {
          timeZone: zone,
          dateStyle: "medium",
        })
  const groups = [
    {
      title: "Active posts",
      rows:
        filter === "all" || filter === "active"
          ? active
          : active.filter((p) =>
              filter === "ongoing" ? inProgress(p) : p.status === filter
            ),
    },
    {
      title: "Needs review",
      rows: posts.filter(
        (p) =>
          needsReview.includes(p.status) &&
          (filter === "review" ||
            (filter === "all" && dayOf(p.due) === todayKey))
      ),
    },
    {
      title: historyLabel,
      rows: showHistory
        ? published
            .filter((p) => dayOf(publishTime(p)) === historyKey)
            .sort(
              (a, b) => Date.parse(publishTime(b)) - Date.parse(publishTime(a))
            )
        : [],
    },
    {
      title: "Cancelled",
      rows: posts.filter(
        (p) =>
          p.status === "cancelled" &&
          (filter === "cancelled" ||
            (filter === "all" && dayOf(p.due) === todayKey))
      ),
    },
  ].filter((group) => group.rows.length)
  const visible = groups.flatMap((group) => group.rows)
  const ongoingId = visible.find(inProgress)?.id
  // Refreshes and the preparing-to-publishing transition keep the same target.
  useEffect(() => {
    if (!ongoingId) return
    const root = queue.current
    let section: HTMLElement | null = null
    let scrolling = false
    const frame = requestAnimationFrame(() => {
      if (!root) return
      const rows = root.querySelectorAll<HTMLElement>(
        `[data-queue-post="${CSS.escape(ongoingId)}"]`
      )
      const row = Array.from(rows ?? []).find(
        (el) => el.getClientRects().length
      )
      if (!row) return
      // Give the first and last items enough scroll range to reach the center.
      section = row.closest("section")
      const box = row.getBoundingClientRect()
      const midpoint = box.top + box.height / 2
      const center =
        (window.innerHeight +
          parseFloat(getComputedStyle(row).scrollMarginTop)) /
        2
      if (section)
        section.style.paddingTop =
          Math.max(0, center - midpoint - window.scrollY) + "px"
      root.style.paddingBottom =
        Math.max(
          0,
          window.innerHeight -
            center -
            (root.getBoundingClientRect().bottom - midpoint)
        ) + "px"
      scrolling = !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      row.scrollIntoView({
        block: "center",
        inline: "nearest",
        behavior: scrolling ? "smooth" : "instant",
      })
    })
    function interrupt() {
      cancelAnimationFrame(frame)
      if (scrolling)
        window.scrollTo({ top: window.scrollY, behavior: "instant" })
      scrolling = false
    }
    function onKey(event: KeyboardEvent) {
      if (
        [
          "ArrowUp",
          "ArrowDown",
          "PageUp",
          "PageDown",
          "Home",
          "End",
          " ",
        ].includes(event.key)
      )
        interrupt()
    }
    function onEnd() {
      scrolling = false
    }
    window.addEventListener("wheel", interrupt, { passive: true })
    window.addEventListener("touchstart", interrupt, { passive: true })
    window.addEventListener("pointerdown", interrupt, { passive: true })
    window.addEventListener("keydown", onKey)
    document.addEventListener("scrollend", onEnd)
    return () => {
      interrupt()
      section?.style.removeProperty("padding-top")
      root?.style.removeProperty("padding-bottom")
      window.removeEventListener("wheel", interrupt)
      window.removeEventListener("touchstart", interrupt)
      window.removeEventListener("pointerdown", interrupt)
      window.removeEventListener("keydown", onKey)
      document.removeEventListener("scrollend", onEnd)
    }
  }, [ongoingId])
  const picked = visible.filter(
    (p) => selected.includes(p.id) && editable.includes(p.status)
  )
  const uncertain = picked.some((p) => p.status === "uncertain")
  function select(ids: string[]) {
    setSelected(ids)
    setEditor(false)
    setReviewed(false)
  }
  function editSchedule(clock = new Date()) {
    setCaption(picked[0].caption)
    setDue(
      localInput(Math.max(clock.getTime() + 3600000, Date.parse(picked[0].due)))
    )
    setEditor(true)
  }
  async function apply(
    kind: "schedule" | "cancel",
    now = false,
    clock = new Date()
  ) {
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
    <div ref={queue} className="grid min-w-0 gap-4">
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
            ["all", "Queue overview"],
            ["active", "Active posts"],
            ["scheduled", "Scheduled"],
            ["ongoing", "In progress"],
            ["review", "Needs review"],
            ["published", "Published"],
            ["cancelled", "Cancelled"],
          ].map(([v, t]) => (
            <option key={v} value={v}>
              {t}
            </option>
          ))}
        </NativeSelect>
        {showHistory && (
          <div className="flex flex-wrap items-center gap-1 sm:mr-auto">
            <PopoverTrigger
              isOpen={calendarOpen}
              onOpenChange={setCalendarOpen}
            >
              <Button variant="outline" isDisabled={!days.length}>
                <FiCalendar /> Published history
              </Button>
              <Popover placement="bottom start" className="w-fit p-0">
                {days.length > 0 && (
                  <Calendar
                    aria-label="Published history by date"
                    minValue={parseDate(days[0])}
                    maxValue={parseDate(days[days.length - 1])}
                    value={
                      historyDays.has(historyKey) ? parseDate(historyKey) : null
                    }
                    defaultFocusedValue={parseDate(
                      historyDays.has(historyKey)
                        ? historyKey
                        : days[days.length - 1]
                    )}
                    isDateUnavailable={(date) =>
                      !historyDays.has(date.toString())
                    }
                    onChange={(date) => {
                      setHistoryDate(
                        date.toString() === todayKey ? null : date.toString()
                      )
                      setCalendarOpen(false)
                    }}
                  />
                )}
              </Popover>
            </PopoverTrigger>
            {historyDate && (
              <Button
                variant="ghost"
                size="sm"
                onPress={() => setHistoryDate(null)}
              >
                Back to today
              </Button>
            )}
          </div>
        )}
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
                  else editSchedule()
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
            ? "Choose another status or a date in published history."
            : "Compose a feed post, carousel, or Reel to get started."}
        </Blank>
      ) : (
        groups.map(({ title, rows }) => (
          <section
            key={title}
            aria-label={title}
            className="grid min-w-0 gap-2"
          >
            <h2 className="text-base font-semibold">
              {title}{" "}
              <span className="text-sm font-normal text-muted-foreground">
                ({rows.length})
              </span>
            </h2>
            <div className="grid gap-3 md:hidden">
              {rows.map((p) => (
                <Card
                  key={p.id}
                  size="sm"
                  data-queue-post={p.id}
                  className="scroll-mt-16"
                >
                  <CardContent>
                    <div className="flex items-center gap-3">
                      {toggle(p)}
                      {summary(p)}
                    </div>
                    <p className="text-sm">{displayTime(publishTime(p))} IST</p>
                    {status(p)}
                  </CardContent>
                </Card>
              ))}
            </div>
            <div className="hidden rounded-lg border md:block">
              <Table aria-label={title}>
                <TableHeader>
                  <TableHead id="select" className="w-12">
                    <span className="sr-only">Select</span>
                  </TableHead>
                  <TableHead id="post" isRowHeader>
                    Post
                  </TableHead>
                  <TableHead id="due">Publish time · IST</TableHead>
                  <TableHead id="status">Status</TableHead>
                </TableHeader>
                <TableBody>
                  {rows.map((p) => (
                    <TableRow
                      key={p.id}
                      id={p.id}
                      data-queue-post={p.id}
                      className="scroll-mt-16"
                      textValue={p.caption || p.items[0].asset.name}
                    >
                      <TableCell>{toggle(p)}</TableCell>
                      <TableCell>{summary(p)}</TableCell>
                      <TableCell>{displayTime(publishTime(p))}</TableCell>
                      <TableCell>{status(p)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </section>
        ))
      )}
    </div>
  )
}
