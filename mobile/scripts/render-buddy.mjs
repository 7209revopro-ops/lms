/* Renders Dee, the app's character (a chibi kid you can dress up), as PNG
   layers into assets/buddy. A small ray marcher over signed distance shapes:
   no dependencies. See docs/MOBILE_CHARACTER.md.
     node scripts/render-buddy.mjs <layer> [size] [file]   one layer
     node scripts/render-buddy.mjs all [size]              every layer, in parallel,
                                                           and src/lib/buddyAssets.ts
   Layers share one camera, so the app stacks them and moves each on its own:
   a body and two arms per outfit, the head at seven turns with its eyes open
   and shut, a happy face, and each hat alone at the seven turns. */
import { deflateSync, crc32 } from 'node:zlib'
import { writeFileSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))
const OUT = join(HERE, '..', 'assets', 'buddy')
const YAWS = [-30, -20, -10, 0, 10, 20, 30]
const NAVY = [0.012, 0.03, 0.11], TEAL = [0.03, 0.62, 0.72], GOLD = [0.95, 0.6, 0.07], WHITE = [0.9, 0.93, 1.0]
const OUTFITS = {
  delta: { top: WHITE, sleeve: WHITE, pants: [0.03, 0.07, 0.24], shoes: TEAL },
  explorer: { top: [0.6, 0.46, 0.24], sleeve: [0.6, 0.46, 0.24], pants: [0.2, 0.12, 0.06], shoes: [0.11, 0.06, 0.035] },
  sport: { top: [0.03, 0.5, 0.6], sleeve: WHITE, pants: [0.02, 0.05, 0.17], shoes: WHITE },
  royal: { top: [0.28, 0.07, 0.52], sleeve: [0.28, 0.07, 0.52], pants: [0.08, 0.03, 0.2], shoes: GOLD },
}
const HATS = ['headset', 'grad', 'explorer', 'fox', 'crown']
const LAYERS = {
  ...Object.fromEntries(Object.keys(OUTFITS).flatMap(o => [
    [`body-${o}`, { parts: 'body', outfit: o }], [`arm-${o}`, { parts: 'arm', outfit: o }], [`arm2-${o}`, { parts: 'arm2', outfit: o }],
  ])),
  ...Object.fromEntries(YAWS.flatMap((y, i) => [
    [`head${i}`, { parts: 'head', yaw: y, face: 'open' }],
    [`blink${i}`, { parts: 'head', yaw: y, face: 'blink' }],
    ...HATS.map(h => [`${h}${i}`, { parts: 'head', yaw: y, hat: h, matte: true }]),
  ])),
  happy: { parts: 'head', yaw: 0, face: 'happy' },
  preview: { parts: 'body arm arm2 head', yaw: -20, face: 'open', outfit: 'delta', hat: 'headset', bg: [0, 0.34, 0.72] },
}

const name = process.argv[2] ?? 'all'
const SIZE = +(process.argv[3] ?? 432)
if (name === 'all') {
  mkdirSync(OUT, { recursive: true })
  for (const f of readdirSync(OUT)) if (f.endsWith('.png')) unlinkSync(join(OUT, f))
  const names = Object.keys(LAYERS).filter(n => !n.startsWith('preview'))
  const req = n => `require('../../assets/buddy/${n}.png')`
  const seven = n => `[${YAWS.map((_, i) => req(n + i)).join(', ')}]`
  const per = k => `{ ${Object.keys(OUTFITS).map(o => `${o}: ${req(`${k}-${o}`)}`).join(', ')} }`
  writeFileSync(join(HERE, '..', 'src', 'lib', 'buddyAssets.ts'), `/* Dee's pictures. Written by scripts/render-buddy.mjs: do not edit by hand. */
export const BODY = ${per('body')}
export const ARM = ${per('arm')}
export const ARM2 = ${per('arm2')}
export const HEAD = ${seven('head')}
export const BLINK = ${seven('blink')}
export const HAPPY = ${req('happy')}
export const HAT = {
${HATS.map(h => `  ${h}: ${seven(h)},`).join('\n')}
}
`)
  let next = 0, live = 0, failed = 0
  const go = () => {
    while (live < 7 && next < names.length) {
      const n = names[next++]; live++
      // the face is what people look at: it gets more pixels
      const big = /^(head|blink|happy)/.test(n) ? Math.round(SIZE * 5 / 3) : SIZE
      spawn(process.execPath, [fileURLToPath(import.meta.url), n, String(big)], { stdio: ['ignore', 'ignore', 'inherit'] })
        .on('exit', c => { live--; if (c) failed++; if (next >= names.length && !live) { console.log('rendered', names.length, 'layers; failed', failed); process.exit(failed ? 1 : 0) } go() })
    }
  }
  go()
} else {
  let L = LAYERS[name]
  // preview:<outfit>:<hat>:<face> renders the whole of him in any look
  if (!L && name.startsWith('look:')) { const [, outfit, hat, face, yaw] = name.split(':'); L = { ...LAYERS.preview, outfit, hat: hat === 'none' ? undefined : hat, face: face ?? 'open', yaw: +(yaw ?? -20) } }
  if (!L) { console.error('no such layer', name); process.exit(1) }
  const out = process.argv[4] ?? join(OUT, `${name}.png`)
  writeFileSync(out, png(render(L), SIZE, SIZE))
  console.log('wrote', out)
}

/* ---------- the scene ---------- */

function render(L) {
  const parts = L.parts.split(' ')
  const has = { body: parts.includes('body'), arm: parts.includes('arm'), arm2: parts.includes('arm2'), head: parts.includes('head') }
  const O = OUTFITS[L.outfit ?? 'delta'], hat = L.hat, outfit = L.outfit ?? 'delta'
  const yaw = (L.yaw ?? 0) * Math.PI / 180, roll = -yaw * 0.16
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cr = Math.cos(roll), sr = Math.sin(roll)
  /* The eyes lead the head a little, so a turned head looks that way. */
  const gx = Math.sin(yaw) * 0.06
  const face = L.face ?? 'open'
  // set by sdf() at its last call: material, and the point in the head's, body's and hat's own frame
  let mat = 0, qx = 0, qy = 0, qz = 0, bx = 0, by = 0, bz = 0, tx = 0, ty = 0, tz = 0

  const ell = (x, y, z, rx, ry, rz) => {
    const k0 = Math.hypot(x / rx, y / ry, z / rz), k1 = Math.hypot(x / (rx * rx), y / (ry * ry), z / (rz * rz))
    return k1 < 1e-9 ? -Math.min(rx, ry, rz) : k0 * (k0 - 1) / k1
  }
  const cap = (x, y, z, ax, ay, az, bx2, by2, bz2, r) => {
    const px = x - ax, py = y - ay, pz = z - az, dx = bx2 - ax, dy = by2 - ay, dz = bz2 - az
    const h = Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz)))
    return Math.hypot(px - dx * h, py - dy * h, pz - dz * h) - r
  }
  const box = (x, y, z, hx, hy, hz, r) => {
    const a = Math.abs(x) - hx, b = Math.abs(y) - hy, c = Math.abs(z) - hz
    return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - r
  }
  const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25 }

  function sdf(x, y, z) {
    let d = 1e9; mat = 0
    const ax0 = Math.abs(x)
    if (has.body) {
      const torso = ell(x, y + 0.62, z, 0.4, 0.42, 0.33)
      if (torso < d) { d = torso; mat = 1; bx = x; by = y; bz = z }
      const legs = cap(ax0, y, z, 0.19, -0.95, 0, 0.21, -1.12, 0.02, 0.135)
      if (legs < d) { d = legs; mat = 2 }
      const shoes = ell(ax0 - 0.22, y + 1.24, z - 0.1, 0.17, 0.105, 0.26)
      if (shoes < d) { d = shoes; mat = 3 }
    }
    for (const s of [-1, 1]) {
      if (!(s < 0 ? has.arm : has.arm2)) continue
      const sleeve = cap(x, y, z, s * 0.36, -0.42, 0.02, s * 0.58, -0.74, 0.1, 0.105)
      if (sleeve < d) { d = sleeve; mat = 4 }
      const hand = Math.hypot(x - s * 0.62, y + 0.83, z - 0.12) - 0.115
      if (hand < d) { d = hand; mat = 5 }
    }
    if (has.head) {
      // into the head's own frame: undo the roll, then the turn, about the neck
      const px = x, py = y + 0.05
      const rx = px * cr + py * sr, ry = -px * sr + py * cr
      const hx = rx * cy - z * sy, hz = rx * sy + z * cy, hy = ry
      const ax = Math.abs(hx)
      let h = ell(hx, hy - 0.5, hz, 0.8, 0.74, 0.74)
      h = smin(h, Math.hypot(ax - 0.79, hy - 0.42, hz + 0.02) - 0.13, 0.05)
      h = smin(h, ell(ax - 0.4, hy - 0.3, hz - 0.3, 0.4, 0.36, 0.4), 0.22) // full cheeks
      h = smin(h, Math.hypot(hx, hy - 0.36, hz - 0.735) - 0.036, 0.06) // a button nose
      if (h < d) { d = h; mat = 10; qx = hx; qy = hy; qz = hz }
      // hair: a cap that sits lower at the back, a side-swept fringe that leaves the
      // forehead and brows clear, sideburns, and one loose tuft on top
      let hair = Math.max(ell(hx, hy - 0.6, hz + 0.06, 0.85, 0.75, 0.83), 0.72 + hz * 0.5 - hy)
      // under a hat that covers the head the fringe is tucked in: the hat is drawn over it
      const tucked = hat === 'fox' || hat === 'grad' || hat === 'explorer'
      if (!tucked) for (const [fx, fy, fz, rx2, ry2, rz2] of [
        [-0.5, 1.02, 0.42, 0.2, 0.2, 0.2], [-0.27, 1.06, 0.56, 0.19, 0.19, 0.19], [-0.03, 1.07, 0.6, 0.19, 0.19, 0.18],
        [0.2, 1.1, 0.57, 0.18, 0.17, 0.18], [0.42, 1.08, 0.47, 0.19, 0.17, 0.19], [0.6, 1.0, 0.3, 0.18, 0.2, 0.2],
      ]) hair = smin(hair, ell(hx - fx, hy - fy, hz - fz, rx2, ry2, rz2), 0.14)
      hair = smin(hair, ell(ax - 0.74, hy - 0.72, hz - 0.2, 0.1, 0.2, 0.2), 0.1)
      if (!tucked) hair = smin(hair, cap(hx, hy, hz, 0.1, 1.3, 0.05, 0.3, 1.44, 0.0, 0.05), 0.08)
      if (hair < d) { d = hair; mat = 11; qx = hx; qy = hy; qz = hz }

      const put = (v, m) => { if (v < d) { d = v; mat = m; tx = hx; ty = hy; tz = hz } }
      if (hat === 'headset') {
        const ring = Math.hypot(Math.hypot(hx, (hy - 0.52) * 1.1) - 0.93, hz * 0.8) - 0.05
        put(Math.max(ring, 0.7 - hy), 20)
        put(ell(ax - 0.91, hy - 0.44, hz, 0.13, 0.24, 0.24), 21)
        put(cap(hx, hy, hz, 0.93, 0.3, 0.14, 0.55, 0.1, 0.76, 0.026), 20)
        put(Math.hypot(hx - 0.53, hy - 0.09, hz - 0.78) - 0.065, 21)
      } else if (hat === 'grad') {
        put(Math.max(ell(hx, hy - 0.6, hz + 0.04, 0.9, 0.84, 0.88), 0.98 + hz * 0.25 - hy), 20)
        // the board, a corner toward you
        const c = Math.SQRT1_2
        put(box((hx - hz) * c, hy - 1.46, (hx + hz) * c, 0.66, 0.03, 0.66, 0.012), 20)
        put(Math.hypot(hx, hy - 1.51, hz) - 0.06, 22)
        put(cap(hx, hy, hz, 0, 1.5, 0, 0.6, 1.49, 0.42, 0.018), 22)
        put(cap(hx, hy, hz, 0.6, 1.49, 0.42, 0.64, 1.16, 0.45, 0.03), 22)
        put(Math.hypot(hx - 0.64, hy - 1.12, hz - 0.45) - 0.06, 22)
      } else if (hat === 'explorer') {
        const lift = 1.08 + 0.13 * hz // the brim tips up at the front
        put(Math.max(ell(hx, hy - 0.62, hz + 0.02, 0.9, 0.9, 0.9), lift - hy), 20)
        put(ell(hx, hy - lift, hz + 0.02, 1.2, 0.055, 1.16) * 0.8, 20)
      } else if (hat === 'fox') {
        put(Math.max(ell(hx, hy - 0.56, hz, 0.93, 0.88, 0.9), -ell(hx, hy - 0.4, hz - 0.62, 0.66, 0.6, 0.62)) * 0.8, 20)
        const ex = ax - 0.5, ey = hy - 1.26, ce = Math.cos(0.3), se = Math.sin(0.3)
        const u = ex * ce - ey * se, v = ex * se + ey * ce
        const ear = ell(u / (1.25 - 0.75 * Math.min(1, Math.max(0, (v + 0.35) / 0.8))), v, hz + 0.02, 0.25, 0.4, 0.13) * 0.7
        if (ear < d) { d = ear; mat = 23; tx = u; ty = v; tz = hz + 0.02 }
      } else if (hat === 'crown') {
        const r = Math.hypot(hx, hz), top = 1.3 + 0.16 * Math.abs(Math.cos(Math.atan2(hz, hx) * 4))
        put(Math.max(Math.abs(r - 0.56) - 0.035, hy - top, 1.06 - hy) * 0.6, 24)
      }
    }
    return d
  }

  const SKIN = [0.92, 0.55, 0.36], HAIR = [0.05, 0.05, 0.12], INK = [0.02, 0.012, 0.03], FUR = [0.93, 0.33, 0.035]
  const soft = c => ({ c, e: null, gloss: 24, spec: 0.14 })
  const flat = c => ({ c, e: c, gloss: 40, spec: 0 })
  const shiny = c => ({ c, e: null, gloss: 70, spec: 0.75 })
  /* What the surface is made of at the last hit: colour, own light, shine. */
  function surface(m, y) {
    if (m === 1) {
      const front = bz > 0
      const shade = 0.62 + 0.38 * Math.min(1, Math.max(0, (-0.2 - y) / 0.3)) // under the chin
      const cloth = c => soft(c.map(v => v * shade))
      if (by < -0.9) return cloth(O.pants)
      if (outfit === 'delta') {
        // Delta's mark on a round badge on the chest
        const u = bx / 0.15, v = (by + 0.58) / 0.15
        if (front && u * u + v * v < 1) {
          if (u * u + v * v > 0.84) return shiny(TEAL)
          const lx = u + 0.02, ly = v + 0.1, dot2 = Math.hypot(lx + 0.4, ly + 0.03), r = Math.hypot(lx - 0.02, ly + 0.03)
          if (dot2 < 0.2) return flat([0.25, 0.95, 0.9])
          if ((r < 0.47 && r > 0.25 && dot2 > 0.27) || (lx > 0.29 && lx < 0.49 && ly > -0.03 && ly < 0.72)) return flat([1, 1, 1])
          return shiny(NAVY)
        }
        // the hem of the hoodie
        if (by < -0.84) return cloth([0.72, 0.78, 0.92])
      } else if (outfit === 'explorer') {
        if (by < -0.8) return front && Math.abs(bx) < 0.055 ? shiny(GOLD) : cloth([0.16, 0.09, 0.05])
        if (front && Math.abs(bx * 0.9 + (by + 0.58)) < 0.04) return cloth([0.2, 0.11, 0.06]) // a strap across the chest
        if (front && Math.abs(Math.abs(bx) - 0.17) < 0.05 && Math.abs(by + 0.62) < 0.045) return cloth([0.48, 0.36, 0.18]) // pockets
      } else if (outfit === 'sport') {
        if (Math.abs(by + 0.52) < 0.045) return cloth(WHITE)
        if (Math.abs(by + 0.62) < 0.016) return cloth(GOLD)
      } else if (outfit === 'royal') {
        if (front && Math.abs(bx) < 0.028) return shiny(GOLD)
        if (front && Math.hypot(Math.abs(bx) - 0.09, ((by + 0.5) % 0.14 + 0.14) % 0.14 - 0.07) < 0.026) return shiny(GOLD)
        if (by < -0.84 || by > -0.3) return shiny(GOLD)
      }
      return cloth(O.top)
    }
    if (m === 2) return soft(O.pants)
    if (m === 3) return { c: O.shoes, e: null, gloss: 50, spec: 0.45 }
    if (m === 4) return soft(O.sleeve)
    if (m === 5) return soft(SKIN)
    if (m === 11) return { c: HAIR, e: null, gloss: 30, spec: 0.28 }
    if (m === 20) {
      if (hat === 'headset') return shiny(NAVY)
      if (hat === 'grad') return soft([0.03, 0.06, 0.2])
      if (hat === 'explorer') return ty > 1.11 + 0.13 * tz && ty < 1.25 + 0.13 * tz ? soft([0.2, 0.1, 0.05]) : soft([0.66, 0.5, 0.27])
      // the fox hood: a cream trim round the face
      const rim = Math.hypot(tx / 0.66, (ty - 0.4) / 0.6)
      return tz > 0.3 && rim < 1.14 ? soft([0.96, 0.92, 0.86]) : soft(FUR)
    }
    if (m === 21) return shiny(TEAL)
    if (m === 22) return shiny(GOLD)
    if (m === 23) {
      if (ty > 0.2) return soft([0.09, 0.04, 0.03])
      return soft(tz > 0 && Math.pow(tx / 0.13, 2) + Math.pow((ty + 0.06) / 0.24, 2) < 1 ? [0.98, 0.72, 0.62] : FUR)
    }
    if (m === 24) {
      const a = Math.atan2(tz, tx)
      if (Math.abs(ty - 1.17) < 0.05 && Math.cos(a * 8) > 0.86) return flat(Math.cos(a * 4) > 0 ? [0.95, 0.12, 0.25] : [0.1, 0.85, 0.9])
      return shiny(GOLD)
    }
    // the face
    const x = qx, yy = qy - 0.5, ax = Math.abs(x)
    if (qz <= 0.1) return soft(SKIN)
    const up = face === 'happy' ? 0.03 : 0
    for (const s of [-1, 1]) {
      const o = (x - s * 0.285) * s // along the eye, toward the ear
      const ex = (x - s * 0.285 - gx) / 0.158, ey = (yy + 0.03) / 0.208
      if (face === 'open') {
        const r2 = ex * ex + ey * ey
        // the upper lash: a heavy line over the eye that ends in a flick
        const lash = Math.hypot(ex, ey * 0.92 - 0.02)
        if (ey > 0.25 && lash > 0.9 && lash < 1.16 - 0.1 * Math.abs(ex)) return flat(INK)
        const fo = (x - s * 0.285 - gx) * s
        if (fo > 0.1 && fo < 0.2 && Math.abs(yy + 0.03 - 0.1 - (fo - 0.1) * 0.75) < 0.022 * (1 - (fo - 0.1) / 0.1)) return flat(INK)
        if (r2 < 1) {
          // three lights: a large one upper left, a small one lower right, a spark
          if (Math.hypot(ex + 0.34, (ey - 0.4) / 1.15) < 0.25 || Math.hypot(ex - 0.38, ey + 0.36) < 0.12 || Math.hypot(ex + 0.52, ey + 0.02) < 0.055) return flat([1, 1, 1])
          if (r2 > 0.86) return flat([0.03, 0.025, 0.07])
          const r = Math.sqrt(r2), pr = Math.hypot(ex, (ey - 0.1) / 1.2)
          // the iris: deep at the top, bright at the bottom, with fine rays round the pupil
          const k = Math.min(1, Math.max(0, (0.5 - ey) / 1.3))
          const rays = 0.5 + 0.5 * Math.cos(Math.atan2(ey - 0.1, ex) * 22)
          const glow = Math.max(0, 1 - Math.hypot(ex / 0.62, (ey + 0.56) / 0.28))
          let c = [0.02 + 0.07 * k + 0.4 * glow, 0.12 + 0.46 * k + 0.36 * glow, 0.4 + 0.55 * k + 0.05 * glow]
          const ring = Math.min(1, Math.max(0, (r - 0.62) / 0.3)) // darker toward its rim
          const lid = Math.min(1, Math.max(0, (ey - 0.3) / 0.55)) // the lid's shadow
          const dim = (0.9 + 0.16 * rays) * (1 - 0.5 * ring) * (1 - 0.55 * lid)
          const pup = Math.min(1, Math.max(0, (0.45 - pr) / 0.08)) // a soft-edged pupil
          c = c.map((v, i) => v * dim * (1 - pup) + [0.012, 0.016, 0.05][i] * pup)
          return flat(c)
        }
      } else if (face === 'blink') {
        if (Math.abs(ex) < 1.1 && Math.abs(ey + 0.25 - 0.3 * ex * ex) < 0.085 * (1.15 - 0.5 * ex * ex)) return flat(INK)
      } else if (Math.abs(ex) < 1.08 && Math.abs(ey - 0.3 + 0.75 * ex * ex) < 0.13 * (1.2 - 0.6 * ex * ex)) return flat(INK)
      // a brow: a soft arch, thick by the nose and thin at its tail
      const t = (o + 0.13) / 0.27
      if (t > 0 && t < 1 && Math.abs(yy - 0.235 - up - 0.045 * Math.sin(t * 3.1416) + 0.02 * t) < 0.008 + 0.022 * Math.sin(Math.min(1, t * 2.5) * 1.57) * (1 - 0.65 * t)) return flat([0.1, 0.07, 0.09])
    }
    if (face === 'happy') {
      const mx = x / 0.14, my = (yy + 0.27) / 0.14
      if (my < 0 && mx * mx + my * my < 1) return flat(my < -0.4 && Math.hypot(mx, my + 0.95) < 0.62 ? [1.0, 0.45, 0.52] : [0.35, 0.05, 0.08])
      if (my >= 0 && my < 0.16 && Math.abs(mx) < 1.04) return flat([0.35, 0.05, 0.08])
    } else {
      // a smile that thins toward its corners, each ending in a dimple
      const w = ax / 0.125
      if (w < 1 && Math.abs(yy + 0.345 - 0.085 * w * w) < 0.019 * (1 - 0.55 * w * w)) return flat([0.42, 0.1, 0.1])
      if (Math.hypot(ax - 0.132, yy + 0.255) < 0.016) return flat([0.42, 0.1, 0.1])
    }
    // a blush on each cheek, with a spark of light in it
    const kx = (ax - 0.5) / 0.12, ky = (yy + 0.2) / 0.07, k = Math.max(0, 1 - (kx * kx + ky * ky))
    return soft([SKIN[0], SKIN[1] - 0.24 * k, SKIN[2] - 0.1 * k])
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
      for (let k = 0; k < 170 && t < 4.6; k++) {
        const d = sdf(x, y, z)
        if (d < 0.0012) { hit = true; break }
        const step = d * 0.6; t += step; x += dir[0] * step; y += dir[1] * step; z += dir[2] * step
      }
      if (!hit) continue
      const m = mat
      if (L.matte && m < 20) continue // the head only hides the hat here
      const s = surface(m, y)
      const e = 0.0015
      const n = norm([sdf(x + e, y, z) - sdf(x - e, y, z), sdf(x, y + e, z) - sdf(x, y - e, z), sdf(x, y, z + e) - sdf(x, y, z - e)])
      let ao = 0, w = 1
      for (let k = 1; k <= 5; k++) { const h = 0.045 * k; ao += w * (h - sdf(x + n[0] * h, y + n[1] * h, z + n[2] * h)); w *= 0.7 }
      ao = Math.max(0.3, 1 - 1.9 * ao)
      let sh = 1, ts = 0.03
      for (let k = 0; k < 28 && ts < 2.2; k++) {
        const d = sdf(x + key[0] * ts, y + key[1] * ts, z + key[2] * ts)
        if (d < 0.001) { sh = 0; break }
        sh = Math.min(sh, 4 * d / ts); ts += Math.max(0.02, d)
      }
      /* Studio light: a warm key from the upper left with a soft edge, a cool
         fill from the right, sky from above and a warm bounce off the ground,
         and a thin rim from behind. Skin lets light through, so its shade
         turns warm instead of grey. */
      const skin = m === 5 || m === 10
      const wrap = skin ? 0.45 : 0.3
      const nl = Math.max(0, (dot(n, key) + wrap) / (1 + wrap)), nf = Math.max(0, (dot(n, fill) + 0.2) / 1.2)
      const lit = nl * (0.3 + 0.7 * sh)
      const up = n[1] * 0.5 + 0.5
      const amb = [0.5 + 0.22 * up, 0.44 + 0.3 * up, 0.4 + 0.42 * up] // warm below, sky above
      const sp = Math.pow(Math.max(0, dot(n, half)), s.gloss) * s.spec * sh
      const edge = 1 - Math.max(0, -dot(n, dir))
      const rim = Math.pow(edge, 4) * Math.max(0, 0.35 + 0.65 * n[1]) * 0.34
      const occ = skin ? [0.55 + 0.45 * ao, 0.32 + 0.68 * ao, 0.3 + 0.7 * ao] : [ao, ao, ao] // warm creases
      let col = [0, 0, 0]
      for (let c = 0; c < 3; c++) {
        const light = amb[c] * 0.6 * occ[c] + lit * [1.06, 0.98, 0.86][c] * 0.82 + nf * [0.14, 0.2, 0.3][c] * occ[c]
        col[c] = s.c[c] * light + sp + rim * [1, 0.96, 0.9][c] * (s.e ? 0.25 : 1)
        if (skin) col[c] += s.c[c] * [0.2, 0.05, 0.02][c] * (1 - lit) * Math.pow(edge, 1.5) // light through the skin
        if (s.e) col[c] = s.e[c] * 0.92 + sp * 0.6
      }
      // a little more colour, so nothing looks washed out
      const grey = 0.3 * col[0] + 0.59 * col[1] + 0.11 * col[2]
      col = col.map(v => grey + (v - grey) * 1.12)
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
