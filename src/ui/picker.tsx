import { useState } from "react";
import { Input, cx } from "./ui";

/** Список с поиском: для выбора одного или нескольких элементов справочника. */
export function Picker<Id extends string>({
  items,
  selected,
  onToggle,
  single,
  placeholder,
}: {
  items: { id: Id; label: string; note?: string }[];
  selected: Id[];
  onToggle: (id: Id, on: boolean) => void;
  single?: boolean;
  placeholder: string;
}) {
  const [q, set] = useState("");
  const rows = items.filter((i) =>
    `${i.label} ${i.note ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()),
  );
  return (
    <div className="grid gap-2">
      <Input placeholder={placeholder} aria-label={placeholder} value={q} onChange={(e) => set(e.target.value)} />
      <div className="grid max-h-56 gap-1 overflow-y-auto">
        {rows.map((i) => {
          const on = selected.includes(i.id);
          return (
            <label key={i.id} className={cx("flex min-h-10 items-center gap-3 rounded-xl px-3 py-1.5", on ? "bg-navy-t" : "hover:bg-soft")}>
              <input
                type="checkbox"
                role={single ? "radio" : undefined}
                aria-checked={on}
                checked={on}
                onChange={(e) => onToggle(i.id, e.target.checked)}
                className="size-[18px] flex-none accent-navy"
              />
              <span className="min-w-0 flex-1">{i.label}</span>
              {i.note && <span className="text-[12.5px] text-mut">{i.note}</span>}
            </label>
          );
        })}
        {!rows.length && <p className="px-3 py-2 text-mut">Ничего не найдено</p>}
      </div>
    </div>
  );
}
