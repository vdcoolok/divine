import { drawDom } from './dom-snapshot'
import { eagerLoadImages } from '../../lib/loadPageImages.ts'

export type PagePicture = {
  canvas: HTMLCanvasElement
  scale: number
  left: number
  top: number
  width: number
  height: number
  version: number
  scroller: HTMLElement
}

const MAX_SIDE = 2400
const MAX_PIXELS = 800_000
const SETTLE_MS = 180
const MAX_WAIT_MS = 900
const BAND_MARGIN = 320
const SCROLL_SETTLE_MS = 200
const EMPTY = { left: 1e9, top: 1e9, right: -1e9, bottom: -1e9 }
const MUTATED = [
  'class',
  'style',
  'src',
  'srcset',
  'hidden',
  'disabled',
  'aria-hidden',
  'aria-busy',
  'open',
  'width',
  'height',
  'data-state',
  'data-theme',
  'data-theme-mode',
]

let bound: HTMLElement | null = null
let canvas: HTMLCanvasElement | null = null
let ctx: CanvasRenderingContext2D | null = null
let scale = 1
let left = 0
let top = 0
let width = 0
let height = 0
let version = 0
let hasPicture = false
let dirty = true
let capturing = false
let timer = 0
let firstDirtyAt = 0
let observer: MutationObserver | null = null
let rootObserver: MutationObserver | null = null
let resizeObserver: ResizeObserver | null = null
let scrollTimer = 0
let listening = false
const listeners = new Set<() => void>()

function invalidate() {
  dirty = true
  const now = performance.now()
  if (!firstDirtyAt) firstDirtyAt = now
  if (capturing || !bound) return
  if (timer) clearTimeout(timer)
  const elapsed = now - firstDirtyAt
  const wait = elapsed >= MAX_WAIT_MS ? 0 : Math.max(0, Math.min(SETTLE_MS, MAX_WAIT_MS - elapsed))
  timer = window.setTimeout(() => {
    timer = 0
    if (dirty) capture()
  }, wait)
}

function onNestedScroll(event: Event) {
  const target = event.target
  if (!(target instanceof Element) || !bound) return
  if (target === bound) return
  if (bound.contains(target)) invalidate()
}

function onBoundScroll() {
  dirty = true
  if (scrollTimer) clearTimeout(scrollTimer)
  scrollTimer = window.setTimeout(() => {
    scrollTimer = 0
    if (dirty && !capturing) capture()
  }, SCROLL_SETTLE_MS)
}

function ensureListeners() {
  if (listening) return
  listening = true
  window.addEventListener('resize', invalidate, { passive: true })
  window.addEventListener('scroll', onNestedScroll, { capture: true, passive: true })
  if (typeof document !== 'undefined' && document.fonts) {
    const fonts = document.fonts as FontFaceSet & { addEventListener?: (type: string, fn: () => void) => void }
    if (typeof fonts.addEventListener === 'function') fonts.addEventListener('loadingdone', invalidate)
    fonts.ready?.then(invalidate).catch(() => {})
  }
  const html = document.documentElement
  rootObserver = new MutationObserver(invalidate)
  rootObserver.observe(html, { attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-theme-mode', 'data-pop-pattern', 'data-pop-flat'] })
}

function bind(el: HTMLElement) {
  if (bound) bound.removeEventListener('scroll', onBoundScroll)
  if (scrollTimer) {
    clearTimeout(scrollTimer)
    scrollTimer = 0
  }
  observer?.disconnect()
  resizeObserver?.disconnect()
  bound = el
  el.addEventListener('scroll', onBoundScroll, { passive: true })
  ensureListeners()
  observer = new MutationObserver(invalidate)
  observer.observe(el, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: MUTATED })
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(invalidate)
    resizeObserver.observe(el)
  }
  dirty = true
  hasPicture = false
  version = 0
  if (timer) {
    clearTimeout(timer)
    timer = 0
  }
  firstDirtyAt = 0
}

function snapshot(): PagePicture | null {
  if (!bound || !canvas) return null
  return { canvas, scale, left, top, width, height, version, scroller: bound }
}

function capture(): PagePicture | null {
  const el = document.querySelector<HTMLElement>('.content')
  if (!el || !el.isConnected) return null
  if (el !== bound) bind(el)
  if (capturing) return snapshot()
  capturing = true
  try {
    const rect = el.getBoundingClientRect()
    const fullWidth = Math.max(1, el.clientWidth)
    const fullHeight = Math.max(el.scrollHeight, el.clientHeight)
    if (fullWidth < 2 || fullHeight < 2) return null
    const nextScale = Math.min(1, MAX_SIDE / fullWidth, MAX_SIDE / fullHeight, Math.sqrt(MAX_PIXELS / (fullWidth * fullHeight)))
    const pixelWidth = Math.max(1, Math.ceil(fullWidth * nextScale))
    const pixelHeight = Math.max(1, Math.ceil(fullHeight * nextScale))
    const nextCanvas = canvas ?? (canvas = document.createElement('canvas'))
    if (nextCanvas.width !== pixelWidth || nextCanvas.height !== pixelHeight) {
      nextCanvas.width = pixelWidth
      nextCanvas.height = pixelHeight
      ctx = null
    }
    if (!ctx) ctx = nextCanvas.getContext('2d')
    if (!ctx) return null
    const scrollLeft = el.scrollLeft
    const scrollTop = el.scrollTop
    const originLeft = rect.left - scrollLeft
    const originTop = rect.top - scrollTop
    const band = {
      left: rect.left - BAND_MARGIN,
      top: rect.top - BAND_MARGIN,
      right: rect.right + BAND_MARGIN,
      bottom: rect.bottom + BAND_MARGIN,
    }
    eagerLoadImages(el, band)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, pixelWidth, pixelHeight)
    ctx.setTransform(nextScale, 0, 0, nextScale, 0, 0)
    const background = getComputedStyle(document.body).backgroundColor
    ctx.fillStyle = background && background !== 'rgba(0, 0, 0, 0)' && background !== 'transparent' ? background : '#0a0a0a'
    ctx.fillRect(0, 0, fullWidth, fullHeight)
    let stale = false
    drawDom(ctx, el, {
      origin: { left: originLeft, top: originTop },
      region: { left: originLeft, top: originTop, right: originLeft + fullWidth, bottom: originTop + fullHeight },
      pinnedIn: EMPTY,
      skip: (node) => {
        if (node.hasAttribute('data-glass-skip') || !!node.closest('[data-glass-host]')) return true
        if (node instanceof HTMLImageElement) {
          const r = node.getBoundingClientRect()
          if (r.right < band.left || r.left > band.right || r.bottom < band.top || r.top > band.bottom) return true
        }
        return false
      },
      onStale: () => {
        stale = true
      },
    })
    left = rect.left
    top = rect.top
    width = fullWidth
    height = fullHeight
    scale = nextScale
    version += 1
    const first = !hasPicture
    hasPicture = true
    dirty = stale
    firstDirtyAt = stale ? performance.now() : 0
    if (!first) for (const listener of [...listeners]) listener()
    return snapshot()
  } finally {
    capturing = false
    if (dirty && bound) invalidate()
  }
}

export function getPagePicture(): PagePicture | null {
  const el = bound?.isConnected && bound.classList.contains('content') ? bound : document.querySelector<HTMLElement>('.content')
  if (!el || !el.isConnected) return null
  if (el !== bound) bind(el)
  if (!hasPicture) return capture()
  if (dirty && !timer && !capturing) invalidate()
  return snapshot()
}

export function subscribePagePicture(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
