import { useState } from "react";
import { plain } from "../../convex/lib/text";
import { Input, cx } from "./ui";

/** С какой длины списка нужен поиск: короткий и так виден целиком. */
const SEARCH_FROM = 10;

/** Выбор нескольких элементов справочника. Виден весь список, своей прокрутки нет: крутится сам дровер. */
export function Picker<Id extends string>({
  items,
  selected,
  onToggle,
  placeholder,
}: {
  items: { id: Id; label: string; note?: string }[];
  selected: Id[];
  onToggle: (id: Id, on: boolean) => void;
  placeholder: string;
}) {
  const [q, set] = useState("");
  const words = plain(q).split(/\s+/);
  const rows = items.filter((i) => words.every((w) => plain(`${i.label} ${i.note ?? ""}`).includes(w)));
  return (
    <div className="grid gap-2">
      {items.length > SEARCH_FROM && <Input placeholder={placeholder} aria-label={placeholder} value={q} onChange={(e) => set(e.target.value)} />}
      <div className="grid gap-1.5">
        {rows.map((i) => {
          const on = selected.includes(i.id);
          return (
            <label key={i.id} className={cx("flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3.5 py-1.5", on ? "bg-hov" : "bg-soft hover:bg-hov")}>
              <input
                type="checkbox"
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
