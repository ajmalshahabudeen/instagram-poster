import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3"
import { PrismaClient } from "@/generated/prisma/client"

const cache = globalThis as typeof globalThis & { posterPrisma?: PrismaClient }
export const prisma = (cache.posterPrisma ??= new PrismaClient({
  adapter: new PrismaBetterSqlite3({
    url: process.env.DATABASE_URL ?? "file:./poster.db",
  }),
}))
