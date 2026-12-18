import { expect, it, vi } from 'vitest'
import { drawGrid, type GridState } from '../grid'
import type { ChartLayout, LivelinePalette } from '../../types'

function render(minVal: number, maxVal: number, state: GridState, chartH = 300, h = 300) {
  const valRange = maxVal - minVal
  const layout = {
    minVal, maxVal, valRange, w: 400, h, chartH, chartW: 400,
    pad: { left: 0, right: 0, top: 0, bottom: 0 },
    toY: (value: number) => (maxVal - value) * chartH / valRange,
  } as ChartLayout
  const ctx = {
    globalAlpha: 1, setLineDash: vi.fn(), save: vi.fn(), restore: vi.fn(),
    beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), fillText: vi.fn(),
  }
  drawGrid(ctx as unknown as CanvasRenderingContext2D, layout, {} as LivelinePalette, String, state, 16)
  return ctx.fillText.mock.calls.map(([label]) => Number(label))
}

it.each([[0.000118, 0.000142], [-0.000142, -0.000118], [1.085, 1.087], [0, 100]])(
  'keeps distinct tick values across %d to %d', (min, max) => {
    const state: GridState = { interval: 0, labels: new Map() }
    const labels = render(min, max, state)
    expect(new Set(labels).size).toBeGreaterThanOrEqual(3)
    expect(labels.every(value => value >= min && value <= max)).toBe(true)
    const size = state.labels.size
    render(min, max, state)
    expect(state.labels.size).toBe(size)
  },
)

it('skips non-finite and denormal scales without hanging or corrupting state', () => {
  const state: GridState = { interval: 1, labels: new Map([[1, 1]]) }
  expect(render(-Number.MAX_VALUE, Number.MAX_VALUE, state)).toEqual([])
  expect(render(0, Number.MIN_VALUE, state)).toEqual([])
  expect(state.labels).toEqual(new Map([[1, 1]]))
})

it('respects layout.chartH instead of h - pad.top - pad.bottom', () => {
  const state: GridState = { interval: 0, labels: new Map() }
  const labels = render(0, 100, state, 180, 300)
  expect(labels.length).toBeGreaterThan(0)
  expect(labels.every(value => value >= 0 && value <= 100)).toBe(true)
})
