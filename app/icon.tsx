import { ImageResponse } from "next/og"

export function generateImageMetadata() {
  return [16, 32, 48].map((size) => ({
    id: String(size),
    size: { width: size, height: size },
    contentType: "image/png",
  }))
}

export default async function Icon({ id }: { id: Promise<string> }) {
  const size = Number(await id)

  return new ImageResponse(
    <svg width={size} height={size} viewBox="0 0 32 32">
      <rect width="32" height="32" rx="7" fill="#18181b" />
      <g fill="none" stroke="white" strokeWidth="2.5">
        <rect x="5.5" y="5.5" width="21" height="21" rx="6" />
        <circle cx="16" cy="16" r="5" />
      </g>
      <circle cx="22" cy="10" r="1.5" fill="white" />
    </svg>,
    { width: size, height: size }
  )
}
