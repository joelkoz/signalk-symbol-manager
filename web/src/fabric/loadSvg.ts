// Loads an SVG into Fabric objects. Everything the editor opens, imports or applies
// from source goes through loadSvgObjects, so that text ends up where the SVG draws it.

import * as fabric from 'fabric'
import { prepareClipPaths, rejectUnsupportedClipPaths } from './clipPaths'
import { dropClipPathIds } from './saveClipPaths'

// Fabric writes the position of a text on a <tspan> per line, but reads it from the
// <text> only. Without a correction, a text it wrote comes back with its left baseline
// at the old center, and its lines joined into one. The correction has to happen while
// the <text> is parsed: Fabric then places gradients, clip paths and transforms
// relative to the result.
const SvgText = {
  async fromElement(...args: Parameters<typeof fabric.FabricText.fromElement>) {
    const text = await fabric.FabricText.fromElement(...args)
    restoreLines(args[0], text)
    restoreDecorationThickness(args[0], text)
    return text
  }
}
fabric.classRegistry.setSVGClass(SvgText, 'text')

export async function loadSvgObjects(svg: string) {
  const doc = new (fabric.getFabricWindow().DOMParser)().parseFromString(svg.trim(), 'text/xml')
  // A parser doesn't throw. Without this, a damaged file would load as an empty drawing.
  if (doc.documentElement?.localName !== 'svg' || doc.querySelector('parsererror')) {
    throw new Error('It is not a valid SVG.')
  }
  prepareClipPaths(doc)
  const { objects, options } = await fabric.parseSVGDocument(doc)
  const loaded = objects.filter(Boolean) as fabric.FabricObject[]
  loaded.forEach(rejectUnsupportedClipPaths)
  loaded.forEach(dropClipPathIds)
  return { objects: loaded, options }
}

interface Line {
  x: number
  y: number
  text: string
}

// A length in an attribute, in pixels. Undefined if there is none that makes sense.
function length(el: Element, name: string, fontSize: number): number | undefined {
  const value = fabric.util.parseUnit(el.getAttribute(name) || '', fontSize)
  return Number.isFinite(value) ? value : undefined
}

// The lines of a <text> made of <tspan>s of which the first has its own x and y, which
// is how Fabric (and Figma, Inkscape, ...) writes them. Undefined for any other <text>;
// Fabric reads those itself.
function readLines(el: Element, fontSize: number): Line[] | undefined {
  const lines: Line[] = []
  let baseline = 0
  let space = '' // between two <tspan>s; part of the text if they are on the same line
  for (const node of Array.from(el.childNodes)) {
    const content = node.textContent ?? ''
    const span = node as Element
    if (node.nodeName === '#comment') continue
    if (span.localName !== 'tspan') {
      if (content.trim()) return undefined
      space += /[\r\n]/.test(content) ? ' ' : content
      continue
    }
    if (!content) continue
    const line = lines[lines.length - 1]
    const x = length(span, 'x', fontSize)
    const y = length(span, 'y', fontSize)
    if (!line && (x === undefined || y === undefined)) return undefined
    const dx = length(span, 'dx', fontSize) ?? (line ? 0 : length(el, 'dx', fontSize)) ?? 0
    const dy = length(span, 'dy', fontSize) ?? (line ? 0 : length(el, 'dy', fontSize)) ?? 0
    baseline = (y ?? baseline) + dy
    // A smaller step down is a subscript or the like, in the same line.
    if (!line || baseline - line.y >= fontSize / 2) {
      lines.push({ x: (x ?? lines[0].x) + dx, y: baseline, text: content })
    } else {
      line.text += space + content
    }
    space = ''
  }
  const keepSpaces =
    el.getAttribute('xml:space') === 'preserve' ||
    /^pre/.test(ownProperty(el, 'white-space') ?? '')
  for (const line of lines) {
    line.text = keepSpaces
      ? line.text.replace(/\r\n?|\n/g, ' ')
      : line.text.replace(/\s+/g, ' ').trim()
  }
  return lines.length ? lines : undefined
}

// How far apart the lines are, and how many rows down each one is from the one before.
// Fabric writes nothing for an empty line, so a gap can span several rows. That shows
// only if the spacing is Fabric's default or another gap is smaller; otherwise the
// lines are just further apart, which looks the same.
function readSpacing(lines: Line[], defaultPitch: number): { pitch: number; steps: number[] } {
  const gaps = lines.slice(1).map((line, i) => line.y - lines[i].y)
  const height = lines[lines.length - 1].y - lines[0].y
  for (const pitch of [defaultPitch, Math.min(...gaps)]) {
    const steps = gaps.map((gap) => Math.round(gap / pitch))
    const fits = gaps.every((gap, i) => steps[i] >= 1 && Math.abs(gap / pitch - steps[i]) < 0.01)
    const rows = steps.reduce((sum, n) => sum + n, 0)
    // Fabric gets very slow with many rows. No label has this many empty ones.
    if (fits && rows <= lines.length + 100) {
      return { pitch: pitch === defaultPitch ? pitch : height / rows, steps }
    }
  }
  // Uneven: spread the lines evenly from the first to the last.
  return { pitch: height / gaps.length, steps: gaps.map(() => 1) }
}

function restoreLines(el: Element, text: fabric.FabricText): void {
  const { fontSize } = text
  const defaultPitch = text.getHeightOfLine(0)
  if (!(defaultPitch > 0)) return // a font size of 0; there is nothing to see
  const lines = readLines(el, fontSize)
  if (!lines) return

  // Fabric has already applied text-anchor, by moving the text left by this share of
  // its width (0, a half or 1).
  const x = (length(el, 'x', fontSize) ?? 0) + (length(el, 'dx', fontSize) ?? 0)
  const shift = Math.round(((x - text.left) / text.width) * 2) / 2 || 0
  const anchor = Math.min(1, Math.max(0, shift))

  const { pitch, steps } = readSpacing(lines, defaultPitch)
  text.set({
    lineHeight: (text.lineHeight * pitch) / defaultPitch,
    text: lines.map((line, i) => (i ? '\n'.repeat(steps[i - 1]) : '') + line.text).join('')
  })

  // Alignment: whichever edge (or the middle) lines up best, the left one if in doubt.
  let row = 0
  const rows = lines.map((line, i) => {
    if (i) row += steps[i - 1]
    const width = text.getLineWidth(row)
    return { row, left: line.x - anchor * width, width }
  })
  const spread = (share: number) => {
    const at = rows.map(({ left, width }) => left + share * width)
    return Math.max(...at) - Math.min(...at)
  }
  const [, textAlign] = (
    [
      [spread(0) - 0.001, 'left'], // Fabric rounds to 4 decimals
      [spread(0.5), 'center'],
      [spread(1), 'right']
    ] as const
  ).reduce((best, next) => (next[0] < best[0] ? next : best))
  text.set({ textAlign })

  // Lines that are not evenly spaced keep their distance from where Fabric puts them.
  // Fabric rounds what it writes to 4 decimals; with fewer here, that can't add up.
  lines.forEach((line, i) => {
    const deltaY = Math.round((line.y - lines[0].y - rows[i].row * pitch) * 1000) / 1000
    if (!deltaY) return
    text.styles[rows[i].row] = Object.fromEntries(
      Array.from(text._textLines[rows[i].row], (_, char) => [char, { deltaY }])
    )
  })

  // Put the start of the first line's baseline where the SVG has it. Fabric centers a
  // text it writes on (0, 0); use exactly that, or its rounding would add up over saves.
  const place = (start: number, size: number) =>
    Math.abs(start + size / 2) < 0.001 ? -size / 2 : start
  const ascent = (text.getHeightOfLine(0) / text.lineHeight) * (1 - text._fontSizeFraction)
  text.set({
    left: place(rows[0].left - text._getLineLeftOffset(0), text.width),
    top: place(lines[0].y - ascent, text.height)
  })
}

// Fabric keeps the thickness of an underline in thousandths of the font size, but reads
// a percentage as pixels. In a text it wrote itself, the percentage is also multiplied by
// the vertical scale; the two ways it asks to preserve spaces are how to tell.
function restoreDecorationThickness(el: Element, text: fabric.FabricText): void {
  const percent = /^([\d.]+)%$/.exec(ownProperty(el, 'text-decoration-thickness') ?? '')
  if (!percent) return
  const isFabrics =
    el.getAttribute('xml:space') === 'preserve' && ownProperty(el, 'white-space') === 'pre'
  const { transformMatrix } = text as unknown as { transformMatrix?: fabric.TMat2D }
  const scale =
    isFabrics && transformMatrix ? Math.abs(fabric.util.qrDecompose(transformMatrix).scaleY) : 1
  text.set({ textDecorationThickness: (Number(percent[1]) * 10) / (scale || 1) })
}

function ownProperty(el: Element, name: string): string | undefined {
  const style = el.getAttribute('style') ?? ''
  const inStyle = new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`).exec(style)
  return (inStyle?.[1] ?? el.getAttribute(name))?.trim()
}
