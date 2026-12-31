// Replaces the drawing on the editor's canvas with edited SVG source.

import * as fabric from 'fabric'
import { withPixelSize } from '../svg'
import { isAnchor } from './helpers'
import { loadSvgObjects } from './loadSvg'

type Size = { W: number; H: number }

const round = (n: number) => Math.round(n * 100) / 100

// `before` is the drawing's size until now; returns its new size. If the source can't
// be used this throws, and the drawing stays as it was. The anchor marker keeps its
// place relative to the image: at the center it stays at the center, at the bottom
// edge it stays there.
export async function applySource(
  canvas: fabric.Canvas,
  source: string,
  before: Size
): Promise<Size> {
  const { svg, width, height } = withPixelSize(source)
  const { objects } = await loadSvgObjects(svg)
  if (objects.length === 0) throw new Error('The SVG source has no drawable shapes.')

  // Objects in a multi-selection have positions relative to it until it is dissolved.
  canvas.discardActiveObject()
  for (const o of canvas.getObjects().slice()) {
    if (!isAnchor(o)) canvas.remove(o)
  }
  for (const o of objects) {
    o.set({ selectable: true })
    canvas.add(o)
  }
  const anchor = canvas.getObjects().find(isAnchor)
  if (anchor) {
    canvas.bringObjectToFront(anchor)
    if (width !== before.W || height !== before.H) {
      anchor.set({
        left: round((anchor.left * width) / before.W),
        top: round((anchor.top * height) / before.H)
      })
      anchor.setCoords()
    }
  }
  return { W: width, H: height }
}
