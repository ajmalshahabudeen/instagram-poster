import { prisma } from "@/lib/prisma"
export const dynamic = "force-dynamic"
export async function GET() {
  await prisma.account.count()
  return Response.json({ ok: true })
}
