'use client'

import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { motion } from 'framer-motion'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-k-link focus-visible:ring-offset-2 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-60 select-none whitespace-nowrap',
  {
    variants: {
      variant: {
        default:           'bg-k-blue text-white hover:brightness-110',
        secondary:         'bg-k-blue text-white hover:brightness-110',
        outline:           'border border-k-line bg-k-card text-k-ink hover:bg-k-raise',
        'outline-primary': 'border border-k-blue-line bg-k-tint text-k-link hover:border-k-link',
        ghost:             'text-k-ink2 hover:bg-k-raise hover:text-k-ink',
        'ghost-danger':    'text-k-red hover:bg-k-red-bg',
        destructive:       'bg-k-red-fill text-white hover:brightness-110',
        link:              'text-k-link underline-offset-4 hover:underline p-0 h-auto',
        dark:              'bg-k-ink text-k-card hover:opacity-90',
      },
      size: {
        default:   'h-10 px-5 py-2.5',
        sm:        'h-8 px-3 py-1.5 text-xs rounded-lg',
        lg:        'h-12 px-6 py-3 text-base',
        xl:        'h-14 px-8 py-4 text-base rounded-2xl',
        icon:      'h-9 w-9 rounded-xl',
        'icon-sm': 'h-7 w-7 rounded-lg text-xs',
        'icon-lg': 'h-11 w-11 rounded-xl',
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
