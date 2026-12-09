import { prisma } from "@/lib/prisma"
import type { Draft } from "@/lib/poster-types"
import type { Prisma } from "@/generated/prisma/client"

export class StoreError extends Error {}
function requireValue(ok: unknown, message: string): asserts ok {
  if (!ok) throw new StoreError(message)
}
const publicTrack = { id: true, title: true, artist: true, saved: true }
const postDetails = {
  items: { orderBy: { position: "asc" as const }, include: { asset: true } },
  track: { select: publicTrack },
}
export async function snapshot(accountId: string) {
  const accounts = await prisma.account.findMany({
    orderBy: { username: "asc" },
    select: { id: true, username: true, status: true },
  })
  const tracks = await prisma.track.findMany({
    where: { accountId, saved: true },
    select: publicTrack,
    orderBy: { title: "asc" },
  })
  const posts = await prisma.post.findMany({
    where: { accountId },
    include: {
      ...postDetails,
      attempts: {
        where: { stage: "published" },
        select: { updated: true },
        orderBy: { updated: "desc" },
        take: 1,
      },
    },
    orderBy: [{ due: "asc" }, { id: "asc" }],
  })
  return {
    accounts,
    tracks,
    posts: posts.map(({ attempts, ...post }) => ({
      ...post,
      publishedAt: attempts[0]?.updated ?? null,
    })),
  }
}
export async function disconnectAccount(accountId: string) {
  return prisma.$transaction(async (tx) => {
    requireValue(
      !(await tx.attempt.findUnique({ where: { activeAccount: accountId } })),
      "A post is being prepared or published. Disconnect after it finishes."
    )
    const account = await tx.account.updateMany({
      where: { id: accountId },
      data: { status: "disconnected", session: "" },
    })
    requireValue(account.count, "Instagram account not found.")
    await tx.post.updateMany({
      where: { accountId, status: "scheduled" },
      data: {
        status: "held",
        reason:
          "Account disconnected. Reconnect and choose a new publishing time.",
      },
    })
    return { ok: true }
  })
}
export async function schedule(
  accountId: string,
  batchId: string,
  rows: Draft[]
) {
  return prisma.$transaction(
    async (tx) => {
      const existing = await tx.batch.findUnique({ where: { id: batchId } })
      if (existing) {
        requireValue(
          existing.accountId === accountId,
          "Batch belongs to another account."
        )
        return { id: batchId }
      }
      requireValue(
        await tx.account.count({
          where: { id: accountId, status: "connected" },
        }),
        "Reconnect this account before scheduling."
      )
      requireValue(
        rows.length && rows.length <= 100,
        "Select between 1 and 100 posts."
      )
      await tx.batch.create({ data: { id: batchId, accountId } })
      for (const row of rows) {
        const assets = await tx.asset.findMany({
          where: { id: { in: row.assets }, accountId },
        })
        requireValue(
          assets.length === row.assets.length,
          "One or more files are missing from this account."
        )
        requireValue(
          row.format === "carousel"
            ? assets.length >= 2 && assets.length <= 10
            : assets.length === 1,
          "Select 2–10 files for a carousel or one file for a feed post or Reel."
        )
        if (row.trackId) {
          requireValue(
            !(row.format === "feed" && assets[0].kind === "video"),
            "Choose Reel to add Instagram music to a video."
          )
          requireValue(
            await tx.track.count({ where: { id: row.trackId, accountId } }),
            "Choose audio from this account."
          )
        }
        await tx.post.create({
          data: {
            batchId,
            accountId,
            format: row.format,
            due: new Date(row.due),
            caption: row.caption,
            trackId: row.trackId,
            items: {
              create: row.assets.map((assetId, position) => ({
                assetId,
                position,
              })),
            },
          },
        })
      }
      return { id: batchId }
    },
    { timeout: 15000 }
  )
}

type Change = {
  accountId: string
  ids: string[]
  action: "cancel" | "schedule"
  due?: string
  interval?: number
  caption?: string
  reviewed?: boolean
}
export async function changePosts(change: Change) {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.post.findMany({
      where: { accountId: change.accountId, id: { in: change.ids } },
      orderBy: [{ due: "asc" }, { id: "asc" }],
    })
    requireValue(
      rows.length === change.ids.length && rows.length > 0,
      "Select posts from this account."
    )
    requireValue(
      rows.every((row) =>
        ["scheduled", "held", "failed", "uncertain"].includes(row.status)
      ),
      "A selected post has already started or finished."
    )
    if (change.action === "schedule") {
      requireValue(
        await tx.account.count({
          where: { id: change.accountId, status: "connected" },
        }),
        "Reconnect this account before scheduling."
      )
      requireValue(change.due, "Choose a publishing time.")
      requireValue(
        change.reviewed || !rows.some((row) => row.status === "uncertain"),
        "Check Instagram before retrying a post with an unknown outcome."
      )
    }
    for (const [i, row] of rows.entries()) {
      const data: Prisma.PostUpdateInput =
        change.action === "cancel"
          ? { status: "cancelled", reason: "" }
          : {
              status: "scheduled",
              reason: "",
              caption: change.caption ?? row.caption,
              due: new Date(
                Date.parse(change.due!) + i * (change.interval ?? 0) * 60000
              ),
            }
      await tx.post.update({ where: { id: row.id }, data })
    }
    return { ok: true }
  })
}

export async function sweep(epoch: string) {
  return prisma.$transaction(async (tx) => {
    const now = new Date()
    const previous = await tx.scheduler.findUnique({ where: { id: 1 } })
    let changed = 0
    if (
      !previous ||
      previous.epoch !== epoch ||
      +now - +previous.lastSeen > 45000
    ) {
      const held = await tx.post.updateMany({
        where: {
          status: "scheduled",
          due: { gt: previous?.lastSeen, lte: now },
        },
        data: {
          status: "held",
          reason:
            "The scheduler was offline. Choose a new time or publish now.",
        },
      })
      changed += held.count
    }
    await tx.scheduler.upsert({
      where: { id: 1 },
      update: { lastSeen: now, epoch },
      create: { id: 1, lastSeen: now, epoch },
    })
    const stale = await tx.attempt.findMany({
      where: {
        activeAccount: { not: null },
        updated: { lt: new Date(+now - 120000) },
      },
    })
    for (const attempt of stale) {
      const uncertain = attempt.stage === "publishing"
      await tx.post.update({
        where: { id: attempt.postId },
        data: {
          status: uncertain ? "uncertain" : "held",
          reason: uncertain
            ? "The worker lost contact while publishing. Check Instagram before retrying."
            : "Media preparation was interrupted. Review to resume.",
        },
      })
      await tx.attempt.update({
        where: { id: attempt.id },
        data: { activeAccount: null, stage: "interrupted" },
      })
      changed++
    }
    const accounts = await tx.account.findMany({
      where: { status: "connected" },
      select: { id: true },
    })
    const ids: string[] = []
    for (const account of accounts) {
      if (await tx.attempt.findUnique({ where: { activeAccount: account.id } }))
        continue
      const first = await tx.post.findFirst({
        where: {
          accountId: account.id,
          status: "scheduled",
          due: { lte: now },
        },
        orderBy: [{ due: "asc" }, { id: "asc" }],
      })
      if (first) ids.push(first.id)
    }
    return { ids, changed }
  })
}
export async function claim(id: string) {
  return prisma.$transaction(async (tx) => {
    const post = await tx.post.findUnique({
      where: { id },
      include: { account: true, track: true, items: postDetails.items },
    })
    if (
      !post ||
      post.status !== "scheduled" ||
      +post.due > Date.now() ||
      post.account.status !== "connected"
    )
      return null
    if (
      await tx.attempt.findUnique({ where: { activeAccount: post.accountId } })
    )
      return null
    const attempt = await tx.attempt.create({
      data: { postId: id, activeAccount: post.accountId, stage: "preparing" },
    })
    await tx.post.update({ where: { id }, data: { status: "preparing" } })
    return { post, attemptId: attempt.id }
  })
}
type Report = {
  attemptId: string
  stage:
    "heartbeat" | "publishing" | "published" | "failed" | "uncertain" | "held"
  reason?: string
  permalink?: string
  reconnect?: boolean
}
export async function report(r: Report) {
  return prisma.$transaction(async (tx) => {
    const attempt = await tx.attempt.findUnique({ where: { id: r.attemptId } })
    requireValue(attempt?.activeAccount, "This worker no longer owns the post.")
    if (r.stage === "heartbeat") {
      await tx.attempt.update({
        where: { id: attempt.id },
        data: { updated: new Date() },
      })
    } else {
      const terminal = r.stage !== "publishing"
      if (r.reconnect)
        await tx.account.update({
          where: { id: attempt.activeAccount },
          data: { status: "reconnect" },
        })
      await tx.attempt.update({
        where: { id: attempt.id },
        data: {
          stage: r.stage,
          activeAccount: terminal ? null : attempt.activeAccount,
        },
      })
      await tx.post.update({
        where: { id: attempt.postId },
        data: {
          status: r.stage,
          reason: r.reason ?? "",
          permalink: r.permalink,
        },
      })
    }
    return { ok: true }
  })
}
