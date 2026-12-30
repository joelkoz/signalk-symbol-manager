// Browser-side SVG helpers used by the preview and the (Phase 1) fill control.

export interface SvgSize {
  width: number | null
  height: number | null
  viewBox: [number, number, number, number] | null
}

function parseLength(v: string | null): number | null {
  if (!v) return null
  const m = /^\s*([0-9]*\.?[0-9]+)/.exec(v)
  return m ? parseFloat(m[1]) : null
}

export function parseSvg(svgText: string): {
  doc: Document
  svg: SVGSVGElement | null
} {
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml')
  const svg = doc.querySelector('svg') as SVGSVGElement | null
  return { doc, svg }
}

export function svgSize(svgText: string): SvgSize {
  const { svg } = parseSvg(svgText)
  if (!svg) return { width: null, height: null, viewBox: null }
  const width = parseLength(svg.getAttribute('width'))
  const height = parseLength(svg.getAttribute('height'))
  const vbRaw = svg.getAttribute('viewBox')
  let viewBox: [number, number, number, number] | null = null
  if (vbRaw) {
    const p = vbRaw.trim().split(/[\s,]+/).map(Number)
    if (p.length === 4 && p.every((n) => !Number.isNaN(n))) {
      viewBox = [p[0], p[1], p[2], p[3]]
    }
  }
  return { width, height, viewBox }
}

export function nominalSize(svgText: string): { width: number; height: number } | null {
  const s = svgSize(svgText)
  if (s.width && s.height) return { width: s.width, height: s.height }
  if (s.viewBox) return { width: s.viewBox[2], height: s.viewBox[3] }
  return null
}

// Pixels per CSS length unit.
const PX_PER_UNIT: Record<string, number> = {
  '': 1,
  px: 1,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
  pt: 96 / 72,
  pc: 16
}

// A width/height attribute in pixels, or null if it is missing, zero, or relative
// (`100%`, `2em`).
function toPixels(v: string | null): number | null {
  const m = /^\s*\+?(\d*\.?\d+(?:e[+-]?\d+)?)\s*([a-z]*)\s*$/i.exec(v ?? '')
  const perUnit = m && PX_PER_UNIT[m[2].toLowerCase()]
  return m && perUnit ? round2(Number(m[1]) * perUnit) || null : null
}

const round2 = (n: number) => Math.round(n * 100) / 100

// The size in pixels to use for an SVG: its own width and height where it has them,
// else its viewBox (keeping the proportions), else the CSS default of 300x150.
export function pixelSize(
  widthAttr: string | null,
  heightAttr: string | null,
  viewBox: [number, number, number, number] | null
): { width: number; height: number } {
  const w = toPixels(widthAttr)
  const h = toPixels(heightAttr)
  const vb = viewBox && viewBox[2] > 0 && viewBox[3] > 0 ? viewBox : null
  if (vb) {
    const ratio = vb[2] / vb[3]
    return {
      width: w ?? round2(h ? h * ratio : vb[2]),
      height: h ?? round2(w ? w / ratio : vb[3])
    }
  }
  return { width: w ?? 300, height: h ?? 150 }
}

// Give the SVG a plain pixel width and height. Browsers, the server and the visual
// editor each read a missing or non-pixel size differently, and then disagree about
// where the anchor is. Markup that already has a pixel size is returned unchanged.
export function withPixelSize(svgText: string): {
  svg: string
  width: number
  height: number
} {
  const { doc, svg } = parseSvg(svgText)
  if (!svg) return { svg: svgText, ...pixelSize(null, null, null) }
  const attrs = [svg.getAttribute('width'), svg.getAttribute('height')]
  const size = pixelSize(attrs[0], attrs[1], svgSize(svgText).viewBox)
  const isPlain = (v: string | null) =>
    /^\s*\d*\.?\d+(px)?\s*$/i.test(v ?? '') && Number.parseFloat(v!) > 0
  if (attrs.every(isPlain)) return { svg: svgText, ...size }
  svg.setAttribute('width', String(size.width))
  svg.setAttribute('height', String(size.height))
  return { svg: new XMLSerializer().serializeToString(doc), ...size }
}

type Size = { width: number; height: number }

// Anchor fields for the center of an image.
export function centerAnchor(size: Size): { x: string; y: string } {
  return { x: String(round2(size.width / 2)), y: String(round2(size.height / 2)) }
}

// The anchor after the image is replaced: it follows the center, unless the user
// has set an anchor of their own.
export function followCenter(
  anchor: { x: string; y: string },
  before: Size,
  after: Size
): { x: string; y: string } {
  const old = centerAnchor(before)
  return anchor.x === old.x && anchor.y === old.y ? centerAnchor(after) : anchor
}

// Recolor elements matching the template's fillTarget selector. Returns the new
// SVG markup, or the original if nothing matched.
export function applyFill(svgText: string, selector: string, color: string): string {
  const { doc, svg } = parseSvg(svgText)
  if (!svg) return svgText
  let matched = false
  try {
    svg.querySelectorAll(selector).forEach((el) => {
      el.setAttribute('fill', color)
      matched = true
    })
  } catch {
    return svgText
  }
  if (!matched) return svgText
  return new XMLSerializer().serializeToString(doc)
}

// Read the current fill color of the first element matching the selector.
export function currentFill(svgText: string, selector: string): string | null {
  const { svg } = parseSvg(svgText)
  if (!svg) return null
  try {
    const el = svg.querySelector(selector)
    return el ? el.getAttribute('fill') : null
  } catch {
    return null
  }
}

export function svgToDataUrl(svgText: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`
}
