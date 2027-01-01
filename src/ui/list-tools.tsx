import { Check, ChevronLeft, ChevronRight, Ellipsis, Minus, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { num } from "../lib/format";
import { useFloating } from "./floating";
import { Select } from "./select";
import { cx, IconBtn } from "./ui";

/* ---------- Выбор строк ---------- */

/**
 * Галочки списка. all — всё, что подходит под поиск и фильтры, page — строки на экране.
 * Выбор держится при листании, но строки, которые ушли из-за фильтра, в действия не попадают.
 */
export function useSelection<K extends string>(all: K[], page: K[]) {
  const [ids, set] = useState<ReadonlySet<K>>(new Set());
  const last = useRef<K | null>(null);
  const picked = all.filter((k) => ids.has(k));
  const mark = (keys: K[], on: boolean) => {
    const next = new Set(picked);
    keys.forEach((k) => (on ? next.add(k) : next.delete(k)));
    set(next);
  };
  const here = page.filter((k) => ids.has(k)).length;
  return {
    picked,
    has: (k: K) => ids.has(k),
    /** С Shift — всё от прошлой галочки до этой. */
    toggle: (k: K, on: boolean, shift: boolean) => {
      const [a, b] = [page.indexOf(last.current as K), page.indexOf(k)];
      mark(shift && a >= 0 ? page.slice(Math.min(a, b), Math.max(a, b) + 1) : [k], on);
      last.current = k;
    },
    page: { checked: here > 0 && here === page.length, some: here > 0, toggle: (on: boolean) => mark(page, on) },
    everything: () => set(new Set(all)),
    clear: () => set(new Set()),
    /** Снять выбор только с этих: остальные остаются отмеченными. */
    drop: (keys: K[]) => mark(keys, false),
  };
}

/** Галочка с полем нажатия 44 px: промах мимо квадрата не открывает строку. */
export function Check44({
  label,
  checked,
  some,
  onChange,
  className,
}: {
  label: string;
  checked: boolean;
  some?: boolean;
  onChange: (on: boolean, shift: boolean) => void;
  className?: string;
}) {
  const full = checked || some;
  return (
    <label onClick={(e) => e.stopPropagation()} className={cx("relative grid size-11 flex-none place-items-center select-none", className)}>
      <input
        type="checkbox"
        aria-label={label}
        checked={checked}
        ref={(el) => {
          if (el) el.indeterminate = !!some && !checked;
        }}
        onChange={(e) => onChange(e.target.checked, (e.nativeEvent as MouseEvent).shiftKey === true)}
        className="peer absolute inset-0 cursor-pointer opacity-0"
      />
      <span
        aria-hidden
        className={cx(
          "pointer-events-none grid size-[18px] place-items-center rounded-[6px] transition peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-navy",
          full ? "bg-navy text-white" : "bg-white shadow-[inset_0_0_0_1.5px_var(--color-navy-3)] peer-hover:shadow-[inset_0_0_0_1.5px_var(--color-navy-2)]",
        )}
      >
        {checked ? <Check className="size-3" strokeWidth={3} /> : some && <Minus className="size-3" strokeWidth={3} />}
      </span>
    </label>
  );
}

/** Панель действий с выбранными строками. Тёмная, чтобы не сливаться с выделенными строками под ней. Держится у нижнего края, пока список прокручивают. */
export function BulkBar({
  count,
  total,
  all = "Выбрать всех",
  onAll,
  onClear,
  children,
}: {
  count: number;
  total: number;
  all?: string;
  onAll: () => void;
  onClear: () => void;
  children: ReactNode;
}) {
  if (!count) return null;
  return (
    <div
      data-bulk
      role="region"
      aria-label="Действия с выбранными"
      className="sticky bottom-3 z-20 flex animate-[pop-in_.16s_var(--ease-kit)] flex-wrap items-center gap-x-4 gap-y-2 rounded-card bg-navy p-2.5 text-white shadow-win md:bottom-5 [&_:focus-visible]:outline-white"
    >
      <div className="flex min-w-0 items-center gap-2.5 max-md:w-full">
        <IconBtn icon={X} label="Снять выбор" className="size-9 hover:bg-navy-h" onClick={onClear} />
        <span aria-live="polite" className="num font-medium whitespace-nowrap">
          Выбрано: {num(count)}
        </span>
        {count < total && (
          <button type="button" onClick={onAll} className="num px-1 text-[13px] whitespace-nowrap underline underline-offset-4 max-md:ml-auto max-md:pr-2">
            {all} ({num(total)})
          </button>
        )}
      </div>
      <div className="flex gap-2 max-md:w-full max-md:[&>*]:flex-1 max-md:[&>*]:px-2 md:ml-auto">{children}</div>
    </div>
  );
}

/* ---------- Действия строки ---------- */

export type RowAction = { label: string; icon: LucideIcon; disabled?: boolean; onClick: () => void };

/** Кнопки строки. В тесной таблице (контейнер уже 820 px) и в карточке телефона собраны в меню «⋯». */
export function RowActions({ name, actions, menu }: { name: string; actions: RowAction[]; menu?: boolean }) {
  return (
    <div onClick={(e) => e.stopPropagation()} className="flex justify-end">
      {!menu && (
        <div className="hidden @min-[820px]:flex">
          {actions.map((a) => (
            <IconBtn key={a.label} icon={a.icon} label={a.label} disabled={a.disabled} className="size-9 hover:bg-white disabled:hover:bg-transparent" onClick={a.onClick} />
          ))}
        </div>
      )}
      <div className={cx(!menu && "@min-[820px]:hidden")}>
        <Menu name={name} actions={actions} />
      </div>
    </div>
  );
}

function Menu({ name, actions }: { name: string; actions: RowAction[] }) {
  const [open, set] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  return (
    <div ref={box}>
      <button
        ref={btn}
        type="button"
        aria-label={`Действия: ${name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => set(!open)}
        className={cx("grid size-10 place-items-center rounded-full transition hover:bg-white", open && "bg-white")}
      >
        <Ellipsis className="size-[18px]" />
      </button>
      {open && (
        <MenuList
          actions={actions}
          box={box}
          btn={btn}
          onClose={() => set(false)}
          onPick={(a) => {
            // Фокус — на кнопку строки: туда он и вернётся, когда закроют дровер.
            btn.current?.focus({ preventScroll: true });
            set(false);
            a.onClick();
          }}
        />
      )}
    </div>
  );
}

function MenuList({
  actions,
  box,
  btn,
  onClose,
  onPick,
}: {
  actions: RowAction[];
  box: RefObject<HTMLDivElement | null>;
  btn: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onPick: (a: RowAction) => void;
}) {
  const pop = useRef<HTMLDivElement>(null);
  useFloating({ pop, anchor: btn, box, back: btn, onClose });
  const items = () => [...pop.current!.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)")];
  useEffect(() => items()[0]?.focus({ preventScroll: true }), []);
  const onKey = (e: KeyboardEvent) => {
    const list = items();
    const i = list.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: i + 1, ArrowUp: i - 1 + list.length, Home: 0, End: list.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    list[to % list.length].focus();
  };
  return (
    <div
      ref={pop}
      popover="manual"
      role="menu"
      onKeyDown={onKey}
      className="fixed inset-auto min-w-52 animate-[pop-in_.16s_var(--ease-kit)] rounded-[20px] bg-white p-1.5 text-tx shadow-win"
    >
      {actions.map((a) => (
        <button
          key={a.label}
          type="button"
          role="menuitem"
          disabled={a.disabled}
          onClick={() => onPick(a)}
          className="flex min-h-11 w-full items-center gap-3 rounded-fld px-3 text-left enabled:hover:bg-hov focus-visible:bg-hov disabled:text-mut-2 focus-visible:outline-none"
        >
          <a.icon className="size-[18px] flex-none" />
          {a.label}
        </button>
      ))}
    </div>
  );
}

/* ---------- Страницы ---------- */

const SIZES = [10, 20, 50];

/** Размер страницы раздела помнит этот браузер. */
export function usePageSize(section: string) {
  const key = `medcrm.rows.${section}`;
  const [size, set] = useState(() => {
    const saved = Number(localStorage.getItem(key));
    return SIZES.includes(saved) ? saved : SIZES[0];
  });
  return [
    size,
    (n: number) => {
      localStorage.setItem(key, String(n));
      set(n);
    },
  ] as const;
}

/** До семи страниц — все номера, дальше края, соседи текущей и «…» (0). */
export function pageNumbers(page: number, pages: number) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const from = page <= 4 ? 2 : Math.min(page - 1, pages - 4);
  const to = page >= pages - 3 ? pages - 1 : Math.max(page + 1, 5);
  const mid = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  return [1, ...(from > 2 ? [0] : []), ...mid, ...(to < pages - 1 ? [0] : []), pages];
}

/** Полоса под списком. Видна всегда, пока есть строки: место не прыгает, и ясно, сколько их всего. */
export function Pagination({
  page,
  size,
  total,
  onPage,
  onSize,
}: {
  page: number;
  size: number;
  total: number;
  onPage: (n: number) => void;
  onSize: (n: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const pages = Math.ceil(total / size);
  const go = (n: number) => {
    onPage(n);
    // Длинную страницу листают снизу: следующую показываем с начала. Если начало и так видно, не дёргаем.
    const card = box.current!.parentElement!;
    const top = card.getBoundingClientRect().top;
    // На странице врача прокручивается содержимое вкладки, а над секцией могут стоять другие.
    const pane = card.closest("[data-pane]");
    if (!pane) return void (top < 0 && scrollTo({ top: 0 }));
    const inner = pane.scrollHeight > pane.clientHeight + 1;
    const start = inner ? pane.getBoundingClientRect().top : 72;
    if (top < start) (inner ? pane : window).scrollBy({ top: top - start });
  };
  const item = "num grid h-9 min-w-9 place-items-center rounded-full px-2 text-[13px] transition";
  const arrow = (label: string, Icon: LucideIcon, to: number) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={to < 1 || to > pages}
      onClick={() => go(to)}
      className={cx(item, "bg-soft hover:bg-hov disabled:bg-transparent disabled:text-mut-2")}
    >
      <Icon className="size-[18px]" />
    </button>
  );
  return (
    <div ref={box} className="@container mt-3">
      <div className="flex items-center justify-between gap-3">
        <Select aria-label="Строк на странице" value={String(size)} onChange={(e) => onSize(Number(e.target.value))} className="h-9 w-24 rounded-full pr-3 pl-4">
          {SIZES.map((n) => (
            <option key={n} value={String(n)}>
              {n}
            </option>
          ))}
        </Select>
        <div className="flex items-center gap-3">
          <span className="num text-[13px] whitespace-nowrap text-mut">
            {num((page - 1) * size + 1)}–{num(Math.min(page * size, total))} из {num(total)}
          </span>
          <nav aria-label="Страницы списка" className="flex items-center gap-1">
            {arrow("Предыдущая страница", ChevronLeft, page - 1)}
            <span className="hidden items-center gap-1 @min-[600px]:flex">
              {pageNumbers(page, pages).map((n, i) =>
                n ? (
                  <button
                    key={n}
                    type="button"
                    aria-label={`Страница ${n}`}
                    aria-current={n === page ? "page" : undefined}
                    onClick={() => n !== page && go(n)}
                    className={cx(item, n === page ? "bg-navy text-white" : "hover:bg-hov")}
                  >
                    {n}
                  </button>
                ) : (
                  <span key={`gap${i}`} aria-hidden className="w-6 text-center text-mut">
                    …
                  </span>
                ),
              )}
            </span>
            {arrow("Следующая страница", ChevronRight, page + 1)}
          </nav>
        </div>
      </div>
    </div>
  );
}
