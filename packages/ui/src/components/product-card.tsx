import type { ComponentProps, ReactNode } from "react";
import { cn } from "../cn";

export type ProductCardProps = Omit<ComponentProps<"button">, "children"> & {
  name: string;
  price: string;
  unit: string;
  code?: string;
  illustration?: ReactNode;
};

// Recibe el precio ya formateado: la UI no calcula ni convierte dinero.
export function ProductCard({
  name,
  price,
  unit,
  code,
  illustration,
  className,
  ...props
}: ProductCardProps) {
  return (
    <button type="button" className={cn("ml-product", className)} {...props}>
      <span className="ml-product-illustration" aria-hidden="true">
        {illustration ?? name.slice(0, 1)}
      </span>
      <span className="ml-product-name">{name}</span>
      {code && <span className="ml-product-code">{code}</span>}
      <span className="ml-product-bottom">
        <strong>{price}</strong>
        <span>{unit}</span>
      </span>
    </button>
  );
}
