import { useEffect, useState } from 'react'

/** The value once it has stopped changing: a search asks the server after the typing, not at every letter. */
export function useSettled<T>(value: T, ms = 300): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => { const t = setTimeout(() => setSettled(value), ms); return () => clearTimeout(t) }, [value, ms])
  return settled
}
