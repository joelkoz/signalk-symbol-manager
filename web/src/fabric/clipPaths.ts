// Fabric follows clip paths without checking for loops: if there is one, it runs until
// the memory is full. prepareClipPaths changes a parsed SVG, before Fabric gets it, so
// that every chain of clip paths ends. It never changes the stored symbol.
//
// How Fabric resolves a clip path matters here. It moves the <clipPath> next to the
// element it belongs to, its owner, and reads the shape inside. If that shape has a
// clip path too, its own or one inherited from the groups around the owner, it goes on
// with that one. It finds the owner by its clip-path attribute, from the inside out.

import * as fabric from 'fabric'

const SHAPES = 'path, circle, polygon, polyline, ellipse, rect, line, image, text'

export function prepareClipPaths(doc: Document) {
  inlineStyles(doc)
  makeIdsUnique(doc)
  removeCircularReferences(doc)
  removeEmptyClipPaths(doc)
  separateRepeatedClipPaths(doc)
  markNestedClipPaths(doc)
}

const elementsOf = (doc: Document, name = '*') =>
  Array.from(doc.getElementsByTagNameNS('*', name))

const clippedElements = (doc: Document) => Array.from(doc.querySelectorAll('[clip-path]'))

// The id in a clip-path, read as Fabric reads it.
const clipPathId = (el: Element) =>
  /^url\(['"]?#([^'"]+)['"]?\)/.exec(el.getAttribute('clip-path') || '')?.[1] || ''

const clipPathOf = (doc: Document, el: Element): Element | null =>
  doc.getElementById(clipPathId(el))

const useTarget = (doc: Document, use: Element): Element | null =>
  doc.getElementById((use.getAttribute('xlink:href') || use.getAttribute('href') || '').slice(1))

// The elements that Fabric can take for the owner of a clip path. That includes one in a
// <clipPath> if a <use> draws it.
function possibleOwners(doc: Document) {
  const targets = new Set(elementsOf(doc, 'use').map((use) => useTarget(doc, use)))
  const isUsed = (el: Element | null): boolean =>
    !!el && (targets.has(el) || isUsed(el.parentElement))
  return clippedElements(doc)
    .map((el) => ({ el, isUsed: isUsed(el) }))
    .filter(({ el, isUsed }) => isUsed || !el.closest('clipPath'))
}

let lastId = 0

function setNewId(doc: Document, el: Element): string {
  do lastId++
  while (doc.getElementById(`clip-path-${lastId}`))
  el.setAttribute('id', `clip-path-${lastId}`)
  return `url(#clip-path-${lastId})`
}

// Moves every clip-path and transform in a style to the attribute, so that there is one
// place to look.
function inlineStyles(doc: Document) {
  const property = /(^|[;{])\s*(clip-path|transform)\s*:([^;}]*)/gi
  const inline = (el: Element, declarations: string) => {
    for (const [, , name, value] of declarations.matchAll(property)) {
      if (value.trim()) el.setAttribute(name.toLowerCase(), value.trim())
    }
  }
  const elements = elementsOf(doc)
  for (const style of elementsOf(doc, 'style')) {
    // A space, or the text around a comment could become a new comment or property.
    const css = (style.textContent || '').replace(/\/\*[\s\S]*?\*\//g, ' ')
    const rules = css.split('}').map((rule) => {
      const [selector, declarations = '', nested] = rule.split('{')
      // Like Fabric, leave out the first rule in an @media block.
      if (nested !== undefined && selector.trim().startsWith('@')) return rule
      if (/clip-path|transform/i.test(declarations)) {
        for (const el of elements) {
          // Fabric can't clip the <svg> itself, and does not see styles for it.
          if (el !== doc.documentElement && matches(el, selector)) inline(el, declarations)
        }
      }
      // For the elements that lose their id, see dropId.
      return selector.includes('#') ? `${selector.replace(/#/g, '.id-')},${rule}` : rule
    })
    style.textContent = rules.join('}').replace(property, '$1')
  }
  for (const el of elements) {
    const style = el.getAttribute('style')
    if (!style || !/clip-path|transform/i.test(style)) continue
    inline(el, style)
    el.setAttribute('style', style.replace(property, '$1'))
  }
}

function matches(el: Element, selector: string): boolean {
  try {
    return el.matches(selector.trim())
  } catch {
    return false // not a selector, or one the browser does not know
  }
}

// The styles for the id still apply, by a class.
function dropId(el: Element) {
  const id = el.getAttribute('id')
  if (id) el.setAttribute('class', `${el.getAttribute('class') || ''} id-${id}`.trim())
  el.removeAttribute('id')
}

// Gives every clip path a new id, and removes references to clip paths that don't exist.
// While Fabric fills in each <use>, elements and their ids are copied and removed. An id
// that is there twice could then come to mean something else than it does now.
function makeIdsUnique(doc: Document) {
  // If an id is used twice, Fabric takes the last clip path that has it.
  const clipPaths = new Map(
    elementsOf(doc, 'clipPath').map((el) => [el.getAttribute('id') || '', el])
  )
  const references = new Map<Element, string>()
  clipPaths.delete('')
  elementsOf(doc, 'clipPath').forEach(dropId)
  for (const el of clipPaths.values()) references.set(el, setNewId(doc, el))
  for (const el of clippedElements(doc)) {
    const clipPath = clipPaths.get(clipPathId(el))
    if (clipPath) el.setAttribute('clip-path', references.get(clipPath)!)
    else el.removeAttribute('clip-path')
  }

  const uses = elementsOf(doc, 'use')
  if (uses.length === 0) return
  uses.forEach((use) => use.replaceChildren())
  const seen = new Set<string>()
  for (const el of elementsOf(doc)) {
    const id = el.getAttribute('id')
    if (!id) continue
    // A gradient is looked up among gradients, so it can share its id.
    if (seen.has(id) && !el.localName.endsWith('Gradient')) dropId(el)
    seen.add(id)
  }
  // Fabric stops filling in at the first one without a target.
  uses.filter((use) => !useTarget(doc, use)).forEach((use) => use.remove())
}

// An element can't be drawn with something that contains it, directly or through other
// references. SVG ignores such a reference. It also matters for a <use>, which can put a
// clip path inside itself, and for a gradient based on another.
function removeCircularReferences(doc: Document) {
  const done = new Set<Element>()
  const open: Element[] = []
  const visit = (el: Element) => {
    if (done.has(el)) return
    open.push(el)
    for (const child of Array.from(el.children)) visit(child)
    for (const name of ['clip-path', 'xlink:href', 'href']) {
      const target: Element | null =
        name === 'clip-path'
          ? clipPathOf(doc, el)
          : doc.getElementById((el.getAttribute(name) || '').slice(1))
      if (!target) continue
      if (!open.some((o) => target.contains(o))) visit(target)
      else if (name !== 'clip-path' && el.localName === 'use') el.remove()
      else el.removeAttribute(name)
    }
    open.pop()
    done.add(el)
  }
  visit(doc.documentElement)
}

// Fabric can't load an element with a clip path that has no shapes.
function removeEmptyClipPaths(doc: Document) {
  for (const el of clippedElements(doc)) {
    if (!clipPathOf(doc, el)?.querySelector(`${SHAPES}, use`)) el.removeAttribute('clip-path')
  }
}

// When an element and a group around it have the same clip path, which is valid, Fabric
// never gets past the inner one in its search for the owner. So that one gets a copy.
function separateRepeatedClipPaths(doc: Document) {
  for (const { el, isUsed } of possibleOwners(doc)) {
    const outer = el.parentElement?.closest('[clip-path]')
    const isRepeated = outer?.getAttribute('clip-path') === el.getAttribute('clip-path')
    // A <use> can put its target in a group with the same clip path.
    if (isRepeated || isUsed) copyClipPath(doc, el, clipPathOf(doc, el)!)
  }
}

function copyClipPath(doc: Document, el: Element, clipPath: Element): Element {
  const copy = clipPath.cloneNode(true) as Element
  doc.documentElement.append(copy)
  el.setAttribute('clip-path', setNewId(doc, copy))
  return copy
}

// If the shape in a clip path has its own clip path, Fabric looks for an owner that isn't
// there, and fails. It does it right if the <clipPath> has a clip-path attribute, except
// that it leaves out the transforms between the two. A copy gets those.
function markNestedClipPaths(doc: Document) {
  const originals = new Map(
    elementsOf(doc, 'clipPath').map((el) => [el.getAttribute('id'), el.cloneNode(true) as Element])
  )
  const clipPaths = new Set(possibleOwners(doc).map(({ el }) => clipPathOf(doc, el)!))
  // This also visits the ones that are added on the way.
  for (const clipPath of clipPaths) {
    const next = clipPathOf(doc, clipPath)
    const shapes = clipPath.querySelectorAll(`${SHAPES}, use`)
    // With more shapes, Fabric ignores their clip paths.
    const clipped = shapes.length === 1 ? shapes[0].closest('[clip-path]') : null
    if (!clipped || clipped === clipPath || !clipPath.contains(clipped)) {
      if (next) clipPaths.add(next)
      continue
    }
    // Fabric would use only one of the two, and saving would drop the other.
    if (next) throw new Error('A clip path and the shape in it both have a clip path.')

    let transform = ''
    for (let el = clipped; clipPath.contains(el); el = el.parentElement!) {
      transform = `${el.getAttribute('transform') || ''} ${transform}`
    }
    if (transform.trim()) {
      // The whole chain is placed relative to the shape.
      let el = clipped
      let original = originals.get(clipPathId(el))
      while (original) {
        el = copyClipPath(doc, el, original)
        el.setAttribute('transform', `${transform}${original.getAttribute('transform') || ''}`)
        original = originals.get(clipPathId(el))
      }
    }
    clipPaths.add(clipPathOf(doc, clipped)!)
    clipPath.setAttribute('clip-path', clipped.getAttribute('clip-path')!)
  }
}

// Fabric can't clip a clip path with more than one shape, and ignores the clip paths of
// those shapes. Saving would drop them, so an SVG that has any can't be edited.
export function rejectUnsupportedClipPaths(object: fabric.FabricObject) {
  const { clipPath } = object
  if (!clipPath) return
  if (
    clipPath instanceof fabric.Group &&
    // What is left of a reference that Fabric has not followed
    clipPath.getObjects().some((shape) => typeof shape.clipPath === 'string')
  ) {
    throw new Error('A clip path with several shapes is combined with another clip path.')
  }
  rejectUnsupportedClipPaths(clipPath as fabric.FabricObject)
}
