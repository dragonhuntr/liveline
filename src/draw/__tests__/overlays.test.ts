import { describe, expect, it, vi } from 'vitest'
import {
  computeSubPaneRange,
  drawMarkers,
  drawOverlays,
  extendRangeWithOverlays,
  resolveStaticCandleEdges,
  splitPaneHeights,
} from '../overlays'
import type { ChartLayout, LivelineOverlay } from '../../types'

describe('splitPaneHeights', () => {
  it('keeps full height when subPane is absent or empty', () => {
    expect(splitPaneHeights(200)).toEqual({ chartH: 200, subBounds: null })
    expect(splitPaneHeights(200, { mode: 'line', data: [] })).toEqual({ chartH: 200, subBounds: null })
  })

  it('splits main and sub-pane heights with gap when tall enough', () => {
    const res = splitPaneHeights(200, {
      mode: 'histogram',
      data: [{ time: 1, value: 2 }],
      heightRatio: 0.25,
    })
    expect(res.subBounds).toEqual({ top: 150, height: 50 })
    expect(res.chartH).toBe(142)
  })
})

describe('resolveStaticCandleEdges', () => {
  it('anchors exact bounds to first candle and last close', () => {
    const res = resolveStaticCandleEdges(
      [
        { time: 1000, open: 10, high: 11, low: 9, close: 10.5 },
        { time: 1060, open: 10.5, high: 12, low: 10, close: 11 },
      ],
      60,
    )
    expect(res).toEqual({ leftEdge: 1000, rightEdge: 1120, now: 1120 })
  })
})

describe('extendRangeWithOverlays', () => {
  const overlays: LivelineOverlay[] = [
    {
      id: 'included',
      color: '#0f0',
      includeInRange: true,
      data: [
        { time: 50, value: 1 },
        { time: 100, value: 20 },
        { time: 150, value: null },
        { time: 200, value: 8 },
      ],
    },
    {
      id: 'excluded',
      color: '#f00',
      includeInRange: false,
      data: [{ time: 120, value: 999 }],
    },
  ]

  it('expands only for finite in-window points with includeInRange', () => {
    const r = extendRangeWithOverlays({ min: 10, max: 12 }, overlays, 90, 210)
    expect(r.min).toBeLessThan(8)
    expect(r.max).toBeGreaterThan(20)
    expect(r.max).toBeLessThan(100)
  })
})

describe('computeSubPaneRange', () => {
  it('returns symmetric zero-centered bounds for histograms', () => {
    const r = computeSubPaneRange(
      { mode: 'histogram', data: [{ time: 10, value: -2 }, { time: 20, value: 0.5 }] },
      0,
      30,
    )
    expect(r).not.toBeNull()
    expect(r!.min).toBeCloseTo(-2.3)
    expect(r!.max).toBeCloseTo(2.3)
  })

  it('preserves tiny nonzero line spans without flat floor blow-up', () => {
    const r = computeSubPaneRange(
      { mode: 'line', data: [{ time: 10, value: 0.0001 }, { time: 20, value: 0.0002 }] },
      0,
      30,
    )
    expect(r).not.toBeNull()
    expect(r!.max - r!.min).toBeCloseTo(0.000124, 8)
  })
})

describe('drawOverlays', () => {
  it('breaks step path across null values', () => {
    const moves: number[][] = []
    const lines: number[][] = []
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      setLineDash: vi.fn(),
      stroke: vi.fn(),
      moveTo: vi.fn((x: number, y: number) => moves.push([x, y])),
      lineTo: vi.fn((x: number, y: number) => lines.push([x, y])),
    }
    const layout = {
      w: 200, h: 100, chartW: 200, chartH: 100,
      pad: { top: 0, right: 0, bottom: 0, left: 0 },
      leftEdge: 0, rightEdge: 100, minVal: 0, maxVal: 10, valRange: 10,
      toX: (t: number) => t,
      toY: (v: number) => v,
    } as ChartLayout

    drawOverlays(ctx as unknown as CanvasRenderingContext2D, layout, [{
      id: 'bid',
      color: '#0f0',
      style: 'step',
      data: [
        { time: 10, value: 2 },
        { time: 20, value: 4 },
        { time: 30, value: null },
        { time: 40, value: 6 },
      ],
    }])

    expect(moves).toEqual([[10, 2], [40, 6]])
    expect(lines).toEqual([[20, 2], [20, 4]])
  })
})

describe('drawMarkers', () => {
  it('tracks label collision separately for above and below positions', () => {
    const labels: string[] = []
    const ctx = {
      save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(),
      moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(), arc: vi.fn(), fill: vi.fn(),
      fillText: vi.fn((text: string) => labels.push(text)),
    }
    const layout = {
      w: 200, h: 120, chartW: 200, chartH: 120,
      pad: { top: 0, right: 0, bottom: 0, left: 0 },
      leftEdge: 0, rightEdge: 100, minVal: 0, maxVal: 10, valRange: 10,
      toX: (t: number) => t, toY: (v: number) => v,
    } as ChartLayout
    drawMarkers(ctx as unknown as CanvasRenderingContext2D, layout, [
      { time: 50, price: 6, position: 'above', shape: 'arrowDown', label: 'S' },
      { time: 50, price: 4, position: 'below', shape: 'arrowUp', label: 'B' },
      { time: 55, price: 4, position: 'below', shape: 'arrowUp', label: 'B2' },
    ], 10, { dotUp: '#0f0', dotDown: '#f00', labelFont: '10px mono' } as never)
    expect(labels).toEqual(['S', 'B'])
  })
})
