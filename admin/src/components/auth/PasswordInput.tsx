'use client'

import { forwardRef, useState, type InputHTMLAttributes } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { KIconButton, KInput } from '@/components/kit'
import { AUTH_FIELD } from './AuthShell'

export const PasswordInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function PasswordInput(p, ref) {
  const [shown, setShown] = useState(false)
  return (
    <div className="relative">
      <KInput ref={ref} {...p} type={shown ? 'text' : 'password'} className={`${AUTH_FIELD} pr-12`} />
      <KIconButton label={shown ? 'Hide password' : 'Show password'} aria-pressed={shown} onClick={() => setShown(v => !v)} className="absolute right-1.5 top-1.5">{shown ? <EyeOff size={17} /> : <Eye size={17} />}</KIconButton>
    </div>
  )
})
