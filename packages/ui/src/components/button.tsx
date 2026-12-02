import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "../cn";

const buttonVariants = cva("ml-button", {
  variants: {
    variant: {
      default: "ml-button-primary",
      secondary: "ml-button-secondary",
      outline: "ml-button-outline",
      ghost: "ml-button-ghost",
      destructive: "ml-button-destructive",
    },
    size: { default: "ml-button-default", sm: "ml-button-sm", lg: "ml-button-lg" },
  },
  defaultVariants: { variant: "default", size: "default" },
});

export type ButtonProps = ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean };

function Button({
  className,
  variant,
  size,
  asChild = false,
  type = "button",
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      data-slot="button"
      type={asChild ? undefined : type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { Button, buttonVariants };
