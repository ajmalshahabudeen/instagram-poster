export type Account = { id: string; username: string; status: string }
export type Asset = { id: string; name: string; kind: "image" | "video" }
export type Track = {
  id: string
  title: string
  artist: string
  saved: boolean
}
export type Format = "feed" | "reel" | "carousel"
export type Draft = {
  format: Format
  caption: string
  due: string
  trackId: string | null
  assets: string[]
}
export type Post = Omit<Draft, "assets"> & {
  id: string
  status: string
  reason: string
  permalink: string | null
  publishedAt: string | null
  items: { asset: Asset }[]
  track: Track | null
}
export type Snapshot = { accounts: Account[]; tracks: Track[]; posts: Post[] }
