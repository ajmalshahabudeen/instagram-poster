"use client"
import { useState } from "react"
import { FiMusic } from "react-icons/fi"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { api, Blank, Field, Notice, useAction } from "./shared"
import type { Track } from "@/lib/poster-types"

export function MusicSearch({
  accountId,
  tracks,
  onChange,
  onPick,
}: {
  accountId: string
  tracks: Track[]
  onChange?: () => void
  onPick?: (t: Track) => void
}) {
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<Track[] | null>(null)
  const action = useAction()
  return (
    <div className="grid gap-3">
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void action.run(async () => {
            setResults(
              await api<Track[]>(
                "audio/search?accountId=" +
                  accountId +
                  "&q=" +
                  encodeURIComponent(query)
              )
            )
          })
        }}
      >
        <div className="min-w-0 flex-1">
          <Field label="Search Instagram music">
            <Input
              placeholder="Song or artist"
              value={query}
              required
              onChange={(e) => setQuery(e.target.value)}
            />
          </Field>
        </div>
        <Button type="submit" variant="outline" isDisabled={action.busy}>
          Search
        </Button>
      </form>
      <Notice message={action.error} />
      {results?.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No tracks found. Try another title or artist.
        </p>
      )}
      {results?.map((t) => (
        <div
          key={t.id}
          className="flex items-center justify-between gap-2 border-b pb-2"
        >
          <div className="min-w-0">
            <p className="font-medium">{t.title}</p>
            <p className="text-sm text-muted-foreground">{t.artist}</p>
          </div>
          {onPick ? (
            <Button variant="outline" onPress={() => onPick(t)}>
              Use track
            </Button>
          ) : (
            <Button
              variant="outline"
              isDisabled={action.busy || tracks.some((x) => x.id === t.id)}
              onPress={() =>
                void action.run(async () => {
                  await api("audio/bookmark", {
                    accountId,
                    id: t.id,
                    saved: true,
                  })
                  onChange?.()
                })
              }
            >
              {tracks.some((x) => x.id === t.id) ? "Saved" : "Save"}
            </Button>
          )}
        </div>
      ))}
    </div>
  )
}
export function AudioLibrary({
  accountId,
  tracks,
  refresh,
}: {
  accountId: string
  tracks: Track[]
  refresh: () => void
}) {
  const action = useAction()
  return (
    <div className="grid gap-5">
      <Card>
        <CardHeader>
          <CardTitle>Find audio</CardTitle>
        </CardHeader>
        <CardContent>
          <MusicSearch
            accountId={accountId}
            tracks={tracks}
            onChange={refresh}
          />
        </CardContent>
      </Card>
      <div>
        <h2 className="mb-3 text-lg font-semibold">Saved tracks</h2>
        <Notice message={action.error} />
        {!tracks.length ? (
          <Blank title="No saved tracks" icon={<FiMusic />}>
            Save music from search to use it again or choose it randomly in the
            composer.
          </Blank>
        ) : (
          tracks.map((t) => (
            <div
              key={t.id}
              className="flex items-center justify-between gap-3 border-b py-3"
            >
              <div>
                <p className="font-medium">{t.title}</p>
                <p className="text-sm text-muted-foreground">{t.artist}</p>
              </div>
              <Button
                variant="outline"
                isDisabled={action.busy}
                onPress={() =>
                  void action.run(async () => {
                    await api("audio/bookmark", {
                      accountId,
                      id: t.id,
                      saved: false,
                    })
                    refresh()
                  })
                }
              >
                Unsave
              </Button>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
