import { type ReactNode, useEffect, useRef } from "react";

export function SaleDialog({
  title,
  onCancel,
  children,
  className = "",
}: {
  title: string;
  onCancel: () => void;
  children: ReactNode;
  className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      className={`sale-dialog ${className}`}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <div className="showcase-panel">
        <h2>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}
