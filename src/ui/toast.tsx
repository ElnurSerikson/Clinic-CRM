import { CircleAlert, CircleCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type Action = { label: string; onClick: () => void };
type T = { text: string; kind: "ok" | "bad"; n: number; action?: Action };
let push: (t: T) => void = () => {};
let n = 0;
export const toast = (text: string, kind: "ok" | "bad" = "ok", action?: Action) => push({ text, kind, n: ++n, action });

/** popover поднимает сообщение поверх открытых дроверов. */
export function Toaster() {
  const [t, set] = useState<T | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  push = set;
  useEffect(() => {
    if (!t) return;
    const el = ref.current!;
    if (el.matches(":popover-open")) el.hidePopover();
    el.showPopover();
    const id = setTimeout(() => el.hidePopover(), t.action ? 8000 : t.kind === "bad" ? 6000 : 3000);
    return () => clearTimeout(id);
  }, [t]);
  const Icon = t?.kind === "bad" ? CircleAlert : CircleCheck;
  return (
    <div
      ref={ref}
      popover="manual"
      role={t?.kind === "bad" ? "alert" : "status"}
      className="fixed inset-auto bottom-7 left-1/2 [body:has([data-bulk])_&]:bottom-24 max-md:[body:has([data-bulk])_&]:bottom-36 m-0 w-max max-w-[min(560px,calc(100vw-32px))] -translate-x-1/2 rounded-[26px] bg-navy px-5 py-3 text-white shadow-win"
    >
      <span className="flex items-center gap-3">
        <Icon className={`size-5 flex-none ${t?.kind === "bad" ? "text-[#f59d9f]" : "text-navy-3"}`} />
        {t?.text}
        {t?.action && (
          <button
            type="button"
            onClick={() => {
              ref.current?.hidePopover();
              t.action!.onClick();
            }}
            className="flex-none font-medium underline underline-offset-4 focus-visible:outline-white"
          >
            {t.action.label}
          </button>
        )}
      </span>
    </div>
  );
}
