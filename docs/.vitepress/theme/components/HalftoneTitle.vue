<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

const props = defineProps<{ lines: string[]; max?: number }>()
const canvas = ref<HTMLCanvasElement | null>(null)

type Dot = { x: number; y: number; r: number; heat: number }

let cleanup = () => {}

onMounted(async () => {
  const el = canvas.value
  if (!el) return
  const ctx = el.getContext('2d')
  if (!ctx) return

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  let dots: Dot[] = []
  let W = 0
  let H = 0
  let dpr = 1
  let pitch = 6
  let ink = '#1a1a18'
  let bubble = '#c98bff'
  let raf = 0
  let running = false
  const ptr = { x: -1e4, y: -1e4 }

  const family = getComputedStyle(el).fontFamily || 'sans-serif'
  try {
    await document.fonts.load(`500 100px ${family}`)
  } catch {}

  const build = () => {
    const w = el.parentElement?.getBoundingClientRect().width ?? 0
    if (!w) return
    const cs = getComputedStyle(el)
    ink = cs.color || ink
    bubble = cs.getPropertyValue('--p-bubble').trim() || bubble
    dpr = Math.min(2, window.devicePixelRatio || 1)

    const probe = document.createElement('canvas').getContext('2d')!
    probe.font = `500 100px ${family}`
    const widest = Math.max(...props.lines.map((l) => probe.measureText(l).width))
    const size = Math.min(props.max ?? 200, (100 * w) / (widest * 1.02))
    const lead = size * 0.94
    W = w
    H = Math.ceil(lead * (props.lines.length - 1) + size * 1.06)
    el.width = Math.round(W * dpr)
    el.height = Math.round(H * dpr)
    el.style.width = `${W}px`
    el.style.height = `${H}px`

    const off = document.createElement('canvas')
    off.width = Math.ceil(W)
    off.height = Math.ceil(H)
    const o = off.getContext('2d', { willReadFrequently: true })!
    o.font = `500 ${size}px ${family}`
    o.letterSpacing = `${-size * 0.02}px`
    o.fillStyle = '#000'
    props.lines.forEach((l, i) => o.fillText(l, 0, lead * i + size * 0.8))
    const img = o.getImageData(0, 0, off.width, off.height).data

    pitch = Math.max(3.5, size / 21)
    const half = pitch / 2
    dots = []
    for (let y = half; y < H; y += pitch) {
      for (let x = half; x < W; x += pitch) {
        let sum = 0
        let n = 0
        for (let yy = Math.floor(y - half); yy < y + half; yy += 1) {
          for (let xx = Math.floor(x - half); xx < x + half; xx += 1) {
            if (xx < 0 || yy < 0 || xx >= off.width || yy >= off.height) continue
            sum += img[(yy * off.width + xx) * 4 + 3]
            n++
          }
        }
        const cover = n ? sum / (n * 255) : 0
        if (cover > 0.05) dots.push({ x, y, r: Math.min(half * 1.08, Math.sqrt(cover) * half * 1.12), heat: 0 })
      }
    }
    draw()
  }

  const draw = () => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)
    const reach = pitch * 7
    let active = false
    for (const d of dots) {
      const dx = d.x - ptr.x
      const dy = d.y - ptr.y
      const dist = Math.hypot(dx, dy)
      const target = dist < reach ? 1 - dist / reach : 0
      d.heat += (target - d.heat) * (target > d.heat ? 0.35 : 0.06)
      if (d.heat < 0.003) d.heat = 0
      if (d.heat > 0) active = true
    }
    ctx.fillStyle = ink
    ctx.beginPath()
    for (const d of dots) {
      if (d.heat > 0.12) continue
      ctx.moveTo(d.x + d.r, d.y)
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2)
    }
    ctx.fill()
    for (const d of dots) {
      if (d.heat <= 0.12) continue
      const r = d.r * (1 + d.heat * 0.55)
      ctx.fillStyle = bubble
      ctx.beginPath()
      ctx.arc(d.x, d.y, r, 0, Math.PI * 2)
      ctx.fill()
      if (r > 2.4) {
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = Math.max(0.8, r * 0.18)
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.arc(d.x, d.y, r * 0.62, -Math.PI * 0.42, -Math.PI * 0.08)
        ctx.stroke()
      }
    }
    return active
  }

  const loop = () => {
    const active = draw()
    if (active) raf = requestAnimationFrame(loop)
    else running = false
  }

  const wake = () => {
    if (running || reduced) return
    running = true
    raf = requestAnimationFrame(loop)
  }

  const onMove = (e: PointerEvent) => {
    const b = el.getBoundingClientRect()
    ptr.x = e.clientX - b.left
    ptr.y = e.clientY - b.top
    wake()
  }
  const onLeave = () => {
    ptr.x = -1e4
    ptr.y = -1e4
    wake()
  }

  build()
  const ro = new ResizeObserver(() => build())
  if (el.parentElement) ro.observe(el.parentElement)
  const mo = new MutationObserver(() => build())
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  el.addEventListener('pointermove', onMove)
  el.addEventListener('pointerleave', onLeave)

  cleanup = () => {
    cancelAnimationFrame(raf)
    ro.disconnect()
    mo.disconnect()
    el.removeEventListener('pointermove', onMove)
    el.removeEventListener('pointerleave', onLeave)
  }
})

onBeforeUnmount(() => cleanup())
</script>

<template>
  <span class="halftone">
    <canvas ref="canvas" aria-hidden="true" />
    <span class="sr">{{ lines.join(' ') }}</span>
  </span>
</template>

<style scoped>
.halftone {
  display: block;
  position: relative;
  width: 100%;
  color: var(--p-ink);
  font-family: var(--vp-font-family-base);
}
canvas {
  display: block;
  touch-action: pan-y;
}
.sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
</style>
