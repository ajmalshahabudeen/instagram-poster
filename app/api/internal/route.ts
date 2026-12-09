import { readFileSync } from "node:fs"
import { timingSafeEqual } from "node:crypto"
import { prisma } from "@/lib/prisma"
import {
  changePosts,
  disconnectAccount,
  claim,
  report,
  schedule,
  snapshot,
  StoreError,
  sweep,
} from "@/lib/poster-store"

export const runtime = "nodejs"

export async function POST(req: Request) {
  const secret = Buffer.from(
    process.env.POSTER_INTERNAL_TOKEN ??
      readFileSync("/run/poster/internal", "utf8").trim()
  )
  const supplied = Buffer.from(req.headers.get("x-poster-token") ?? "")
  if (
    !secret.length ||
    secret.length !== supplied.length ||
    !timingSafeEqual(secret, supplied)
  )
    return new Response(null, { status: 403 })
  try {
    const { op, data: d } = await req.json()
    let result
    switch (op) {
      case "snapshot":
        result = await snapshot(d.accountId)
        break
      case "connect":
        result = await prisma.$transaction(async (tx) => {
          const current = await tx.account.findUnique({
            where: { id: d.id },
            select: { session: true },
          })
          if (
            "previousSession" in d &&
            (current?.session ?? null) !== d.previousSession
          )
            throw new StoreError(
              "The account connection changed. Sign in again."
            )
          return tx.account.upsert({
            where: { id: d.id },
            update: {
              username: d.username,
              session: d.session,
              status: "connected",
            },
            create: { id: d.id, username: d.username, session: d.session },
            select: { id: true },
          })
        })
        break
      case "disconnect":
        result = await disconnectAccount(d.accountId)
        break
      case "account":
        result = await prisma.account.findUnique({
          where: d.id ? { id: d.id } : { username: d.username },
        })
        break
      case "reconnect":
        result = await prisma.account.updateMany({
          where: { id: d.id, status: "connected", session: d.session },
          data: { status: "reconnect" },
        })
        break
      case "asset":
        result = await prisma.asset.create({ data: d })
        break
      case "track": {
        const { accountId, remoteId, title, artist, payload } = d
        result = await prisma.track.upsert({
          where: { accountId_remoteId: { accountId, remoteId } },
          update: {
            title,
            artist,
            payload,
            ...(d.saved ? { saved: true } : {}),
          },
          create: {
            accountId,
            remoteId,
            title,
            artist,
            payload,
            saved: !!d.saved,
          },
          select: { id: true, title: true, artist: true, saved: true },
        })
        break
      }
      case "saveTrack":
        result = await prisma.track.updateMany({
          where: { id: d.id, accountId: d.accountId },
          data: { saved: d.saved },
        })
        break
      case "schedule":
        result = await schedule(d.accountId, d.batchId, d.rows)
        break
      case "change":
        result = await changePosts(d)
        break
      case "sweep":
        result = await sweep(d.epoch)
        break
      case "claim":
        result = await claim(d.id)
        break
      case "report":
        result = await report(d)
        break
      default:
        return Response.json({ detail: "Unknown operation." }, { status: 400 })
    }
    return Response.json(result)
  } catch (e) {
    if (e instanceof StoreError)
      return Response.json({ detail: e.message }, { status: 409 })
    console.error(
      "Poster database operation failed",
      e instanceof Error ? e.name : "Error"
    )
    return Response.json(
      { detail: "Database operation failed. Refresh and try again." },
      { status: 500 }
    )
  }
}
