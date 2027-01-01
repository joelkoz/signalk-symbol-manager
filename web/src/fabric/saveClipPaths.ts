// Corrects how Fabric writes clip paths. It doesn't write the clip path of a clip path,
// and throws because that one has no id. And it leaves out where a text in a clip path is.
// Written for Fabric 7.4; the tests that save and reopen clip paths show if it still fits.

import * as fabric from 'fabric'

type Clip = fabric.FabricObject & { clipPathId?: string }

// The part of Fabric that writes an object, with its clip path. All shapes share it.
type Writer = {
  _createBaseSVGMarkup(this: fabric.FabricObject, ...args: unknown[]): string
}

let lastId = 0

// The clip paths inside this one. A clip path is placed relative to what it clips, and
// that is also how a browser reads a clip-path on the shape in a <clipPath>.
function writeInnerClipPaths(clipPath: Clip): string {
  const inner = clipPath.clipPath as Clip | undefined
  if (!inner) return ''
  inner.clipPathId = `INNER_CLIPPATH_${++lastId}`
  // Fabric adds a transform to a path, to put its center at (0, 0). Undo that for the
  // inner clip path, which is relative to the center.
  const offset =
    clipPath instanceof fabric.Path
      ? `transform="translate(${clipPath.pathOffset.x} ${clipPath.pathOffset.y})" `
      : ''
  return (
    writeInnerClipPaths(inner) +
    `<clipPath id="${inner.clipPathId}" ${offset}>\n${inner.toClipPathSVG()}</clipPath>\n`
  )
}

const writer = fabric.FabricObject.prototype as unknown as Writer
const write = writer._createBaseSVGMarkup
writer._createBaseSVGMarkup = function (...args) {
  const clipPath = this.clipPath as Clip | undefined
  const inner = clipPath ? writeInnerClipPaths(clipPath) : ''
  const svg = write.apply(this, args)
  // Next to the outer one, as a <clipPath> can't contain another.
  return inner ? svg.replace(`<clipPath id="${clipPath!.clipPathId}"`, (tag) => inner + tag) : svg
}

const text = fabric.FabricText.prototype
const writeText = text.toClipPathSVG
text.toClipPathSVG = function (...args) {
  const place = this.getSvgTransform(true) + this.getSvgCommons()
  return writeText.apply(this, args).replace('<text ', (tag) => tag + place)
}
