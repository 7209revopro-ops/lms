'use client'
/* Dee as a real 3D model: built from rounded boxes, capsules and spheres, lit
   and gently animated (it floats, looks around, blinks and waves). Loaded only
   in the browser and only when WebGL is there; Dee.tsx shows the drawn robot
   until this is ready, and keeps it when 3D cannot run. */
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import type { Group, Mesh } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

const WHITE = '#F4F7FC', BLUE = '#0A63CC', NAVY = '#0B1730', TEAL = '#5EEAD4', GOLD = '#F8B400', GREY = '#8E9CB3'

function useRounded(w: number, h: number, d: number, r: number) {
  const g = useMemo(() => new RoundedBoxGeometry(w, h, d, 6, r), [w, h, d, r])
  useEffect(() => () => g.dispose(), [g])
  return g
}

function Model({ still }: { still: boolean }) {
  const root = useRef<Group>(null), head = useRef<Group>(null), arm = useRef<Group>(null)
  const eyeL = useRef<Mesh>(null), eyeR = useRef<Mesh>(null)
  const headG = useRounded(1.5, 1.02, 1.02, 0.42), visorG = useRounded(1.14, 0.58, 0.24, 0.12)
  const bodyG = useRounded(1.06, 0.82, 0.8, 0.34), badgeG = useRounded(0.5, 0.28, 0.12, 0.06)

  useFrame(({ clock }) => {
    if (still) return
    const t = clock.elapsedTime
    if (root.current) { root.current.position.y = -0.08 + Math.sin(t * 1.6) * 0.05; root.current.rotation.y = Math.sin(t * 0.6) * 0.22 }
    if (head.current) { head.current.rotation.z = Math.sin(t * 0.9) * 0.06; head.current.rotation.x = Math.sin(t * 0.7 + 1) * 0.05 }
    /* A wave every few seconds. */
    if (arm.current) { const k = t % 6; arm.current.rotation.z = k < 1.6 ? 2.3 + Math.sin(k * 12) * 0.35 : 0.12 }
    /* A quick blink now and then. */
    const b = t % 3.4, s = b < 0.14 ? Math.max(0.08, Math.abs(b - 0.07) / 0.07) : 1
    if (eyeL.current) eyeL.current.scale.y = 1.2 * s
    if (eyeR.current) eyeR.current.scale.y = 1.2 * s
  })

  return (
    <group ref={root} position={[0, -0.08, 0]} rotation={[0.06, still ? -0.25 : 0, 0]}>
      {/* head */}
      <group ref={head} position={[0, 0.56, 0]}>
        <mesh geometry={headG}><meshStandardMaterial color={WHITE} roughness={0.32} /></mesh>
        <mesh geometry={visorG} position={[0, 0, 0.42]}><meshStandardMaterial color={NAVY} roughness={0.12} metalness={0.3} /></mesh>
        <mesh ref={eyeL} position={[-0.25, 0.04, 0.55]} scale={[1, 1.2, 0.45]}>
          <sphereGeometry args={[0.105, 24, 16]} /><meshStandardMaterial color={TEAL} emissive={TEAL} emissiveIntensity={1.1} />
        </mesh>
        <mesh ref={eyeR} position={[0.25, 0.04, 0.55]} scale={[1, 1.2, 0.45]}>
          <sphereGeometry args={[0.105, 24, 16]} /><meshStandardMaterial color={TEAL} emissive={TEAL} emissiveIntensity={1.1} />
        </mesh>
        <mesh position={[0, -0.12, 0.545]} rotation={[0, 0, Math.PI]}>
          <torusGeometry args={[0.1, 0.02, 8, 24, Math.PI]} /><meshStandardMaterial color={TEAL} emissive={TEAL} emissiveIntensity={1} />
        </mesh>
        {[-1, 1].map(s => (
          <mesh key={s} position={[s * 0.79, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.2, 0.2, 0.14, 32]} /><meshStandardMaterial color={BLUE} roughness={0.3} />
          </mesh>
        ))}
        <mesh position={[0, 0.6, 0]}><cylinderGeometry args={[0.03, 0.03, 0.22, 12]} /><meshStandardMaterial color={GREY} metalness={0.5} roughness={0.35} /></mesh>
        <mesh position={[0, 0.76, 0]}><sphereGeometry args={[0.095, 24, 16]} /><meshStandardMaterial color={GOLD} emissive={GOLD} emissiveIntensity={0.55} roughness={0.3} /></mesh>
      </group>
      {/* neck, body, badge */}
      <mesh position={[0, -0.02, 0]}><cylinderGeometry args={[0.17, 0.2, 0.16, 24]} /><meshStandardMaterial color={GREY} metalness={0.5} roughness={0.35} /></mesh>
      <mesh geometry={bodyG} position={[0, -0.56, 0]}><meshStandardMaterial color={WHITE} roughness={0.32} /></mesh>
      <group position={[0, -0.52, 0.37]}>
        <mesh geometry={badgeG}><meshStandardMaterial color={BLUE} roughness={0.25} /></mesh>
        <mesh position={[-0.07, -0.03, 0.07]} rotation={[0, 0, Math.PI / 4]}><boxGeometry args={[0.035, 0.09, 0.02]} /><meshStandardMaterial color="#fff" emissive="#fff" emissiveIntensity={0.4} /></mesh>
        <mesh position={[0.03, 0, 0.07]} rotation={[0, 0, -Math.PI / 4.4]}><boxGeometry args={[0.035, 0.18, 0.02]} /><meshStandardMaterial color="#fff" emissive="#fff" emissiveIntensity={0.4} /></mesh>
      </group>
      {/* arms: the left one hangs, the right one waves from the shoulder */}
      <group position={[-0.62, -0.34, 0]} rotation={[0, 0, -0.12]}>
        <mesh position={[0, -0.22, 0]}><capsuleGeometry args={[0.115, 0.26, 6, 16]} /><meshStandardMaterial color={WHITE} roughness={0.32} /></mesh>
        <mesh position={[0, -0.47, 0]}><sphereGeometry args={[0.135, 24, 16]} /><meshStandardMaterial color={BLUE} roughness={0.3} /></mesh>
      </group>
      <group ref={arm} position={[0.62, -0.34, 0]} rotation={[0, 0, still ? 2.3 : 0.12]}>
        <mesh position={[0, -0.22, 0]}><capsuleGeometry args={[0.115, 0.26, 6, 16]} /><meshStandardMaterial color={WHITE} roughness={0.32} /></mesh>
        <mesh position={[0, -0.47, 0]}><sphereGeometry args={[0.135, 24, 16]} /><meshStandardMaterial color={BLUE} roughness={0.3} /></mesh>
      </group>
      {/* feet */}
      {[-1, 1].map(s => (
        <mesh key={s} position={[s * 0.24, -1.06, 0.04]} scale={[1, 0.7, 1.25]}>
          <sphereGeometry args={[0.19, 24, 16]} /><meshStandardMaterial color={BLUE} roughness={0.3} />
        </mesh>
      ))}
    </group>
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
  useEffect(() => {
    setStill(window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    const el = wrap.current
    if (!el) return
    /* Draw only while on screen. */
    const io = new IntersectionObserver(([e]) => setSeen(!!e?.isIntersecting))
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <div ref={wrap} className="absolute inset-0" style={{ pointerEvents: 'none' }}>
      <Guard onFail={onFail}>
        <Canvas flat dpr={[1, 2]} frameloop={seen && !still ? 'always' : 'demand'}
          camera={{ position: [0, 0.05, 5.8], fov: 27 }} gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
          style={{ pointerEvents: 'none' }} onCreated={() => onReady()}>
          <hemisphereLight args={['#ffffff', '#9FB4D6', 1.25]} />
          <directionalLight position={[2.5, 4, 5]} intensity={2.1} />
          <directionalLight position={[-4, 1, -2]} intensity={0.8} color="#7DB5FF" />
          <Model still={still} />
        </Canvas>
      </Guard>
    </div>
  )
}
