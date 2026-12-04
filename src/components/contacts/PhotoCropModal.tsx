import { useEffect, useRef, useState } from 'react'
import type { VCardPhotoCrop } from '../../types'

interface Props {
  // Source image as a data: URL or http(s):// URL (anything an
  // `<img>` can load). The parent reads the file via FileReader and
  // passes the resulting `data:` URL.
  imageUrl: string
  // Existing uncropped source, if any. Passing it back unchanged keeps
  // repeated re-crops from re-encoding/degrading the stored source.
  sourceUrl?: string
  // Saved crop within the source, used to restore the current framing
  // when the dialog opens so a no-op confirm doesn't move the avatar.
  initialCrop?: VCardPhotoCrop
  // Returns the new 256×256 avatar, the (possibly retained) uncropped
  // source, and the crop rectangle for the next edit.
  onConfirm: (result: {
    avatar: string
    source: string
    crop: VCardPhotoCrop
  }) => void
  onCancel: () => void
}

// Output dimensions for the cropped image — small enough to round-trip
// through etebase without bloating the vCard payload, large enough that
// the existing 36px avatar isn't pixellated at HiDPI.
const OUTPUT_SIZE = 256
// Uncropped source kept alongside the avatar so the crop can be edited
// later. Capped to keep the vCard item from growing without bound.
const SOURCE_MAX = 1024
// On-screen square crop preview. The same `scale` + `offsetX/Y`
// transform applied here is replayed at OUTPUT_SIZE on confirm — so
// what the user sees inside the green box is exactly what gets saved.
const PREVIEW_SIZE = 280
// Zoom is relative to the initial fit-to-square scale: 1× means the
// whole image just covers the crop square, 3× crops to a third of that.
// Deliberately coarse — contact avatars don't need pixel-perfect framing.
const MIN_ZOOM = 1
const MAX_ZOOM = 3
const ZOOM_STEP = 0.05
// One click of the −/+ buttons should be a visible step, not a hair.
const ZOOM_BUTTON_STEP = 0.1
const WHEEL_FACTOR = 1.08

function sourceFromImage(
  img: HTMLImageElement,
  fallback: string,
): string {
  const maxSide = Math.max(img.naturalWidth, img.naturalHeight)
  if (maxSide <= SOURCE_MAX) return fallback
  const ratio = SOURCE_MAX / maxSide
  const w = Math.max(1, Math.round(img.naturalWidth * ratio))
  const h = Math.max(1, Math.round(img.naturalHeight * ratio))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return fallback
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(img, 0, 0, w, h)
  return canvas.toDataURL('image/jpeg', 0.85)
}

export function PhotoCropModal({
  imageUrl,
  sourceUrl,
  initialCrop,
  onConfirm,
  onCancel,
}: Props) {
  const imgRef = useRef<HTMLImageElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [imgLoaded, setImgLoaded] = useState(false)
  // Transform applied to the source image when drawing into the
  // preview canvas. (0,0) = the image's top-left aligns with the crop
  // square's top-left. We pan in preview-pixel units and the same
  // numbers carry through at the OUTPUT_SIZE scale on confirm. Kept as
  // one state object so rapid −/+ clicks accumulate instead of racing
  // on a stale render value.
  const [transform, setTransform] = useState({
    scale: 1,
    offset: { x: 0, y: 0 },
  })
  const { scale, offset } = transform
  // Absolute scale at which the image just covers the crop square. The
  // slider and wheel treat this as 1× so large photos don't spend most of
  // their travel in a useless 0.01–0.2 absolute range.
  const [fitScale, setFitScale] = useState(1)
  const dragRef = useRef<{ x: number; y: number } | null>(null)

  // Load the image once. On load, compute the initial fit: the
  // image's shortest side fills the crop square (centred). This is
  // the "iPhone Photos crop" default — the user usually just wants
  // to confirm.
  useEffect(() => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      imgRef.current = img
      const minSide = Math.min(img.naturalWidth, img.naturalHeight)
      const fit = PREVIEW_SIZE / minSide
      setFitScale(fit)
      // Restore the saved framing when possible; otherwise start from the
      // usual centred fit.
      const crop =
        initialCrop && initialCrop.w > 0 && initialCrop.h > 0
          ? initialCrop
          : null
      if (crop) {
        const rawScale = PREVIEW_SIZE / (crop.w * img.naturalWidth)
        const scale = Math.max(
          fit * MIN_ZOOM,
          Math.min(fit * MAX_ZOOM, rawScale),
        )
        setTransform({
          scale,
          offset: {
            x: -crop.x * img.naturalWidth * scale,
            y: -crop.y * img.naturalHeight * scale,
          },
        })
      } else {
        const scaledW = img.naturalWidth * fit
        const scaledH = img.naturalHeight * fit
        setTransform({
          scale: fit,
          offset: {
            x: (PREVIEW_SIZE - scaledW) / 2,
            y: (PREVIEW_SIZE - scaledH) / 2,
          },
        })
      }
      setImgLoaded(true)
    }
    img.onerror = () => {
      setImgLoaded(false)
    }
    img.src = imageUrl
    // initialCrop is intentionally read once per image load; the dialog
    // owns the live transform after that.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageUrl])

  // Re-render the preview canvas whenever the transform changes.
  useEffect(() => {
    const canvas = canvasRef.current
    const img = imgRef.current
    if (!canvas || !img || !imgLoaded) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, PREVIEW_SIZE, PREVIEW_SIZE)
    ctx.drawImage(
      img,
      transform.offset.x,
      transform.offset.y,
      img.naturalWidth * transform.scale,
      img.naturalHeight * transform.scale,
    )
  }, [transform, imgLoaded])

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { x: e.clientX - offset.x, y: e.clientY - offset.y }
  }
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const start = dragRef.current
    if (!start) return
    setTransform((t) => ({
      ...t,
      offset: { x: e.clientX - start.x, y: e.clientY - start.y },
    }))
  }
  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.releasePointerCapture(e.pointerId)
    dragRef.current = null
  }

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault()
    e.stopPropagation()
    const img = imgRef.current
    if (!img) return
    // Zoom toward the cursor so the point under the pointer stays
    // anchored — way more natural than zooming from the centre.
    const rect = e.currentTarget.getBoundingClientRect()
    const cx = e.clientX - rect.left
    const cy = e.clientY - rect.top
    const factor = e.deltaY < 0 ? WHEEL_FACTOR : 1 / WHEEL_FACTOR
    setTransform((t) => {
      const nextScale = Math.max(
        fitScale * MIN_ZOOM,
        Math.min(fitScale * MAX_ZOOM, t.scale * factor),
      )
      if (nextScale === t.scale) return t
      // Image point under the cursor (in source-image coords) stays
      // fixed: (cx - offsetX)/scale = (cx - nextOffsetX)/nextScale
      const ix = (cx - t.offset.x) / t.scale
      const iy = (cy - t.offset.y) / t.scale
      return {
        scale: nextScale,
        offset: { x: cx - ix * nextScale, y: cy - iy * nextScale },
      }
    })
  }

  const onZoomSlider = (zoom: number) => {
    if (!imgRef.current) return
    const next = fitScale * zoom
    const cx = PREVIEW_SIZE / 2
    const cy = PREVIEW_SIZE / 2
    setTransform((t) => {
      const ix = (cx - t.offset.x) / t.scale
      const iy = (cy - t.offset.y) / t.scale
      return {
        scale: next,
        offset: { x: cx - ix * next, y: cy - iy * next },
      }
    })
  }

  const zoomBy = (delta: number) => {
    if (!fitScale) return
    const cx = PREVIEW_SIZE / 2
    const cy = PREVIEW_SIZE / 2
    setTransform((t) => {
      const current = t.scale / fitScale
      const next = Math.max(
        MIN_ZOOM,
        Math.min(MAX_ZOOM, +(current + delta).toFixed(2)),
      )
      if (next === current) return t
      const nextScale = fitScale * next
      const ix = (cx - t.offset.x) / t.scale
      const iy = (cy - t.offset.y) / t.scale
      return {
        scale: nextScale,
        offset: { x: cx - ix * nextScale, y: cy - iy * nextScale },
      }
    })
  }

  const confirm = () => {
    const img = imgRef.current
    if (!img) return
    // The preview canvas already shows what we want — scale the
    // transform up to OUTPUT_SIZE and replay it onto an offscreen
    // canvas so the JPEG output matches the preview exactly.
    const out = document.createElement('canvas')
    out.width = OUTPUT_SIZE
    out.height = OUTPUT_SIZE
    const ctx = out.getContext('2d')
    if (!ctx) return
    const k = OUTPUT_SIZE / PREVIEW_SIZE
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, OUTPUT_SIZE, OUTPUT_SIZE)
    ctx.drawImage(
      img,
      offset.x * k,
      offset.y * k,
      img.naturalWidth * scale * k,
      img.naturalHeight * scale * k,
    )
    const avatar = out.toDataURL('image/jpeg', 0.85)
    const source = sourceUrl ?? sourceFromImage(img, imageUrl)
    const crop: VCardPhotoCrop = {
      x: -offset.x / scale / img.naturalWidth,
      y: -offset.y / scale / img.naturalHeight,
      w: PREVIEW_SIZE / scale / img.naturalWidth,
      h: PREVIEW_SIZE / scale / img.naturalHeight,
    }
    onConfirm({ avatar, source, crop })
  }

  // Esc cancels, Enter confirms.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onCancel()
      } else if (e.key === 'Enter') {
        e.preventDefault()
        confirm()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // confirm closes over current scale/offset — re-bind whenever those change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transform, imgLoaded])

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Crop photo"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel()
      }}
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 backdrop-blur-sm"
    >
      <div className="flex flex-col items-stretch overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl ring-1 ring-border/60">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold text-text">Crop photo</h2>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close"
            className="rounded-md px-2 py-1 text-text-faint transition-colors hover:bg-surface-2 hover:text-text"
          >
            ✕
          </button>
        </div>
        <div className="flex flex-col items-center gap-3 p-4">
          <div className="relative">
            <canvas
              ref={canvasRef}
              width={PREVIEW_SIZE}
              height={PREVIEW_SIZE}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onWheel={onWheel}
              className="block cursor-grab touch-none rounded-md bg-black active:cursor-grabbing"
            />
            {/* Subtle ring to mark the crop square. The canvas itself
                IS the crop square, but the outline gives it visual
                weight. */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 rounded-md ring-1 ring-accent/70"
            />
            {!imgLoaded && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-text-faint">
                Loading…
              </div>
            )}
          </div>
          <div className="flex w-full items-center gap-2 text-xs text-text-muted">
            <button
              type="button"
              onClick={() => zoomBy(-ZOOM_BUTTON_STEP)}
              disabled={scale <= fitScale * MIN_ZOOM + 1e-6}
              aria-label="Zoom out"
              title="Zoom out"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border text-sm text-text-muted transition-colors hover:border-border-strong hover:text-text disabled:cursor-not-allowed disabled:opacity-40"
            >
              −
            </button>
            <input
              type="range"
              min={MIN_ZOOM}
              max={MAX_ZOOM}
              step={ZOOM_STEP}
              value={fitScale ? scale / fitScale : MIN_ZOOM}
              onChange={(e) => onZoomSlider(Number(e.target.value))}
              aria-label="Zoom"
              className="flex-1 accent-current"
            />
            <button
              type="button"
              onClick={() => zoomBy(ZOOM_BUTTON_STEP)}
              disabled={scale >= fitScale * MAX_ZOOM - 1e-6}
              aria-label="Zoom in"
              title="Zoom in"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border text-sm text-text-muted transition-colors hover:border-border-strong hover:text-text disabled:cursor-not-allowed disabled:opacity-40"
            >
              +
            </button>
          </div>
          <p className="text-[11px] text-text-faint">
            Drag to pan · Scroll, slider, or +/− to zoom (1–3×)
          </p>
        </div>
        <div className="flex justify-end gap-2 border-t border-border px-4 py-3">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-border px-3 py-1.5 text-xs text-text-muted transition-colors hover:border-border-strong hover:text-text"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={!imgLoaded}
            className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-bg transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Use photo
          </button>
        </div>
      </div>
    </div>
  )
}
