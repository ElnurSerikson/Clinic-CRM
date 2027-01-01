import { ArrowRightLeft, Banknote, CreditCard, QrCode } from "lucide-react";
import { METHOD } from "../lib/format";
import { cx } from "../ui/ui";

export type Method = keyof typeof METHOD;
const ICONS = { cash: Banknote, card: CreditCard, qr: QrCode, transfer: ArrowRightLeft };

/** Способ оплаты плитками: один и тот же в транзакции и в оплате визита. */
export const MethodPicker = ({ value, onChange }: { value: Method; onChange: (m: Method) => void }) => (
  <div role="group" aria-label="Способ оплаты" className="grid gap-1.5">
    <span className="text-[13px] text-tx2">Способ оплаты</span>
    <div className="grid grid-cols-2 gap-2">
      {(Object.keys(METHOD) as Method[]).map((m) => {
        const Icon = ICONS[m];
        return (
          <button
            key={m}
            type="button"
            aria-pressed={m === value}
            onClick={() => onChange(m)}
            className={cx(
              "flex h-[46px] min-w-0 items-center justify-center gap-2 rounded-fld px-2 text-[13px] whitespace-nowrap transition focus-visible:-outline-offset-2",
              m === value ? "bg-navy text-white" : "bg-soft text-tx2 hover:bg-hov",
            )}
          >
            <Icon size={17} strokeWidth={1.7} className="flex-none" />
            {METHOD[m]}
          </button>
        );
      })}
    </div>
  </div>
);
