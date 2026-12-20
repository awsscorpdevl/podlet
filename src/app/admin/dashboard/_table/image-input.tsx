"use client"

import { useRef, useState } from "react"
import { ImageIcon, Loader2, Upload, X } from "lucide-react"

// A form field holding an image's link (e.g. a student's profilePic): the
// picture, and a button to pick one - from files, or the camera on a phone.
// The image goes up to the school's private bucket right away (POST
// /api/upload/image) and its link (/api/files/...) becomes the field's
// value; the row keeps it only once the form is saved. Opening that link
// checks the viewer may see it, then shows the file for an hour.

export function ImageInput({
  table,
  column,
  value,
  disabled = false,
  onChange,
}: {
  table: string
  column: string
  value: string | undefined
  disabled?: boolean
  onChange: (url: string) => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function upload(file: File) {
    setUploading(true)
    setError(null)
    try {
      const form = new FormData()
      form.append("file", file)
      form.append("table", table)
      form.append("column", column)
      const response = await fetch("/api/upload/image", { method: "POST", body: form })
      const body = (await response.json().catch(() => null)) as { url?: string; error?: string } | null
      if (!response.ok || !body?.url) throw new Error(body?.error ?? "Upload failed")
      onChange(body.url)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed")
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-3">
        <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-admin-border bg-admin-surface-soft">
          {value ? (
            // eslint-disable-next-line @next/next/no-img-element -- our own /api/files/ link, shown as is
            <img src={value} alt="" className="size-full object-cover" />
          ) : (
            <ImageIcon aria-hidden className="size-6 text-admin-muted" />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={disabled || uploading}
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-sm text-admin-text hover:bg-admin-surface-soft disabled:cursor-not-allowed disabled:opacity-50"
          >
            {uploading ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <Upload aria-hidden className="size-4" />}
            {uploading ? "Uploading…" : value ? "Change photo" : "Upload photo"}
          </button>
          {value && !disabled && !uploading && (
            <button
              type="button"
              onClick={() => onChange("")}
              className="inline-flex items-center gap-1 text-xs text-admin-muted hover:text-destructive"
            >
              <X aria-hidden className="size-3.5" /> Remove
            </button>
          )}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void upload(file)
          }}
        />
      </div>
      <span className="text-xs text-admin-muted">JPG, PNG or WebP, up to 5 MB.</span>
      {error && <span className="text-xs text-destructive">{error}</span>}
    </div>
  )
}

// A card's avatar: the row's photo (tap for the full one), or its initials
// on a coloured circle when there's no photo.
export function RowAvatar({ url, name }: { url: unknown; name: string }) {
  if (typeof url === "string" && /^(https?:\/\/|\/api\/files\/)/.test(url)) {
    return (
      <a href={url} target="_blank" rel="noreferrer" className="shrink-0" title="Open the photo">
        {/* eslint-disable-next-line @next/next/no-img-element -- our own /api/files/ link, shown as is */}
        <img src={url} alt="" loading="lazy" className="size-11 rounded-full border border-admin-border object-cover" />
      </a>
    )
  }
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0]!.toUpperCase())
      .join("") || "?"
  return (
    <span
      aria-hidden
      className="flex size-11 shrink-0 items-center justify-center rounded-full bg-admin-primary-soft text-sm font-semibold text-admin-primary-strong"
    >
      {initials}
    </span>
  )
}
