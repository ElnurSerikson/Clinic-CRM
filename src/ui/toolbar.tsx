import { ArrowDownUp, ArrowLeft, Check, Search, SlidersHorizontal } from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import { useMedia } from "../lib/hooks";
import { Popover } from "./overlay";
import { Btn, ClearX, cx } from "./ui";

/** Место в мобильной шапке справа от кнопки меню. На планшете и компьютере его нет. */
export const HeadSlot = createContext<HTMLElement | null>(null);

/**
 * Общий хедер раздела: слева возврат (на вложенных страницах) и заголовок, справа действия,
 * второй строкой — панель раздела (bar): поиск, дата или вкладки. Закреплён сверху, контент уходит под его фон.
 * На компьютере высота одна во всех разделах, даже если панели нет; на планшете панель может перенестись.
 * На телефоне заголовок встаёт в шапку рядом с кнопкой меню, от кнопок действий остаются иконки,
 * а панель прокручивается вместе со страницей.
 */
export function PageHead({
  title,
  back,
  bar,
  children,
}: {
  title: string;
  back?: { to: string; label: string };
  bar?: ReactNode;
  children?: ReactNode;
}) {
  const slot = useContext(HeadSlot);
  const backLink = back && (
    <Link
      to={back.to}
      aria-label={back.label}
      title={back.label}
      className={cx("grid flex-none place-items-center rounded-full bg-white transition hover:bg-navy-t", slot ? "size-11" : "size-10")}
    >
      <ArrowLeft className="size-[18px]" />
    </Link>
  );
  if (slot)
    return (
      <>
        {createPortal(
          <>
            {backLink}
            {/* ФИО длинное: в карточках мельче и в две строки, чтобы помещалось целиком. */}
            <h1 className={cx("mr-auto min-w-0", back ? "line-clamp-2 text-[16px] leading-[1.2] tracking-[-.02em]" : "truncate text-[23px] tracking-[-.035em]")}>
              {title}
            </h1>
            {/* Подпись кнопки скрыта только на вид, для экранного диктора она остаётся. */}
            <div className="flex flex-none gap-2 empty:hidden [&_button]:size-11 [&_button]:gap-0 [&_button]:p-0 [&_button]:text-[0px]">{children}</div>
          </>,
          slot,
        )}
        {bar && <div className="flex flex-wrap items-center gap-2">{bar}</div>}
      </>
    );
  // Отрицательные отступы закрывают поля страницы, чтобы над хедером ничего не просвечивало.
  return (
    <header className="sticky top-0 z-[31] -mt-5 -mb-4 grid min-h-[136px] flex-none content-start gap-4 bg-app pt-5 pb-4 xl:h-[136px]">
      <div className="flex h-[42px] min-w-0 items-center gap-2.5">
        {backLink}
        <h1 className="mr-auto min-w-0 truncate text-[29px] tracking-[-.035em]" title={title}>
          {title}
        </h1>
        {children}
      </div>
      {/* Вкладки здесь ниже обычных, чтобы строка была той же высоты, что и поиск. */}
      <div className="flex min-h-[42px] min-w-0 flex-wrap items-center gap-2 xl:flex-nowrap [&_[role=tab]]:h-[34px]">{bar}</div>
    </header>
  );
}

/** На телефоне поиск занимает всю строку, а «Фильтры» и «Сортировка» делят следующую поровну. */
export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (s: string) => void; placeholder: string }) {
  return (
    <div className="relative min-w-[200px] flex-1 max-md:basis-full">
      <Search className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2" />
      <input
        type="text"
        role="searchbox"
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-[42px] w-full rounded-full bg-white pr-10 pl-11 placeholder:text-mut"
      />
      {value && (
        <span className="absolute top-1/2 right-2 -translate-y-1/2">
          <ClearX label="Очистить поиск" onClick={() => onChange("")} />
        </span>
      )}
    </div>
  );
}

export function Chips<K extends string>({
  options,
  value,
  onChange,
  counts,
}: {
  options: Record<K, string>;
  value: K;
  onChange: (k: K) => void;
  counts?: Partial<Record<K, number>>;
}) {
  return (
    <div role="group" aria-label="Быстрые фильтры" className="flex flex-wrap gap-2">
      {(Object.keys(options) as K[]).map((k) => (
        <button
          key={k}
          type="button"
          aria-pressed={k === value}
          onClick={() => onChange(k)}
          className={cx(
            "h-9 rounded-full px-4 text-[13px] transition",
            k === value ? "bg-sec text-white" : "bg-white text-tx2 hover:bg-navy-t",
          )}
        >
          {options[k]}
          {counts?.[k] !== undefined && <span className="num"> · {counts[k]}</span>}
        </button>
      ))}
    </div>
  );
}

export function Filters({ count, onReset, children }: { count: number; onReset: () => void; children: ReactNode }) {
  const [open, set] = useState(false);
  const mobile = !useMedia("(min-width: 768px)");
  return (
    <div className="relative max-md:flex-1">
      <Btn variant="white" className="max-md:w-full" icon={SlidersHorizontal} aria-expanded={open} onClick={() => set(!open)}>
        Фильтры
        {count > 0 && (
          <span className="num grid size-5 place-items-center rounded-full bg-sec text-[11px] text-white">{count}</span>
        )}
      </Btn>
      <Popover
        open={open}
        onClose={() => set(false)}
        title="Фильтры"
        mobile={mobile}
        footer={
          <>
            <Btn sm variant="soft" disabled={!count} onClick={onReset}>
              Сбросить
            </Btn>
            <Btn sm onClick={() => set(false)}>
              Готово
            </Btn>
          </>
        }
      >
        {children}
      </Popover>
    </div>
  );
}

export type SortState<K extends string> = { key: K; desc: boolean };
/** labels: критерий → [название, подпись по возрастанию, подпись по убыванию или null]. */
export function Sort<K extends string>({
  labels,
  value,
  onChange,
}: {
  labels: Record<K, [string, string, string | null]>;
  value: SortState<K>;
  onChange: (s: SortState<K>) => void;
}) {
  const [open, set] = useState(false);
  const mobile = !useMedia("(min-width: 768px)");
  return (
    <div className="relative max-md:flex-1">
      <Btn variant="white" className="max-md:w-full" icon={ArrowDownUp} aria-expanded={open} onClick={() => set(!open)}>
        Сортировка
      </Btn>
      <Popover open={open} onClose={() => set(false)} title="Сортировка" mobile={mobile}>
        {(Object.keys(labels) as K[]).map((k) => {
          const [name, asc, desc] = labels[k];
          return (
            <div key={k} role="group" aria-label={name} className="grid gap-1">
              <span className="px-1 text-[12.5px] text-mut">{name}</span>
              <div className="flex gap-1.5">
                {[asc, desc].map((text, i) => {
                  if (!text) return null;
                  const on = value.key === k && value.desc === (i === 1);
                  return (
                    <button
                      key={text}
                      type="button"
                      aria-pressed={on}
                      onClick={() => {
                        onChange({ key: k, desc: i === 1 });
                        set(false);
                      }}
                      className={cx(
                        "flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-xl px-2 text-[12.5px] leading-tight",
                        on ? "bg-sec text-white" : "bg-soft hover:bg-navy-t",
                      )}
                    >
                      {on && <Check className="size-3.5 flex-none" />}
                      {text}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </Popover>
    </div>
  );
}

/** Пустые значения всегда в конце, независимо от направления. */
export function sortBy<T>(rows: T[], get: (r: T) => string | number | undefined | null, desc: boolean) {
  return [...rows].sort((a, b) => {
    const [x, y] = [get(a), get(b)];
    if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
    const r = typeof x === "string" ? x.localeCompare(y as string, "ru") : x - (y as number);
    return desc ? -r : r;
  });
}
