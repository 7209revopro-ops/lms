'use client'
/* Dee as a real 3D model: built from rounded boxes, capsules and spheres, lit
   and animated. Loaded only in the browser and only when WebGL is there;
   Dee.tsx shows the drawn robot until this is ready, and keeps it when 3D
   cannot run.

   2026-12-30 — the student's guide, dressed for it: a graduation cap with a
   tassel, a book in his resting hand, and the Delta logo itself,
   raised on his chest. He also moves like a thing
   with weight, on small hand-written springs (no physics package):
     • his head and eyes follow the pointer, and drift on their own when it rests;
     • the tassel is a pendulum and the antenna a spring — both swing with him;
     • a tap makes him hop and squash; a sideways drag spins him and he settles back.
   Reduced motion: one still pose, no loop, no touch. */
import { Component, useEffect, useMemo, useRef, useState, type MutableRefObject, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { PMREMGenerator, SRGBColorSpace, TextureLoader, type Group, type Mesh, type Texture } from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

const WHITE = '#F4F7FC', BLUE = '#0A63CC', NAVY = '#0B1730', TEAL = '#5EEAD4', GOLD = '#F8B400', GREY = '#8E9CB3'
const CAP = '#13264D', PAGE = '#FFFDF6'

/* Clearcoat paint (the user, 2026-12-30): the white and blue shell is painted like a car body, a slightly
   soft colour coat under a hard glossy lacquer. The cap, the book and the gold stay as they were (cloth,
   paper, metal). A lacquer only shows when it has something to mirror, so the scene gets a small studio
   room to reflect (Studio, below): built once in the browser, no file to download. */
function Paint({ color }: { color: string }) {
  return <meshPhysicalMaterial color={color} roughness={0.42} metalness={0.08} clearcoat={1} clearcoatRoughness={0.06} envMapIntensity={0.55} />
}

function Studio() {
  const { gl, scene } = useThree()
  useEffect(() => {
    const pmrem = new PMREMGenerator(gl)
    const room = new RoomEnvironment()
    const env = pmrem.fromScene(room, 0.04)
    scene.environment = env.texture
    scene.environmentIntensity = 0.5
    return () => { scene.environment = null; env.dispose(); pmrem.dispose(); room.dispose?.() }
  }, [gl, scene])
  return null
}
/* The whole of him, cap and antenna included, inside the camera's view. */
const SIZE = 0.86, REST_Y = -0.21
/* public/logo-badge.png is 640 × 289; seven thin layers give it its raised edge. */
const LOGO_RATIO = 289 / 640, LAYERS = [0, 1, 2, 3, 4, 5, 6]

/** What the pointer has asked of him since the last frame. */
interface Control { x: number; y: number; at: number; spin: number; tap: boolean }

function useRounded(w: number, h: number, d: number, r: number) {
  const g = useMemo(() => new RoundedBoxGeometry(w, h, d, 6, r), [w, h, d, r])
  useEffect(() => () => g.dispose(), [g])
  return g
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

function Model({ still, control }: { still: boolean; control: MutableRefObject<Control> }) {
  const root = useRef<Group>(null), head = useRef<Group>(null), arm = useRef<Group>(null), forearm = useRef<Group>(null)
  const antenna = useRef<Group>(null), tassel = useRef<Group>(null), shadow = useRef<Mesh>(null)
  const eyeL = useRef<Group>(null), eyeR = useRef<Group>(null)
  const headG = useRounded(1.5, 1.02, 1.02, 0.42), visorG = useRounded(1.14, 0.58, 0.24, 0.12)
  const bodyG = useRounded(1.06, 0.82, 0.8, 0.34), badgeG = useRounded(0.72, 0.4, 0.12, 0.08)
  const boardG = useRounded(1.24, 0.07, 1.24, 0.03), coverG = useRounded(0.3, 0.38, 0.1, 0.03)

  /* The logo, once it has loaded; drawn again then, for the still pose that has no loop. */
  const invalidate = useThree(st => st.invalidate)
  const [logo, setLogo] = useState<Texture | null>(null)
  useEffect(() => {
    let gone = false
    const tex = new TextureLoader().load('/logo-badge.png', t => {
      if (gone) return
      t.colorSpace = SRGBColorSpace; t.anisotropy = 8
      setLogo(t); invalidate()
    })
    return () => { gone = true; tex.dispose() }
  }, [invalidate])

  /* The springs' state: an angle (or offset) and its speed, each. */
  const s = useRef({ yaw: 0, yawV: 0, hop: 0, hopV: 0, hx: 0, hy: 0, ant: 0, antV: 0, antF: 0, antFV: 0, tas: 0, tasV: 0, tasF: 0, tasFV: 0 })

  useFrame(({ clock }, delta) => {
    if (still) return
    const t = clock.elapsedTime, d = Math.min(delta, 1 / 30), p = s.current, c = control.current

    /* Where to look: at the pointer, or around the room when it has rested a while. */
    const idle = performance.now() - c.at > 2600
    const lookX = idle ? Math.sin(t * 0.6) * 0.4 : c.x, lookY = idle ? Math.sin(t * 0.45 + 1) * 0.15 : c.y

    /* A drag pushes his turn; a tap kicks him up. */
    if (c.spin) { p.yawV += c.spin; c.spin = 0 }
    if (c.tap) { p.hopV += 2.6; c.tap = false }

    /* Body turn: a spring towards a little of where he looks. */
    const yawWas = p.yawV
    p.yawV += ((lookX * 0.3 - p.yaw) * 34 - p.yawV * 5.5) * d
    p.yaw += p.yawV * d
    const yawAcc = (p.yawV - yawWas) / d

    /* The hop: up on a spring, squashing as he lands. */
    const hopWas = p.hopV
    p.hopV += (-p.hop * 130 - p.hopV * 8.5) * d
    p.hop += p.hopV * d
    const hopAcc = (p.hopV - hopWas) / d
    const squash = clamp(p.hopV * 0.045, -0.13, 0.13)

    if (root.current) {
      root.current.position.y = REST_Y + Math.sin(t * 1.6) * 0.045 + p.hop
      root.current.rotation.y = p.yaw
      root.current.scale.set(SIZE * (1 - squash * 0.5), SIZE * (1 + squash), SIZE * (1 - squash * 0.5))
    }
    if (shadow.current) {
      const k = clamp(1 - p.hop * 1.6, 0.55, 1.15)
      shadow.current.scale.set(k, k, 1)
    }

    /* Head: eased towards the rest of the look, so it leads the body. */
    p.hx += (lookX * 0.42 - p.hx) * Math.min(1, d * 7)
    p.hy += (lookY * 0.26 - p.hy) * Math.min(1, d * 7)
    if (head.current) {
      head.current.rotation.y = p.hx
      head.current.rotation.x = p.hy + Math.sin(t * 0.7 + 1) * 0.03
      head.current.rotation.z = Math.sin(t * 0.9) * 0.045 - p.yawV * 0.03
    }
    /* Eyes slide a touch further the same way. */
    const ex = clamp(lookX, -1, 1) * 0.035, ey = clamp(-lookY, -1, 1) * 0.022
    if (eyeL.current) eyeL.current.position.set(-0.25 + ex, 0.04 + ey, 0.55)
    if (eyeR.current) eyeR.current.position.set(0.25 + ex, 0.04 + ey, 0.55)

    /* Antenna: a stiff spring, flicked by his turning (sideways) and his hopping (fore and aft). */
    p.antV += (-p.ant * 150 - p.antV * 4.2 - yawAcc * 0.012) * d; p.ant += p.antV * d
    p.antFV += (-p.antF * 150 - p.antFV * 4.2 + hopAcc * 0.01) * d; p.antF += p.antFV * d
    if (antenna.current) antenna.current.rotation.set(clamp(p.antF, -0.6, 0.6), 0, clamp(p.ant, -0.6, 0.6))

    /* Tassel: a pendulum under gravity, dragged by the head's turning and by the hop. */
    p.tasV += (-Math.sin(p.tas) * 30 - p.tasV * 1.9 - (yawAcc + p.hx * 6) * 0.028) * d; p.tas += p.tasV * d
    p.tasFV += (-Math.sin(p.tasF) * 30 - p.tasFV * 1.9 + hopAcc * 0.03 - p.hy * 0.4) * d; p.tasF += p.tasFV * d
    if (tassel.current) tassel.current.rotation.set(clamp(p.tasF, -1.2, 1.2), 0, clamp(p.tas, -1.2, 1.2))

    /* A wave every few seconds, bending at the elbow. */
    const k = t % 6, waving = k < 1.6
    if (arm.current) arm.current.rotation.z += ((waving ? 2.05 : 0.12) - arm.current.rotation.z) * Math.min(1, d * 9)
    if (forearm.current) forearm.current.rotation.z += ((waving ? 0.55 + Math.sin(k * 12) * 0.45 : 0.05) - forearm.current.rotation.z) * Math.min(1, d * 12)

    /* A quick blink now and then. */
    const b = t % 3.4, lid = b < 0.14 ? Math.max(0.08, Math.abs(b - 0.07) / 0.07) : 1
    if (eyeL.current) eyeL.current.scale.y = lid
    if (eyeR.current) eyeR.current.scale.y = lid
  })

  const eye = (ref: MutableRefObject<Group | null>, x: number) => (
    <group ref={ref} position={[x, 0.04, 0.55]}>
      <mesh scale={[1, 1.2, 0.45]}>
        <sphereGeometry args={[0.105, 24, 16]} /><meshStandardMaterial color={TEAL} emissive={TEAL} emissiveIntensity={1.1} />
      </mesh>
      {/* the glint that makes it an eye */}
      <mesh position={[0.035, 0.05, 0.045]}><sphereGeometry args={[0.026, 12, 8]} /><meshBasicMaterial color="#fff" /></mesh>
    </group>
  )

  return (
    <>
      {/* The shadow he floats over: stays on the ground when he hops. */}
      <mesh ref={shadow} position={[0, -1.31, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.52, 32]} /><meshBasicMaterial color="#000" transparent opacity={0.16} depthWrite={false} />
      </mesh>

      <group ref={root} position={[0, REST_Y, 0]} scale={SIZE} rotation={[0.06, still ? -0.25 : 0, 0]}>
        {/* head */}
        <group ref={head} position={[0, 0.56, 0]}>
          <mesh geometry={headG}><Paint color={WHITE} /></mesh>
          <mesh geometry={visorG} position={[0, 0, 0.42]}><meshPhysicalMaterial color={NAVY} roughness={0.08} metalness={0.35} clearcoat={1} clearcoatRoughness={0.03} /></mesh>
          {eye(eyeL, -0.25)}
          {eye(eyeR, 0.25)}
          <mesh position={[0, -0.12, 0.545]} rotation={[0, 0, Math.PI]}>
            <torusGeometry args={[0.1, 0.02, 8, 24, Math.PI]} /><meshStandardMaterial color={TEAL} emissive={TEAL} emissiveIntensity={1} />
          </mesh>
          {[-1, 1].map(side => (
            <mesh key={side} position={[side * 0.79, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.2, 0.2, 0.14, 32]} /><Paint color={BLUE} />
            </mesh>
          ))}

          {/* graduation cap: the band, the board, and the tassel on its cord */}
          <group position={[0, 0.5, 0]} rotation={[0.03, 0, -0.05]}>
            <mesh position={[0, 0.07, 0]}><cylinderGeometry args={[0.5, 0.56, 0.2, 40]} /><meshStandardMaterial color={CAP} roughness={0.55} /></mesh>
            <mesh geometry={boardG} position={[0, 0.2, 0]} rotation={[0, Math.PI / 4, 0]}><meshStandardMaterial color={CAP} roughness={0.5} /></mesh>
            {/* the cord, lying across the board to its side corner — clear of his face */}
            <mesh position={[-0.42, 0.245, 0]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.016, 0.016, 0.84, 8]} /><meshStandardMaterial color={GOLD} roughness={0.4} />
            </mesh>
            <group ref={tassel} position={[-0.85, 0.235, 0]} rotation={[0, 0, still ? 0.12 : 0]}>
              <mesh position={[0, -0.17, 0]}><cylinderGeometry args={[0.014, 0.014, 0.34, 8]} /><meshStandardMaterial color={GOLD} roughness={0.4} /></mesh>
              <mesh position={[0, -0.35, 0]}><sphereGeometry args={[0.045, 16, 12]} /><meshStandardMaterial color={GOLD} roughness={0.35} /></mesh>
              <mesh position={[0, -0.46, 0]}><coneGeometry args={[0.06, 0.2, 16]} /><meshStandardMaterial color={GOLD} emissive={GOLD} emissiveIntensity={0.25} roughness={0.45} /></mesh>
            </group>
            {/* the antenna, up through the middle of the board */}
            <group ref={antenna} position={[0, 0.24, 0]}>
              <mesh position={[0, 0.13, 0]}><cylinderGeometry args={[0.028, 0.034, 0.26, 12]} /><meshStandardMaterial color={GREY} metalness={0.5} roughness={0.35} /></mesh>
              <mesh position={[0, 0.3, 0]}><sphereGeometry args={[0.09, 24, 16]} /><meshStandardMaterial color={GOLD} emissive={GOLD} emissiveIntensity={0.55} roughness={0.3} /></mesh>
            </group>
          </group>
        </group>

        {/* neck, body */}
        <mesh position={[0, -0.02, 0]}><cylinderGeometry args={[0.17, 0.2, 0.16, 24]} /><meshStandardMaterial color={GREY} metalness={0.5} roughness={0.35} /></mesh>
        <mesh geometry={bodyG} position={[0, -0.56, 0]}><Paint color={WHITE} /></mesh>

        {/* the Delta logo on his chest — the real one (public/logo-badge.png), raised off the badge:
            the same picture stacked in thin layers, shaded underneath, so it has an edge and catches the light */}
        <group position={[0, -0.5, 0.37]}>
          <mesh geometry={badgeG}><Paint color={BLUE} /></mesh>
          {logo && LAYERS.map(i => (
            <mesh key={i} position={[0, 0, 0.062 + i * 0.0045]} renderOrder={i}>
              <planeGeometry args={[0.6, 0.6 * LOGO_RATIO]} />
              <meshBasicMaterial map={logo} alphaTest={0.5} color={i === LAYERS.length - 1 ? '#ffffff' : '#7FA6DC'} />
            </mesh>
          ))}
        </group>

        {/* arms: the left one carries his book, the right one waves from the shoulder and bends at the elbow */}
        <group position={[-0.62, -0.34, 0]} rotation={[0.25, 0, -0.16]}>
          <mesh position={[0, -0.22, 0]}><capsuleGeometry args={[0.115, 0.26, 6, 16]} /><Paint color={WHITE} /></mesh>
          <mesh position={[0, -0.47, 0]}><sphereGeometry args={[0.135, 24, 16]} /><Paint color={BLUE} /></mesh>
          <group position={[0.07, -0.5, 0.17]} rotation={[-0.2, 0.5, 0.12]}>
            <mesh geometry={coverG}><meshStandardMaterial color="#0FA3A3" roughness={0.45} /></mesh>
            {/* pages showing on three sides, and a gold band on the cover */}
            <mesh position={[0.012, 0, 0]}><boxGeometry args={[0.29, 0.345, 0.07]} /><meshStandardMaterial color={PAGE} roughness={0.8} /></mesh>
            <mesh position={[0, 0.09, 0.052]}><boxGeometry args={[0.2, 0.035, 0.008]} /><meshStandardMaterial color={GOLD} emissive={GOLD} emissiveIntensity={0.3} /></mesh>
            <mesh position={[0, 0.03, 0.052]}><boxGeometry args={[0.13, 0.02, 0.008]} /><meshStandardMaterial color="#fff" /></mesh>
          </group>
        </group>
        <group ref={arm} position={[0.62, -0.34, 0]} rotation={[0, 0, still ? 2.05 : 0.12]}>
          <mesh position={[0, -0.12, 0]}><capsuleGeometry args={[0.115, 0.1, 6, 16]} /><Paint color={WHITE} /></mesh>
          <group ref={forearm} position={[0, -0.24, 0]} rotation={[0, 0, still ? 0.55 : 0.05]}>
            <mesh position={[0, -0.1, 0]}><capsuleGeometry args={[0.108, 0.1, 6, 16]} /><Paint color={WHITE} /></mesh>
            <mesh position={[0, -0.25, 0]}><sphereGeometry args={[0.135, 24, 16]} /><Paint color={BLUE} /></mesh>
          </group>
        </group>

        {/* feet */}
        {[-1, 1].map(side => (
          <mesh key={side} position={[side * 0.24, -1.06, 0.04]} scale={[1, 0.7, 1.25]}>
            <sphereGeometry args={[0.19, 24, 16]} /><Paint color={BLUE} />
          </mesh>
        ))}
      </group>
    </>
  )
}

/* 3D that fails (a lost or refused WebGL context) leaves the drawn robot. */
class Guard extends Component<{ children: ReactNode; onFail: () => void }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch() { this.props.onFail() }
  render() { return this.state.failed ? null : this.props.children }
}

export default function Robot3D({ onReady, onFail }: { onReady: () => void; onFail: () => void }) {
  const wrap = useRef<HTMLDivElement>(null)
  const [seen, setSeen] = useState(true)
  const [still, setStill] = useState(false)
  const control = useRef<Control>({ x: 0, y: 0, at: 0, spin: 0, tap: false })
  const press = useRef<{ x: number; moved: number } | null>(null)

  useEffect(() => {
    setStill(window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    const el = wrap.current
    if (!el) return
    /* Draw only while on screen. */
    const io = new IntersectionObserver(([e]) => setSeen(!!e?.isIntersecting))
    io.observe(el)
    /* He looks at the pointer wherever it is on the page — listening, never in the way. */
    const look = (e: PointerEvent) => {
      const r = el.getBoundingClientRect()
      if (!r.width) return
      const c = control.current
      c.x = clamp((e.clientX - (r.left + r.width / 2)) / 260, -1, 1)
      c.y = clamp((e.clientY - (r.top + r.height * 0.3)) / 260, -1, 1)
      c.at = performance.now()
    }
    window.addEventListener('pointermove', look, { passive: true })
    return () => { io.disconnect(); window.removeEventListener('pointermove', look) }
  }, [])

  /* Touch: only his own middle takes it, and a page scroll (up and down) still passes through. */
  const down = (e: RPointerEvent<HTMLDivElement>) => { press.current = { x: e.clientX, moved: 0 }; e.currentTarget.setPointerCapture(e.pointerId) }
  const move = (e: RPointerEvent<HTMLDivElement>) => {
    const p = press.current
    if (!p) return
    const dx = e.clientX - p.x
    p.x = e.clientX; p.moved += Math.abs(dx)
    control.current.spin += dx * 0.05
    control.current.at = performance.now()
  }
  const up = () => {
    if (press.current && press.current.moved < 6) control.current.tap = true
    press.current = null
  }

  return (
    <div ref={wrap} className="absolute inset-0" style={{ pointerEvents: 'none' }}>
      <Guard onFail={onFail}>
        <Canvas flat dpr={[1, 2]} frameloop={seen && !still ? 'always' : 'demand'}
          camera={{ position: [0, 0.05, 5.8], fov: 27 }} gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
          style={{ pointerEvents: 'none' }} onCreated={() => onReady()}>
          <hemisphereLight args={['#ffffff', '#9FB4D6', 0.95]} />
          <directionalLight position={[2.5, 4, 5]} intensity={2.1} />
          <directionalLight position={[-4, 1, -2]} intensity={0.8} color="#7DB5FF" />
          {/* a low warm fill, so the cap and the book are not lost in their own shade */}
          <directionalLight position={[0, -2, 4]} intensity={0.45} color="#FFE9C2" />
          <Studio />
          <Model still={still} control={control} />
        </Canvas>
      </Guard>
      {!still && (
        <div
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { press.current = null }}
          className="absolute"
          style={{ left: '22%', right: '22%', top: '12%', bottom: '8%', pointerEvents: 'auto', touchAction: 'pan-y', cursor: 'grab', borderRadius: '40%' }}
        />
      )}
    </div>
  )
}
