/* Dee, the app's mascot: the same five layers the mobile app stacks
   (mobile/assets/buddy), each a 432×432 picture drawn over the last. */
const LAYERS = ['body-delta', 'arm-delta', 'arm2-delta', 'head3', 'headset3']

export function Dee({ size = 96, className = '' }: { size?: number; className?: string }) {
  return (
    <span aria-hidden className={`relative inline-block shrink-0 ${className}`} style={{ width: size, height: size }}>
      {LAYERS.map(n => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={n} src={`/buddy/${n}.png`} alt="" draggable={false} className="absolute inset-0 h-full w-full select-none" />
      ))}
    </span>
  )
}
