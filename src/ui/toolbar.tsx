import { ArrowDownUp, ArrowLeft, Search, SlidersHorizontal } from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import { Drawer } from "./overlay";
import { Btn, ClearX, cx } from "./ui";

/** Место в мобильной шапке справа от кнопки меню. На планшете и компьютере его нет. */
export const HeadSlot = createContext<HTMLElement | null>(null);

/**
 * Общий хедер раздела: слева заголовок (на вложенных страницах он же возврат к списку), справа действия,
 * второй строкой — панель раздела (bar): поиск, дата или вкладки. Закреплён сверху, контент уходит под его фон.
 * На компьютере высота одна во всех разделах, даже если панели нет; на планшете панель может перенестись.
 * На телефоне заголовок встаёт в шапку рядом с кнопкой меню, от кнопок действий остаются иконки,
 * а панель прокручивается вместе со страницей.
 */
export function PageHead({
  back,
  title,
  bar,
  children,
}: {
  title: string;
  /** Адрес списка на вложенной странице: заголовок становится ссылкой назад, а имя стоит в самой карточке. */
  back?: string;
  bar?: ReactNode;
  children?: ReactNode;
}) {
  const slot = useContext(HeadSlot);
  const size = slot ? "truncate text-[23px] tracking-[-.035em]" : "truncate text-[29px] tracking-[-.035em]";
  const head = back ? (
    <Link to={back} aria-label={`Назад: ${title}`} className="group mr-auto flex min-w-0 items-center gap-2.5">
      <span className={cx("grid flex-none place-items-center rounded-full bg-white transition group-hover:bg-navy-t", slot ? "size-11" : "size-10")}>
        <ArrowLeft className="size-[18px]" />
      </span>
      <span className={cx("min-w-0 font-medium", size)}>{title}</span>
    </Link>
  ) : (
    <h1 className={cx("mr-auto min-w-0", size)} title={title}>
      {title}
    </h1>
  );
  if (slot)
    return (
      <>
        {createPortal(
          <>
            {head}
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
    <header className={cx("sticky top-0 z-[31] -mt-5 -mb-4 grid flex-none content-start gap-4 bg-app pt-5 pb-4", !!bar && "min-h-[136px] xl:h-[136px]")}>
      <div className="flex h-[42px] min-w-0 items-center gap-2.5">
        {head}
        {children}
      </div>
      {/* Вкладки здесь ниже обычных, чтобы строка была той же высоты, что и поиск. */}
      {bar && <div className="flex min-h-[42px] min-w-0 flex-wrap items-center gap-2 xl:flex-nowrap">{bar}</div>}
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

/** Быстрые фильтры. На телефоне — ровная сетка в два столбца, в одну линию с «Фильтрами» и «Сортировкой». */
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
    <div role="group" aria-label="Быстрые фильтры" className="flex flex-wrap gap-2 max-md:-mt-2 max-md:grid max-md:grid-cols-2">
      {(Object.keys(options) as K[]).map((k) => (
        <button
          key={k}
          type="button"
          aria-pressed={k === value}
          onClick={() => onChange(k)}
          className={cx(
            "h-9 rounded-full px-4 text-[13px] whitespace-nowrap transition max-md:h-[42px] max-md:px-1 max-[359px]:px-0 max-[359px]:text-xs max-[359px]:tracking-tight",
            k === value ? "bg-navy text-white" : "bg-white text-tx2 hover:bg-navy-t",
          )}
        >
          {options[k]}
          {counts?.[k] !== undefined && <span className="num"> · {counts[k]}</span>}
        </button>
      ))}
    </div>
  );
}

/**
 * Дровер параметров списка, общий для фильтров и сортировки. Выбор меняет черновик, список — только «Применить».
 * Крестик и нажатие мимо оставляют всё как было, «Сбросить» сразу возвращает исходное.
 */
function ParamsDrawer<V extends object>({
  title,
  value,
  initial,
  onApply,
  onClose,
  children,
}: {
  title: string;
  value: V;
  initial: V;
  onApply: (v: V) => void;
  onClose: () => void;
  children: (draft: V, set: (p: Partial<V>) => void) => ReactNode;
}) {
  const [draft, setDraft] = useState(value);
  const clean = (Object.keys(initial) as (keyof V)[]).every((k) => value[k] === initial[k] && draft[k] === initial[k]);
  const apply = (v: V) => {
    onApply(v);
    onClose();
  };
  return (
    <Drawer
      title={title}
      onClose={onClose}
      footer={
        <>
          <Btn variant="soft" disabled={clean} onClick={() => apply(initial)}>
            Сбросить
          </Btn>
          <Btn onClick={() => apply(draft)}>Применить</Btn>
        </>
      }
    >
      {children(draft, (p) => setDraft((x) => ({ ...x, ...p })))}
    </Drawer>
  );
}

export function Filters<V extends object>({
  count,
  value,
  initial,
  onApply,
  children,
}: {
  /** Сколько фильтров применено: число на кнопке. */
  count: number;
  value: V;
  initial: V;
  onApply: (v: V) => void;
  children: (draft: V, set: (p: Partial<V>) => void) => ReactNode;
}) {
  const [open, set] = useState(false);
  return (
    <div className="max-md:flex-1">
      <Btn variant="white" className="max-md:w-full" icon={SlidersHorizontal} aria-haspopup="dialog" onClick={() => set(true)}>
        Фильтры
        {count > 0 && (
          <span className="num grid size-5 place-items-center rounded-full bg-navy text-[11px] text-white">{count}</span>
        )}
      </Btn>
      {open && (
        <ParamsDrawer title="Фильтры" value={value} initial={initial} onApply={onApply} onClose={() => set(false)}>
          {children}
        </ParamsDrawer>
      )}
    </div>
  );
}

/** Готовый вариант порядка: подпись, по чему сравнивать и с большего ли начинать. */
export type SortOption<T> = { label: string; by: (r: T) => string | number | undefined | null; desc?: boolean };

/** Сортировка списком готовых вариантов: активен всегда ровно один. */
export function Sort<K extends string>({
  options,
  value,
  initial,
  onApply,
}: {
  options: Record<K, { label: string }>;
  value: K;
  initial: K;
  onApply: (k: K) => void;
}) {
  const [open, set] = useState(false);
  return (
    <div className="max-md:flex-1">
      <Btn variant="white" className="max-md:w-full" icon={ArrowDownUp} aria-haspopup="dialog" onClick={() => set(true)}>
        Сортировка
      </Btn>
      {open && (
        <ParamsDrawer
          title="Сортировка"
          value={{ key: value }}
          initial={{ key: initial }}
          onApply={(v) => onApply(v.key)}
          onClose={() => set(false)}
        >
          {(d, change) => (
            <div role="radiogroup" aria-label="Сортировка" className="grid gap-2">
              {(Object.keys(options) as K[]).map((k) => (
                <label
                  key={k}
                  className={cx(
                    "relative flex min-h-[50px] cursor-pointer items-center gap-3 rounded-fld px-4 py-2.5 leading-snug transition select-none has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-navy",
                    d.key === k ? "bg-navy-t font-medium" : "bg-soft hover:bg-navy-t",
                  )}
                >
                  <input
                    type="radio"
                    name="sort"
                    checked={d.key === k}
                    onChange={() => change({ key: k })}
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                  <span
                    aria-hidden
                    className={cx(
                      "size-5 flex-none rounded-full bg-white transition-[border-width,border-color]",
                      d.key === k ? "border-[6px] border-navy" : "border-[1.5px] border-navy-3",
                    )}
                  />
                  {options[k].label}
                </label>
              ))}
            </div>
          )}
        </ParamsDrawer>
      )}
    </div>
  );
}

/** Пустые значения всегда в конце, независимо от направления. */
export function sortBy<T>(rows: T[], { by, desc }: SortOption<T>) {
  return [...rows].sort((a, b) => {
    const [x, y] = [by(a), by(b)];
    if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
    const r = typeof x === "string" ? x.localeCompare(y as string, "ru") : x - (y as number);
    return desc ? -r : r;
  });
}
