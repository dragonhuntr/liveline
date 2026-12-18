import type {
  CandlePoint,
  ChartLayout,
  LivelineMarker,
  LivelineOverlay,
  LivelinePalette,
  LivelinePoint,
  LivelineSubPane,
} from '../types'

export interface SubPaneBounds {
  top: number
  height: number
}

const SUB_PANE_GAP = 8
const SUB_PANE_MIN_TOTAL_H = 100
const MIN_LABEL_GAP_PX = 22
const DEFAULT_OVERLAY_WIDTH = 1.25

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

/** Split available vertical height between the main pane and an optional sub-pane. */
export function splitPaneHeights(
  totalH: number,
  subPane?: LivelineSubPane,
): { chartH: number; subBounds: SubPaneBounds | null } {
  if (!subPane || subPane.data.length === 0 || totalH < SUB_PANE_MIN_TOTAL_H) {
    return { chartH: Math.max(0, totalH), subBounds: null }
  }
  const ratio = clamp(subPane.heightRatio ?? 0.24, 0.15, 0.45)
  const subH = Math.round(totalH * ratio)
  const chartH = totalH - subH - SUB_PANE_GAP
  if (chartH < 40 || subH < 24) {
    return { chartH: Math.max(0, totalH), subBounds: null }
  }
  return { chartH, subBounds: { top: chartH + SUB_PANE_GAP, height: subH } }
}

/** Anchor a static historical candle chart to its exact data bounds. */
export function resolveStaticCandleEdges(
  candles: CandlePoint[],
  candleWidthSecs: number,
): { leftEdge: number; rightEdge: number; now: number } {
  const first = candles[0].time
  const last = candles[candles.length - 1].time
  const width = candleWidthSecs > 0 && Number.isFinite(candleWidthSecs) ? candleWidthSecs : 1
  const rightEdge = last + width
  const span = rightEdge > first ? rightEdge - first : width
  return { leftEdge: rightEdge - span, rightEdge, now: rightEdge }
}

/** Expand a candle Y range to include visible finite overlay points marked `includeInRange`. */
export function extendRangeWithOverlays(
  base: { min: number; max: number },
  overlays: LivelineOverlay[] | undefined,
  leftEdge: number,
  rightEdge: number,
): { min: number; max: number } {
  if (!overlays || overlays.length === 0) return base
  let min = base.min
  let max = base.max
  let expanded = false
  for (const ov of overlays) {
    if (!ov.includeInRange) continue
    for (const pt of ov.data) {
      if (pt.time < leftEdge || pt.time > rightEdge) continue
      if (pt.value === null || !Number.isFinite(pt.value)) continue
      if (pt.value < min) { min = pt.value; expanded = true }
      if (pt.value > max) { max = pt.value; expanded = true }
    }
  }
  if (!expanded) return base
  const pad = (max - min) * 0.04
  return { min: min - pad, max: max + pad }
}

/** Compute Y domain for the sub-pane, symmetric around zero for histogram or zero-line modes. */
export function computeSubPaneRange(
  subPane: LivelineSubPane,
  leftEdge: number,
  rightEdge: number,
): { min: number; max: number } | null {
  let min = Infinity
  let max = -Infinity
  for (const pt of subPane.data) {
    if (pt.time < leftEdge || pt.time > rightEdge) continue
    if (!Number.isFinite(pt.value)) continue
    if (pt.value < min) min = pt.value
    if (pt.value > max) max = pt.value
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null

  const anchorZero = subPane.mode === 'histogram' || Boolean(subPane.zeroLine)
  if (anchorZero) {
    const absMax = Math.max(Math.abs(min), Math.abs(max))
    if (absMax === 0) return { min: -1, max: 1 }
    if (subPane.mode === 'histogram') {
      const padded = absMax * 1.15
      return { min: -padded, max: padded }
    }
    min = Math.min(min, 0)
    max = Math.max(max, 0)
  }

  const span = max - min
  const pad = span > 0 && Number.isFinite(span) ? span * 0.12 : Math.max(Math.abs(max) * 0.1, 0.5)
  return { min: min - pad, max: max + pad }
}

function nearestPoint(data: LivelinePoint[], targetTime: number): LivelinePoint | null {
  if (data.length === 0) return null
  let lo = 0
  let hi = data.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (data[mid].time < targetTime) lo = mid + 1
    else hi = mid
  }
  if (lo > 0 && Math.abs(data[lo - 1].time - targetTime) <= Math.abs(data[lo].time - targetTime)) {
    return data[lo - 1]
  }
  return data[lo]
}

/** Draw solid, dashed, or step line overlays clipped to the main pane. Breaks path on `null`. */
export function drawOverlays(
  ctx: CanvasRenderingContext2D,
  layout: ChartLayout,
  overlays: LivelineOverlay[],
): void {
  const { pad, chartW, chartH, leftEdge, rightEdge, toX, toY } = layout
  if (chartW <= 0 || chartH <= 0) return

  ctx.save()
  ctx.beginPath()
  ctx.rect(pad.left - 1, pad.top, chartW + 2, chartH)
  ctx.clip()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'butt'

  for (const ov of overlays) {
    if (ov.data.length === 0) continue
    const style = ov.style ?? 'solid'
    ctx.strokeStyle = ov.color
    ctx.lineWidth = ov.width ?? DEFAULT_OVERLAY_WIDTH
    ctx.setLineDash(style === 'dashed' ? [4, 3] : [])
    ctx.beginPath()

    let hasPrev = false
    let prevY = 0
    for (const pt of ov.data) {
      if (pt.time < leftEdge - (rightEdge - leftEdge) * 0.05) continue
      if (pt.time > rightEdge + (rightEdge - leftEdge) * 0.05) break
      if (pt.value === null || !Number.isFinite(pt.value)) {
        hasPrev = false
        continue
      }
      const x = toX(pt.time)
      const y = toY(pt.value)
      if (!hasPrev) {
        ctx.moveTo(x, y)
      } else if (style === 'step') {
        ctx.lineTo(x, prevY)
        ctx.lineTo(x, y)
      } else {
        ctx.lineTo(x, y)
      }
      prevY = y
      hasPrev = true
    }
    ctx.stroke()
  }

  ctx.setLineDash([])
  ctx.restore()
}

/** Draw vector arrow or dot markers anchored to `(time, price)` inside the main pane. */
export function drawMarkers(
  ctx: CanvasRenderingContext2D,
  layout: ChartLayout,
  markers: LivelineMarker[],
  candleWidthSecs: number,
  palette: LivelinePalette,
): void {
  const { pad, chartW, chartH, leftEdge, rightEdge, toX, toY } = layout
  if (chartW <= 0 || chartH <= 0 || markers.length === 0) return

  ctx.save()
  ctx.beginPath()
  ctx.rect(pad.left - 1, pad.top, chartW + 2, chartH)
  ctx.clip()
  ctx.font = palette.labelFont
  ctx.textAlign = 'center'

  let lastAboveX = -Infinity
  let lastBelowX = -Infinity
  const topBound = pad.top + 8
  const botBound = pad.top + chartH - 8

  for (const m of markers) {
    if (m.time < leftEdge - candleWidthSecs || m.time > rightEdge + candleWidthSecs) continue
    if (!Number.isFinite(m.price)) continue

    const x = toX(m.time)
    const dir = m.position === 'above' ? -1 : 1
    const y = clamp(toY(m.price) + dir * 7, topBound, botBound)
    const color = m.color ?? (m.position === 'below' ? palette.dotUp : palette.dotDown)

    ctx.fillStyle = color
    ctx.beginPath()
    if (m.shape === 'dot') {
      ctx.arc(x, y, 2.5, 0, Math.PI * 2)
    } else if (m.shape === 'arrowUp') {
      ctx.moveTo(x, y - 4)
      ctx.lineTo(x - 3.5, y + 2.5)
      ctx.lineTo(x + 3.5, y + 2.5)
      ctx.closePath()
    } else {
      ctx.moveTo(x, y + 4)
      ctx.lineTo(x - 3.5, y - 2.5)
      ctx.lineTo(x + 3.5, y - 2.5)
      ctx.closePath()
    }
    ctx.fill()

    const lastX = m.position === 'above' ? lastAboveX : lastBelowX
    if (m.label && Math.abs(x - lastX) >= MIN_LABEL_GAP_PX) {
      const labelY = clamp(y + dir * 11, pad.top + 9, pad.top + chartH - 3)
      ctx.fillStyle = color
      ctx.fillText(m.label, x, labelY)
      if (m.position === 'above') lastAboveX = x
      else lastBelowX = x
    }
  }

  ctx.restore()
}

/** Draw a shared-X-axis histogram or line sub-pane below the main chart area. */
export function drawSubPane(
  ctx: CanvasRenderingContext2D,
  layout: ChartLayout,
  palette: LivelinePalette,
  subPane: LivelineSubPane,
  bounds: SubPaneBounds,
  hoverTime: number | null,
): void {
  const { w, pad, chartW, leftEdge, rightEdge, toX } = layout
  const top = pad.top + bounds.top
  const height = bounds.height
  if (chartW <= 0 || height < 20) return

  const range = computeSubPaneRange(subPane, leftEdge, rightEdge)
  if (!range) return
  const span = range.max - range.min || 1
  const subToY = (v: number) => top + (1 - (v - range.min) / span) * height
  const fmt = subPane.formatValue ?? ((v: number) => v.toFixed(2))

  // Top divider rule
  ctx.save()
  ctx.strokeStyle = palette.gridLine
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(pad.left, top - SUB_PANE_GAP / 2)
  ctx.lineTo(w - pad.right, top - SUB_PANE_GAP / 2)
  ctx.stroke()

  // Clipped data region
  ctx.save()
  ctx.beginPath()
  ctx.rect(pad.left - 1, top, chartW + 2, height)
  ctx.clip()

  if (subPane.zeroLine || subPane.mode === 'histogram') {
    const zy = subToY(0)
    if (zy >= top && zy <= top + height) {
      ctx.strokeStyle = palette.gridLine
      ctx.setLineDash([2, 3])
      ctx.beginPath()
      ctx.moveTo(pad.left, zy)
      ctx.lineTo(w - pad.right, zy)
      ctx.stroke()
      ctx.setLineDash([])
    }
  }

  if (subPane.mode === 'histogram') {
    const visiblePts = subPane.data.filter(
      (p) => p.time >= leftEdge && p.time <= rightEdge && Number.isFinite(p.value),
    )
    const barW = visiblePts.length > 1
      ? clamp((chartW / visiblePts.length) * 0.72, 1, 6)
      : 3
    const zy = subToY(0)
    const posColor = subPane.positiveColor ?? palette.dotUp
    const negColor = subPane.negativeColor ?? palette.dotDown
    for (const pt of visiblePts) {
      const x = toX(pt.time)
      const y = subToY(pt.value)
      const barTop = Math.min(y, zy)
      const barH = Math.max(0.75, Math.abs(zy - y))
      ctx.fillStyle = pt.value >= 0 ? posColor : negColor
      ctx.fillRect(x - barW / 2, barTop, barW, barH)
    }
  } else {
    ctx.strokeStyle = subPane.color ?? palette.line
    ctx.lineWidth = 1.25
    ctx.beginPath()
    let started = false
    for (const pt of subPane.data) {
      if (pt.time < leftEdge || pt.time > rightEdge || !Number.isFinite(pt.value)) {
        started = false
        continue
      }
      const x = toX(pt.time)
      const y = subToY(pt.value)
      if (!started) { ctx.moveTo(x, y); started = true }
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
  }
  ctx.restore()

  // Right-edge bounds labels + top-left pane label / hover value
  ctx.font = palette.labelFont
  ctx.fillStyle = palette.gridLabel
  ctx.textAlign = 'left'
  ctx.fillText(fmt(range.max), w - pad.right + 8, top + 9)
  ctx.fillText(fmt(range.min), w - pad.right + 8, top + height - 2)

  const hovered = hoverTime !== null ? nearestPoint(subPane.data, hoverTime) : null
  if (subPane.label || hovered) {
    const parts: string[] = []
    if (subPane.label) parts.push(subPane.label)
    if (hovered && Number.isFinite(hovered.value)) parts.push(fmt(hovered.value))
    ctx.fillStyle = palette.gridLabel
    ctx.fillText(parts.join(' '), pad.left + 4, top + 10)
  }

  ctx.restore()
}
