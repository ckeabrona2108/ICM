import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  // One button for the whole cabinet: a pill that answers a press (Emil: scale 0.97, strong ease-out).
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-semibold transition-[transform,background-color,border-color,color,opacity] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground [@media(hover:hover)]:hover:bg-[#8b72ff]",
        destructive: "bg-destructive text-destructive-foreground [@media(hover:hover)]:hover:bg-destructive/90",
        outline:
          "border border-white/12 bg-transparent text-white/85 [@media(hover:hover)]:hover:border-white/20 [@media(hover:hover)]:hover:bg-white/[0.05] [@media(hover:hover)]:hover:text-white",
        secondary: "bg-white/[0.07] text-white/90 [@media(hover:hover)]:hover:bg-white/[0.11]",
        ghost: "text-white/70 [@media(hover:hover)]:hover:bg-white/[0.06] [@media(hover:hover)]:hover:text-white",
        link: "rounded-none text-white/70 underline-offset-4 active:scale-100 [@media(hover:hover)]:hover:text-white [@media(hover:hover)]:hover:underline",
      },
      size: {
        default: "h-11 px-5",
        sm: "h-9 px-4 text-[13px]",
        lg: "h-12 px-6 text-[15px]",
        icon: "size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
