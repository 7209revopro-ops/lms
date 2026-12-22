/* Renders Dee, the app's helper character (a fox cub in a Delta hoodie), as PNG layers (assets/buddy).
   A small ray marcher over signed distance shapes: no dependencies.
     node scripts/render-buddy.mjs <name> [size]      one layer
     node scripts/render-buddy.mjs all [size]         every layer, in parallel
   Layers share one camera, so the app stacks them and moves each on its own:
   body, arm (the one that waves), and the head at five turns, each with its
   eyes open and shut, plus a happy face. */
import { deflateSync, crc32 } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'buddy')
const YAWS = [-30, -15, 0, 15, 30]
const LAYERS = {
  body: { parts: 'body' }, arm: { parts: 'arm' },
  ...Object.fromEntries(YAWS.flatMap((y, i) => [
    [`head${i}`, { parts: 'head', yaw: y, face: 'open' }],
    [`blink${i}`, { parts: 'head', yaw: y, face: 'blink' }],
  ])),
  happy: { parts: 'head', yaw: 0, face: 'happy' },
  preview: { parts: 'body arm head', yaw: -15, face: 'open', bg: [0, 0.34, 0.72] },
  preview2: { parts: 'body arm head', yaw: 0, face: 'happy', bg: [0.95, 0.96, 0.98] },
}

const name = process.argv[2] ?? 'all'
const SIZE = +(process.argv[3] ?? 432)
if (name === 'all') {
  mkdirSync(OUT, { recursive: true })
  const names = Object.keys(LAYERS).filter(n => !n.startsWith('preview'))
  let next = 0, live = 0, failed = 0
  const go = () => {
    while (live < 7 && next < names.length) {
      const n = names[next++]; live++
      spawn(process.execPath, [fileURLToPath(import.meta.url), n, String(SIZE)], { stdio: 'inherit' })
        .on('exit', c => { live--; if (c) failed++; if (next >= names.length && !live) process.exit(failed ? 1 : 0); go() })
    }
  }
  go()
} else {
  const L = LAYERS[name]
  if (!L) { console.error('no such layer', name); process.exit(1) }
  const out = process.argv[4] ?? join(OUT, `${name}.png`)
  writeFileSync(out, png(render(L), SIZE, SIZE))
  console.log('wrote', out)
}

/* ---------- the scene ---------- */

function render(L) {
  const has = { body: L.parts.includes('body'), arm: L.parts.includes('arm'), head: L.parts.includes('head') }
  const yaw = (L.yaw ?? 0) * Math.PI / 180, roll = -yaw * 0.16
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cr = Math.cos(roll), sr = Math.sin(roll)
  /* The eyes lead the head a little, so a turned head looks that way. */
  const gx = Math.sin(yaw) * 0.07, gy = 0
  const face = L.face ?? 'open'
  let mat = 0, qx = 0, qy = 0, qz = 0 // material and head-local point of the last sdf() hit

  const ell = (x, y, z, rx, ry, rz) => {
    const k0 = Math.hypot(x / rx, y / ry, z / rz), k1 = Math.hypot(x / (rx * rx), y / (ry * ry), z / (rz * rz))
    return k1 < 1e-9 ? -Math.min(rx, ry, rz) : k0 * (k0 - 1) / k1
  }
  const cap = (x, y, z, ax, ay, az, bx, by, bz, r) => {
    const px = x - ax, py = y - ay, pz = z - az, dx = bx - ax, dy = by - ay, dz = bz - az
    const h = Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz)))
    return Math.hypot(px - dx * h, py - dy * h, pz - dz * h) - r
  }
  const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25 }

  let bx = 0, by = 0 // body-local point of the last body hit, for the badge
  function sdf(x, y, z) {
    let d = 1e9; mat = 0
    if (has.body) {
      // the tail, behind him and out to the right, with a white tip
      const tx = x - 0.72, ty = y + 0.62, tz = z + 0.42
      const c = Math.cos(-0.75), s2 = Math.sin(-0.75)
      const tail = ell(tx * c - ty * s2, tx * s2 + ty * c, tz, 0.2, 0.52, 0.2)
      if (tail < d) { d = tail; mat = 8; bx = x; by = y }
      let b = ell(x, y + 0.62, z, 0.56, 0.56, 0.5)
      // the arm that stays down (screen right)
      b = smin(b, cap(x, y, z, 0.5, -0.45, 0.05, 0.78, -0.8, 0.12, 0.115), 0.1)
      if (b < d) { d = b; mat = 1; bx = x; by = y }
      const hand = Math.hypot(x - 0.8, y + 0.84, z - 0.13) - 0.15
      if (hand < d) { d = hand; mat = 2 }
      const f = Math.min(ell(x - 0.27, y + 1.2, z - 0.12, 0.23, 0.115, 0.31), ell(x + 0.27, y + 1.2, z - 0.12, 0.23, 0.115, 0.31))
      if (f < d) { d = f; mat = 2 }
    }
    if (has.arm) {
      const a = cap(x, y, z, -0.5, -0.45, 0.05, -0.78, -0.8, 0.12, 0.115)
      if (a < d) { d = a; mat = 1; bx = 9; by = 9 }
      const hand = Math.hypot(x + 0.8, y + 0.84, z - 0.13) - 0.15
      if (hand < d) { d = hand; mat = 2 }
    }
    if (has.head) {
      // into the head's own frame: undo the roll, then the turn, about the neck
      const px = x, py = y + 0.05
      const rx = px * cr + py * sr, ry = -px * sr + py * cr
      const hx = rx * cy - z * sy, hz = rx * sy + z * cy, hy = ry
      const ax = Math.abs(hx)
      // skull, with fluffy cheeks out to the sides and a short muzzle
      let h = ell(hx, hy - 0.5, hz, 0.78, 0.66, 0.7)
      h = smin(h, ell(ax - 0.6, hy - 0.3, hz - 0.08, 0.34, 0.24, 0.34), 0.16)
      h = smin(h, ell(hx, hy - 0.27, hz - 0.56, 0.27, 0.19, 0.26), 0.14)
      if (h < d) { d = h; mat = 3; qx = hx; qy = hy; qz = hz }
      const nose = ell(hx, hy - 0.345, hz - 0.81, 0.075, 0.055, 0.05)
      if (nose < d) { d = nose; mat = 9 }
      // pointed ears, leaning out
      const ex = ax - 0.47, ey = hy - 1.1, ce = Math.cos(0.3), se = Math.sin(0.3)
      const u = ex * ce - ey * se, v = ex * se + ey * ce
      // narrower toward the tip
      const ear = ell(u / (1.25 - 0.75 * Math.min(1, Math.max(0, (v + 0.35) / 0.8))), v, hz + 0.1, 0.26, 0.46, 0.13) * 0.7
      if (ear < d) { d = ear; mat = 7; qx = u; qy = v; qz = hz + 0.1 }
      // the headset: a band over the top, a cup on each ear, a mic to the mouth
      const ring = Math.hypot(Math.hypot(hx, (hy - 0.5) * 1.12) - 0.82, (hz - 0.06) * 0.8) - 0.055
      const band = Math.max(ring, 0.62 - hy)
      if (band < d) { d = band; mat = 4 }
      const cups = ell(ax - 0.86, hy - 0.46, hz - 0.06, 0.14, 0.25, 0.25)
      if (cups < d) { d = cups; mat = 5 }
      const mic = cap(hx, hy, hz, 0.88, 0.32, 0.14, 0.52, 0.12, 0.74, 0.028)
      if (mic < d) { d = mic; mat = 4 }
      const tip = Math.hypot(hx - 0.5, hy - 0.11, hz - 0.76) - 0.07
      if (tip < d) { d = tip; mat = 5 }
    }
    return d
  }

  const WHITE = [0.96, 0.93, 0.88], NAVY = [0.012, 0.03, 0.11], TEAL = [0.03, 0.62, 0.72]
  const FUR = [0.93, 0.33, 0.035], DARK = [0.09, 0.04, 0.03], INK = [0.02, 0.012, 0.03]
  const flat = c => ({ c, e: c, gloss: 40, spec: 0 })
  /* What the surface is made of at the last hit: colour, own light, shine. */
  function surface(m, y) {
    if (m === 1) {
      // the hoodie, with Delta's mark on a round badge on the chest
      const u = bx / 0.21, v = (by + 0.6) / 0.21
      if (u * u + v * v < 1) {
        if (u * u + v * v > 0.86) return { c: TEAL, e: null, gloss: 60, spec: 0.5 }
        const lx = u + 0.02, ly = v + 0.1
        const dot = Math.hypot(lx + 0.4, ly + 0.03)
        if (dot < 0.2) return flat([0.25, 0.95, 0.9])
        const r = Math.hypot(lx - 0.02, ly + 0.03)
        const bowl = r < 0.47 && r > 0.25 && dot > 0.27
        const stem = lx > 0.29 && lx < 0.49 && ly > -0.03 && ly < 0.72
        if (bowl || stem) return flat([1, 1, 1])
        return { c: NAVY, e: null, gloss: 90, spec: 0.6 }
      }
      const shade = 0.6 + 0.4 * Math.min(1, Math.max(0, (-0.08 - y) / 0.4)) // under the chin
      return { c: [0.9, 0.93, 1.0].map(v2 => v2 * shade), e: null, gloss: 30, spec: 0.2 }
    }
    if (m === 2) return { c: DARK, e: null, gloss: 30, spec: 0.25 }
    if (m === 4) return { c: NAVY, e: null, gloss: 80, spec: 0.7 }
    if (m === 5) return { c: TEAL, e: null, gloss: 60, spec: 0.6 }
    if (m === 9) return { c: INK, e: null, gloss: 90, spec: 0.9 }
    if (m === 8) return { c: bx > 0.98 || by > -0.42 ? WHITE : FUR, e: null, gloss: 20, spec: 0.12 }
    if (m === 7) {
      if (qy > 0.2) return { c: DARK, e: null, gloss: 20, spec: 0.1 }
      const inner = qz > 0 && Math.pow(qx / 0.13, 2) + Math.pow((qy + 0.06) / 0.25, 2) < 1
      return { c: inner ? [0.98, 0.72, 0.62] : FUR, e: null, gloss: 20, spec: 0.12 }
    }
    // the face: orange down to the nose, white cheeks and muzzle
    const x = qx, yy = qy - 0.5, ax = Math.abs(x)
    const fur = c => ({ c, e: null, gloss: 20, spec: 0.12 })
    if (qz <= 0.05) return fur(FUR)
    for (const s of [-1, 1]) {
      const ex = (x - s * 0.3 - gx) / 0.135, ey = (yy - 0.07 - gy) / 0.185
      if (face === 'open') {
        const r2 = ex * ex + ey * ey
        if (r2 < 1) {
          if (Math.hypot(ex + 0.32, ey - 0.4) < 0.3 || Math.hypot(ex - 0.34, ey + 0.42) < 0.15) return flat([1, 1, 1])
          if (r2 > 0.74) return flat(INK)
          // a deep eye, teal toward the bottom
          const k = Math.min(1, Math.max(0, (0.15 - ey) / 0.9))
          return flat([0.03 + 0.02 * k, 0.05 + 0.5 * k, 0.12 + 0.55 * k])
        }
        // a lash at the outer corner
        if (Math.abs(ey - 0.72 - 0.25 * (ex * s - 0.9)) < 0.09 && ex * s > 0.55 && ex * s < 1.35) return flat(INK)
      } else if (face === 'blink') {
        if (Math.abs(ex) < 1.1 && Math.abs(ey + 0.2 - 0.3 * ex * ex) < 0.11) return flat(INK)
      } else if (Math.abs(ex) < 1.1 && Math.abs(ey - 0.35 + 0.7 * ex * ex) < 0.16) return flat(INK)
    }
    // the mouth, on the muzzle
    if (face === 'happy') {
      const mx = x / 0.115, my = (yy + 0.235) / 0.12
      if (my < 0 && mx * mx + my * my < 1) return flat(my < -0.4 && Math.hypot(mx, my + 0.95) < 0.62 ? [1.0, 0.42, 0.5] : [0.35, 0.05, 0.08])
    } else if (ax < 0.12 && Math.abs(yy + 0.3 + 0.045 * Math.cos(ax / 0.12 * Math.PI)) < 0.014) return flat(INK)
    if (ax < 0.012 && yy < -0.2 && yy > -0.3) return flat(INK)
    const edge = -0.16 + 0.42 * Math.pow(Math.min(1, ax / 0.62), 1.6)
    if (yy < edge) {
      // a blush on each cheek
      const kx = (ax - 0.47) / 0.1, ky = (yy + 0.13) / 0.06, k = Math.max(0, 1 - (kx * kx + ky * ky))
      return fur([WHITE[0], WHITE[1] - 0.42 * k, WHITE[2] - 0.3 * k])
    }
    return fur(FUR)
  }

  /* An orthographic camera looking a few degrees down at him. */
  const tilt = 6 * Math.PI / 180, ct = Math.cos(tilt), st = Math.sin(tilt)
  const dir = [0, -st, -ct]
  const key = norm([-0.5, 0.78, 0.62]), fill = norm([0.75, 0.15, 0.5])
  const half = norm([key[0] - dir[0], key[1] - dir[1], key[2] - dir[2]])
  const SPAN = 3.3, CX = 0, CY = 0.22, SS = 2
  const buf = Buffer.alloc(SIZE * SIZE * 4)
  const lin = v => Math.pow(Math.min(1, Math.max(0, v)), 1 / 2.2)

  for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
    let r = 0, g = 0, b = 0, a = 0
    for (let sj = 0; sj < SS; sj++) for (let si = 0; si < SS; si++) {
      const u = CX + ((i + (si + 0.5) / SS) / SIZE - 0.5) * SPAN, v = CY - ((j + (sj + 0.5) / SS) / SIZE - 0.5) * SPAN
      // start on a plane in front of him, facing along dir
      let x = u, y = v * ct + 2.2 * st, z = -v * st + 2.2 * ct, t = 0, hit = false
      for (let k = 0; k < 90 && t < 4.6; k++) {
        const d = sdf(x, y, z)
        if (d < 0.0012) { hit = true; break }
        const step = d * 0.85; t += step; x += dir[0] * step; y += dir[1] * step; z += dir[2] * step
      }
      if (!hit) continue
      const m = mat, s = surface(m, y)
      const e = 0.0015
      const n = norm([sdf(x + e, y, z) - sdf(x - e, y, z), sdf(x, y + e, z) - sdf(x, y - e, z), sdf(x, y, z + e) - sdf(x, y, z - e)])
      let ao = 0, w = 1
      for (let k = 1; k <= 5; k++) { const h = 0.045 * k; ao += w * (h - sdf(x + n[0] * h, y + n[1] * h, z + n[2] * h)); w *= 0.7 }
      ao = Math.max(0.25, 1 - 2.2 * ao)
      let sh = 1, ts = 0.03
      for (let k = 0; k < 28 && ts < 2.2; k++) {
        const d = sdf(x + key[0] * ts, y + key[1] * ts, z + key[2] * ts)
        if (d < 0.001) { sh = 0; break }
        sh = Math.min(sh, 7 * d / ts); ts += Math.max(0.02, d)
      }
      sh = 0.35 + 0.65 * sh
      const nl = Math.max(0, (dot(n, key) + 0.3) / 1.3), nf = Math.max(0, dot(n, fill))
      const up = n[1] * 0.5 + 0.5
      const amb = [0.42 + 0.38 * up, 0.5 + 0.34 * up, 0.72 + 0.2 * up]
      const sp = Math.pow(Math.max(0, dot(n, half)), s.gloss) * s.spec * sh
      const rim = Math.pow(1 - Math.max(0, -dot(n, dir)), 3) * 0.3
      let col = [0, 0, 0]
      for (let c = 0; c < 3; c++) {
        col[c] = s.c[c] * (amb[c] * 0.62 * ao + nl * sh * [1.0, 0.97, 0.9][c] * 0.78 + nf * [0.2, 0.26, 0.36][c]) + sp + rim * [0.55, 0.8, 1][c] * (s.e ? 0.3 : 1)
        if (s.e) col[c] = s.e[c] * 0.92 + sp * 0.6
      }
      r += col[0]; g += col[1]; b += col[2]; a++
    }
    const o = (j * SIZE + i) * 4, n2 = SS * SS
    if (L.bg) {
      const k = a / n2
      buf[o] = 255 * lin((a ? r / n2 : 0) + L.bg[0] * (1 - k)); buf[o + 1] = 255 * lin((a ? g / n2 : 0) + L.bg[1] * (1 - k))
      buf[o + 2] = 255 * lin((a ? b / n2 : 0) + L.bg[2] * (1 - k)); buf[o + 3] = 255
    } else if (a) {
      buf[o] = 255 * lin(r / a); buf[o + 1] = 255 * lin(g / a); buf[o + 2] = 255 * lin(b / a); buf[o + 3] = Math.round(255 * a / n2)
    }
  }
  return buf
}

function norm(v) { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l] }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }

function png(rgba, w, h) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type), data])
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body) >>> 0)
    return Buffer.concat([len, body, crc])
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 6
  const raw = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}
