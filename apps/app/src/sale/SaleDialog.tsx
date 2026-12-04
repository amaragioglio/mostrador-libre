import { type ReactNode, useContext, useEffect, useRef } from "react";
import { messages } from "@/i18n";
import {
  DailyExchangeRateContext,
  DailyExchangeRateNotice,
} from "../exchange-rate/DailyExchangeRate";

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
  const dailyRate = useContext(DailyExchangeRateContext);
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
        {dailyRate && (
          <aside className="store-rate-dialog" aria-label={messages.exchangeRate.title}>
            <h3>{messages.exchangeRate.title}</h3>
            <DailyExchangeRateNotice state={dailyRate} />
          </aside>
        )}
        <h2>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}
