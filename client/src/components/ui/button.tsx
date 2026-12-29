'use client'

import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { motion } from 'framer-motion'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-[16px] text-[15px] font-bold tracking-[0.01em] transition-[transform,box-shadow,filter] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-60 select-none whitespace-nowrap',
  {
    variants: {
      variant: {
        default:
          'lip bg-[#0057b8] text-white shadow-[0_4px_0_#003d80] hover:brightness-105 active:translate-y-1 active:shadow-[0_0_0_#003d80]',
        secondary:
          'lip bg-[#0057b8] text-white shadow-[0_4px_0_#003d80] hover:brightness-105 active:translate-y-1 active:shadow-[0_0_0_#003d80]',
        outline: 'lip border-2 border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-primary-on-surface)] shadow-[0_4px_0_var(--color-border-strong)] hover:bg-[var(--color-bg-inset)] active:translate-y-1 active:shadow-[0_0_0_var(--color-border-strong)]',
        ghost:
          'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)] active:bg-[#EDEEF2]',
        destructive:
          'lip bg-[#EF4444] text-white shadow-[0_4px_0_#B91C1C] hover:brightness-105 active:translate-y-1 active:shadow-[0_0_0_#B91C1C]',
        link:
          'text-[#0057b8] underline-offset-4 hover:underline p-0 h-auto shadow-none',
      },
      size: {
        default: 'h-11 px-5 py-2.5',
        sm:      'h-9 px-3.5 py-1.5 text-[13px] rounded-[12px]',
        lg:      'h-12 px-6 py-3 text-base',
        xl:      'h-14 px-8 py-4 text-base rounded-[20px]',
        icon:    'h-9 w-9 rounded-xl',
        'icon-sm': 'h-7 w-7 rounded-lg text-xs',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button'
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      />
    )
  },
)
Button.displayName = 'Button'

/** Drop-in for `motion.button` — accepts all Framer Motion props plus Button variants. */
const MotionButton = motion(Button)

export { Button, MotionButton, buttonVariants }
