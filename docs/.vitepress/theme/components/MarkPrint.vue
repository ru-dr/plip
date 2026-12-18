<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

const props = defineProps<{ variant?: 'mark' | 'one' }>()
const canvas = ref<HTMLCanvasElement | null>(null)

// Geometry of plip-2d-*.svg (512 x 512 viewBox).
const MARK = [
  { cx: 336, cy: 170, r: 132 },
  { cx: 96, cy: 250, r: 72 },
  { cx: 226, cy: 392, r: 92 },
]
const ONE = [{ cx: 256, cy: 256, r: 200 }]

type Dot = {
  b: number
  u: number
  v: number
  size: number
  color: string
  pale: boolean
}
type Ripple = { x: number; y: number; t: number }

const SKY = [159, 216, 255]
const LAV = [201, 139, 255]
const PINK = [255, 158, 199]
const DEEP = [42, 16, 102]
const WHITE = [255, 255, 255]

const mix = (a: number[], b: number[], k: number) => a.map((v, i) => v + (b[i] - v) * k)
const rgb = (c: number[]) => `rgb(${c.map((v) => Math.round(v)).join(',')})`
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))

let cleanup = () => {}

onMounted(() => {
  const el = canvas.value
  if (!el) return
  const ctx = el.getContext('2d')
  if (!ctx) return
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const shapes = props.variant === 'one' ? ONE : MARK

  let W = 0
  let H = 0
  let dpr = 1
  let scale = 1
  let ox = 0
  let oy = 0
  let pitch = 9
  let dots: Dot[] = []
  let ripples: Ripple[] = []
  let raf = 0
  let visible = true
  let last = performance.now()
  const ptr = { x: -1e4, y: -1e4 }
  const T0 = performance.now()

  const bubbleAt = (i: number, t: number) => {
    const s = shapes[i]
    const bob = reduced ? 0 : Math.sin(t * 0.55 + i * 2.1) * 5
    return { x: ox + s.cx * scale, y: oy + s.cy * scale + bob, r: s.r * scale }
  }

  const build = () => {
    const rect = el.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    dpr = Math.min(2, window.devicePixelRatio || 1)
    W = rect.width
    H = rect.height
    el.width = Math.round(W * dpr)
    el.height = Math.round(H * dpr)

    const minX = Math.min(...shapes.map((s) => s.cx - s.r))
    const maxX = Math.max(...shapes.map((s) => s.cx + s.r))
    const minY = Math.min(...shapes.map((s) => s.cy - s.r))
    const maxY = Math.max(...shapes.map((s) => s.cy + s.r))
    const pad = 16
    scale = Math.min((W - pad * 2) / (maxX - minX), (H - pad * 2) / (maxY - minY))
    ox = (W - (maxX - minX) * scale) / 2 - minX * scale
    oy = (H - (maxY - minY) * scale) / 2 - minY * scale

    pitch = clamp(Math.round(Math.min(W, H) / 70), 6, 11)
    const half = pitch / 2
    dots = []
    const span = maxX - minX + (maxY - minY)

    shapes.forEach((s, b) => {
      const r = s.r * scale
      const cx = ox + s.cx * scale
      const cy = oy + s.cy * scale
      const rowH = pitch * 0.866
      for (let y = -r, row = 0; y <= r; y += rowH, row++) {
        for (let x = -r + (row % 2 ? half : 0); x <= r; x += pitch) {
          const d = Math.hypot(x, y) / r
          if (d > 1) continue
          const u = x / r
          const v = y / r

          const nz = Math.sqrt(Math.max(0, 1 - d * d))
          const light = clamp(0.5 + 0.42 * (u * 0.62 - v * 0.62) * 0.9 + 0.25 * nz - 0.18)
          const rim = Math.pow(d, 6)

          const gx = (cx + x - (ox + minX * scale)) / scale
          const gy = (cy + y - (oy + minY * scale)) / scale
          const g = clamp((gx + gy) / span)
          const base = g < 0.5 ? mix(SKY, LAV, g / 0.5) : mix(LAV, PINK, (g - 0.5) / 0.5)

          let c = light < 0.5 ? mix(DEEP, base, clamp(light / 0.5 + 0.15)) : mix(base, WHITE, (light - 0.5) * 0.7)
          c = mix(c, DEEP, rim * 0.5)

          const ang = Math.atan2(v, u)
          const pale = Math.abs(d - 0.7) < 0.075 && ang > -Math.PI * 0.44 && ang < -Math.PI * 0.06
          if (pale) c = WHITE

          const edge = clamp((1 - d) / 0.12)
          const size = half * (0.62 + 0.4 * (pale ? 1 : light)) * (0.45 + 0.55 * edge)

          dots.push({ b, u, v, size, color: rgb(c), pale })
        }
      }
    })
    frame(0)
  }

  const frame = (dt: number) => {
    const t = (performance.now() - T0) / 1000
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)

    ripples = ripples.filter((r) => (r.t += dt) < 1.6)
    const bubbles = shapes.map((_, i) => bubbleAt(i, t))
    const reach = 90

    for (const d of dots) {
      const bb = bubbles[d.b]
      let x = bb.x + d.u * bb.r
      let y = bb.y + d.v * bb.r
      let s = d.size

      if (!reduced) {
        s *= 0.9 + 0.1 * Math.sin(t * 1.1 + d.u * 3.1 + d.v * 2.3 + d.b)
      }

      const dx = x - ptr.x
      const dy = y - ptr.y
      const dist = Math.hypot(dx, dy)
      if (dist < reach) {
        const k = 1 - dist / reach
        const push = k * k * 10
        x += (dx / (dist || 1)) * push
        y += (dy / (dist || 1)) * push
        s *= 1 - k * 0.45
      }

      for (const r of ripples) {
        const front = r.t * 520
        const off = Math.abs(Math.hypot(x - r.x, y - r.y) - front)
        if (off < 26) s *= 1 + (1 - off / 26) * 0.7 * (1 - r.t / 1.6)
      }

      if (s < 0.35) continue
      ctx.fillStyle = d.color
      ctx.beginPath()
      ctx.arc(x, y, s, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  const loop = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    frame(dt)
    const busy = !reduced || ripples.length > 0 || ptr.x > -1e3
    raf = visible && busy ? requestAnimationFrame(loop) : 0
  }
  const start = () => {
    if (raf) return
    last = performance.now()
    raf = requestAnimationFrame(loop)
  }

  const local = (e: PointerEvent) => {
    const rect = el.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }
  const onMove = (e: PointerEvent) => {
    Object.assign(ptr, local(e))
    start()
  }
  const onLeave = () => {
    ptr.x = -1e4
    ptr.y = -1e4
    start()
  }
  const onDown = (e: PointerEvent) => {
    ripples.push({ ...local(e), t: 0 })
    start()
  }

  build()
  const ro = new ResizeObserver(() => build())
  ro.observe(el)
  const io = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    if (visible) start()
  })
  io.observe(el)
  el.addEventListener('pointermove', onMove)
  el.addEventListener('pointerleave', onLeave)
  el.addEventListener('pointerdown', onDown)
  start()

  cleanup = () => {
    cancelAnimationFrame(raf)
    ro.disconnect()
    io.disconnect()
    el.removeEventListener('pointermove', onMove)
    el.removeEventListener('pointerleave', onLeave)
    el.removeEventListener('pointerdown', onDown)
  }
})

onBeforeUnmount(() => cleanup())
</script>

<template>
  <canvas ref="canvas" class="print" aria-hidden="true" />
</template>

<style scoped>
.print {
  display: block;
  width: 100%;
  height: 100%;
  touch-action: pan-y;
  cursor: crosshair;
}
</style>
