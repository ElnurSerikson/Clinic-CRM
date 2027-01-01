import { Trash2, X, type LucideIcon } from "lucide-react";
import type { ButtonHTMLAttributes, ComponentProps, ReactNode } from "react";
import { twMerge } from "tailwind-merge";
import { num } from "../lib/format";

/** Склеивает классы; при конфликте побеждает последний. */
export const cx = (...c: (string | false | null | undefined)[]) => twMerge(c);

const VARIANT = {
  pri: "bg-navy text-white hover:bg-navy-h",
  soft: "bg-soft text-navy hover:bg-hov",
  white: "bg-white text-navy hover:bg-navy-l",
  danger: "bg-red-t text-red-h hover:bg-[#fbdcdc]",
  ghost: "text-navy hover:bg-hov",
};
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof VARIANT;
  sm?: boolean;
  icon?: LucideIcon;
};
export function Btn({ variant = "pri", sm, icon: Icon, className, children, ...p }: BtnProps) {
  return (
    <button
      type="button"
      data-next={variant === "pri" || undefined}
      {...p}
      className={cx(
        "inline-flex flex-none items-center justify-center gap-2 rounded-full font-medium whitespace-nowrap transition active:scale-[.97]",
        "disabled:bg-grey disabled:text-mut disabled:active:scale-100",
        sm ? "h-9 px-4 text-[13px]" : "h-[42px] px-5",
        VARIANT[variant],
        className,
      )}
    >
      {Icon && <Icon className="size-[17px]" />}
      {children}
    </button>
  );
}

/**
 * Ряд кнопок действия. Синяя кнопка (подтвердить, следующий шаг) всегда встаёт справа,
 * остальные (отмена, назад) — слева. В разметке отмена идёт первой.
 */
export const Actions = ({ className, children }: { className?: string; children: ReactNode }) => (
  <div className={cx("flex flex-wrap items-center gap-2 [&>[data-next]]:ml-auto", className)}>{children}</div>
);

export function IconBtn({
  icon: Icon,
  label,
  className,
  ...p
}: { icon: LucideIcon; label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...p}
      className={cx(
        "grid size-10 flex-none place-items-center rounded-full transition hover:bg-hov disabled:text-mut-2",
        className ?? "bg-white hover:bg-navy-l",
      )}
    >
      <Icon className="size-[18px]" />
    </button>
  );
}

export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cx("grid min-w-0 content-start gap-1.5", className)}>
      <span className="text-[13px] text-tx2">{label}</span>
      {children}
      {hint && <small className="text-[12.5px] text-mut">{hint}</small>}
    </label>
  );
}

/** Блок в рамке внутри дровера. Название снаружи, над рамкой, как подпись у поля. */
export const Group = ({ label, className, children }: { label: string; className?: string; children: ReactNode }) => (
  <section aria-label={label} className="grid min-w-0 gap-1.5">
    <span className="text-[13px] text-tx2">{label}</span>
    <div className={cx("grid gap-3 rounded-in p-4 shadow-[inset_0_0_0_1px_var(--color-line-2)]", className)}>{children}</div>
  </section>
);

export const INPUT =
  "w-full min-w-0 rounded-fld bg-soft px-4 shadow-[inset_0_0_0_1px_transparent] transition placeholder:text-mut hover:shadow-[inset_0_0_0_1px_var(--color-line-2)] focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--color-navy)] focus-visible:outline-none disabled:bg-grey disabled:text-mut";

export const Input = ({ className, ...p }: ComponentProps<"input">) => (
  <input {...p} className={cx(INPUT, "h-[46px]", className)} />
);
export const Area = ({ className, ...p }: ComponentProps<"textarea">) => (
  <textarea rows={3} {...p} className={cx(INPUT, "resize-y py-3", className)} />
);

/** Сумма в тенге: только цифры, с разделением разрядов. */
export function MoneyInput({
  value,
  onChange,
  ...p
}: { value: number | null; onChange: (n: number | null) => void } & Omit<
  ComponentProps<"input">,
  "value" | "onChange"
>) {
  return (
    <span className="relative block">
      <Input
        {...p}
        inputMode="numeric"
        className="num pr-9"
        value={value === null ? "" : num(value)}
        onChange={(e) => {
          const d = e.target.value.replace(/\D/g, "").slice(0, 10);
          onChange(d ? Number(d) : null);
        }}
      />
      <span className="absolute top-1/2 right-4 -translate-y-1/2 text-mut">₸</span>
    </span>
  );
}

export function Toggle({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex items-center gap-4 rounded-fld bg-soft px-4 py-3">
      <span className="min-w-0 flex-1">
        {label}
        {hint && <small className="block text-[12.5px] text-mut">{hint}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="relative h-[26px] w-11 flex-none appearance-none rounded-full bg-navy-3 transition after:absolute after:top-[3px] after:left-[3px] after:size-5 after:rounded-full after:bg-white after:transition checked:bg-navy checked:after:translate-x-[18px] disabled:opacity-45"
      />
    </label>
  );
}

/** Выбор одного из нескольких коротких вариантов. */
export function Segmented<K extends string>({
  options,
  value,
  onChange,
  label,
  disabled,
  icons,
}: {
  options: Record<K, string>;
  icons?: Record<K, LucideIcon>;
  value: K;
  onChange: (k: K) => void;
  label: string;
  disabled?: (k: K) => boolean;
}) {
  return (
    <div role="group" aria-label={label} className="no-bar flex max-w-full gap-1.5 overflow-x-auto">
      {(Object.keys(options) as K[]).map((k) => {
        const Icon: LucideIcon | undefined = icons?.[k];
        return (
          <button
            key={k}
            type="button"
            aria-pressed={k === value}
            disabled={disabled?.(k)}
            onClick={() => onChange(k)}
            className={cx(
              "flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full px-2 text-[13px] whitespace-nowrap transition focus-visible:-outline-offset-2 md:px-3.5",
              k === value ? "bg-navy text-white" : "bg-soft text-tx2 enabled:hover:bg-navy-l disabled:text-mut-2",
            )}
          >
            {Icon && <Icon size={16} strokeWidth={1.7} className="flex-none max-[359px]:hidden" />}
            {options[k]}
          </button>
        );
      })}
    </div>
  );
}

/** Вкладки: отдельные капсулы поровну делят всю ширину, активная синяя, остальные цвета полей. Четыре на телефоне встают в два ряда, чтобы все были видны. */
export function Tabs<K extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: Record<K, { label: string; icon: LucideIcon }>;
  value: K;
  onChange: (k: K) => void;
}) {
  const keys = Object.keys(tabs) as K[];
  return (
    <div role="tablist" className={cx("grid w-full flex-none gap-2", keys.length > 3 ? "grid-cols-2 @min-[560px]:grid-cols-4" : "grid-cols-3")}>
      {keys.map((k) => {
        const { label, icon: Icon } = tabs[k];
        return (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={k === value}
            onClick={() => onChange(k)}
            className={cx(
              "inline-flex h-12 min-w-0 items-center justify-center gap-2 rounded-full px-1 whitespace-nowrap transition",
              k === value ? "bg-navy text-white" : "bg-soft hover:bg-navy-l",
            )}
          >
            <Icon className="size-[17px] flex-none" />
            {label}
          </button>
        );
      })}
    </div>
  );
}

const TONE = {
  plain: "bg-white text-tx2",
  soft: "bg-soft text-tx2",
  booked: "bg-navy-3 text-navy",
  /* Темнее цвета наведения: на голубой карточке бейдж виден и не перекрашивается. */
  on: "bg-navy-3 text-navy",
  ok: "bg-navy-l text-navy",
  info: "bg-navy-t text-navy-2",
  bad: "bg-red-t text-red-h",
};
export const Tag = ({ tone = "plain", children }: { tone?: keyof typeof TONE; children: ReactNode }) => (
  <span
    className={cx(
      "inline-flex min-h-6 max-w-full items-center rounded-full px-3 py-0.5 text-xs font-medium whitespace-nowrap",
      TONE[tone],
    )}
  >
    {children}
  </span>
);

export function VisitTag({ status, cancelled }: { status: "booked" | "visited" | "noshow"; cancelled?: boolean }) {
  if (cancelled) return <Tag tone="bad">Отменена</Tag>;
  if (status === "booked") return <Tag tone="booked">Записан</Tag>;
  return status === "visited" ? <Tag tone="ok">Посетил</Tag> : <Tag tone="info">Не явился</Tag>;
}

export function Card({
  title,
  action,
  children,
  className,
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cx("min-w-0 rounded-card bg-white p-5", className)}>
      {title && (
        <div className="mb-4 flex flex-wrap items-center gap-2 border-b border-line pb-3.5 *:min-h-9 has-[+.overflow-x-auto]:mb-1.5">
          <h2 className="mr-auto flex items-center text-[17px]">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Avatar({ name, src, size = "size-10 text-[13px]" }: { name: string; src?: string | null; size?: string }) {
  const initials = name.split(" ").slice(0, 2).map((w) => w[0]).join("");
  return (
    <span aria-hidden className={cx("block flex-none", size)}>
      {src ? (
        <img src={src} alt="" className="size-full rounded-full object-cover" />
      ) : (
        <span className="grid size-full place-items-center rounded-full bg-navy-t font-medium transition group-hover:bg-navy-l group-data-on:bg-navy-l">{initials}</span>
      )}
    </span>
  );
}

/** Пустая секция: везде одна короткая строка. Пояснение (text) — только для ошибок, когда без него непонятно, что делать. */
export const Empty = ({ title, text, children }: { title: string; text?: string; children?: ReactNode }) => (
  <div className="grid justify-items-center gap-1 px-4 py-8 text-center">
    <p className={text ? "text-base font-medium" : "text-mut"}>{title}</p>
    {text && <p className="max-w-sm text-mut">{text}</p>}
    {children && <div className="mt-3">{children}</div>}
  </div>
);

export const Loading = ({ rows = 5 }: { rows?: number }) => (
  <div aria-label="Загрузка" role="status" className="grid gap-2">
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} className="h-14 animate-pulse rounded-in bg-grey/70" />
    ))}
  </div>
);

/** Таблица в стиле кита: строки-капсулы. Первая ячейка должна содержать ссылку или кнопку. */
type Head = string | [text: string, align: "right" | "left", className?: string];
/**
 * Колонки стоят слева друг за другом, свободное место забирает последняя. Число — ширина секции, с которой всё
 * помещается в одну строку; в секции уже колонки делят ширину сами, пустоты там нет.
 */
const HUG = {
  880: "@min-[880px]:[&_:is(td,th)]:whitespace-nowrap @min-[880px]:[&_:is(td,th):nth-last-child(1_of_:not([data-tail]))]:w-full",
  1200: "@min-[1200px]:[&_:is(td,th)]:whitespace-nowrap @min-[1200px]:[&_:is(td,th):nth-last-child(1_of_:not([data-tail]))]:w-full",
};
/** Длинное имя или название в таблице с hug: ширина по тексту, но не шире 280px, дальше перенос. */
export const HUG_TEXT = "@min-[880px]:w-max @min-[880px]:max-w-[280px] @min-[880px]:whitespace-normal";
/** lead — галочка «выбрать всё» в шапке, tail — справа есть колонка действий. */
export function Table({
  head,
  children,
  min = 760,
  lead,
  tail,
  tight,
  hug,
}: {
  head: Head[];
  children: ReactNode;
  min?: number;
  lead?: ReactNode;
  tail?: boolean;
  /** В узкой секции поля ячеек меньше: место достаётся длинным названиям услуг. */
  tight?: boolean;
  hug?: keyof typeof HUG;
}) {
  const table = (
    <div className={cx("-mx-2 overflow-x-auto px-2", hug && HUG[hug], tight && "@max-[700px]:[&_:is(td,th):not(.p-0)]:px-2")}>
      <table className="w-full border-separate border-spacing-y-2" style={{ minWidth: min }}>
        <thead>
          <tr>
            {lead && (
              <th scope="col" className="w-px p-0 align-bottom">
                {lead}
              </th>
            )}
            {head.map((h) => {
              const [text, align, className] = Array.isArray(h) ? h : [h];
              return (
                <th key={text} scope="col" className={cx("px-3.5 pb-0.5 text-[13px] font-normal whitespace-nowrap text-mut", align === "right" ? "text-right" : "text-left", className)}>
                  {text}
                </th>
              );
            })}
            {tail && (
              <th scope="col" data-tail className="w-px">
                <span className="sr-only">Действия</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
  return hug ? <div className="@container">{table}</div> : table;
}
export const Row = ({ onClick, on, children }: { onClick?: () => void; on?: boolean; children: ReactNode }) => (
  <tr onClick={onClick} data-on={on || undefined} className={cx("group", onClick && "cursor-pointer")}>
    {children}
  </tr>
);
/** tail — ячейка с кнопками действий у правого края. */
export const Cell = ({ right, tail, className, children }: { right?: boolean; tail?: boolean; className?: string; children: ReactNode }) => (
  <td
    data-tail={tail || undefined}
    className={cx(
      "bg-soft px-3.5 py-2.5 transition first:rounded-l-in last:rounded-r-in group-hover:bg-hov group-data-on:bg-hov",
      right && "num text-right whitespace-nowrap",
      className,
    )}
  >
    {children}
  </td>
);

/**
 * Строка таблицы на телефоне и узком планшете. Текст одного размера и жирности, второстепенное отличается только цветом.
 * lead — аватар слева, side — кнопка справа.
 */
export const Line = ({
  title,
  action,
  note,
  tag,
  right,
  lead,
  side,
  onClick,
}: {
  title: string;
  action?: string;
  note: string;
  tag?: ReactNode;
  right: ReactNode;
  lead?: ReactNode;
  side?: ReactNode;
  onClick?: () => void;
}) => (
  <li onClick={onClick} className={cx("flex items-center gap-3 rounded-in bg-soft px-3.5 py-2.5", !!side && "pr-2", onClick && "cursor-pointer transition hover:bg-hov")}>
    {lead}
    <div className="min-w-0 flex-1">
      {onClick ? (
        <button type="button" className="flex w-full gap-3 text-left">
          <span className="min-w-0 flex-1 truncate">{title}</span>
          {action && <span className="underline underline-offset-4">{action}</span>}
        </button>
      ) : (
        <p className="truncate">{title}</p>
      )}
      <div className="num flex min-h-6 items-center justify-between gap-3 whitespace-nowrap">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-mut">{note}</span>
          {tag}
        </span>
        {right}
      </div>
    </div>
    {side}
  </li>
);

/** Данные только для чтения в дроверах: слева название, справа значение, между строками тонкие линии. inner — внутри блока, у которого уже есть своя рамка. */
export const Facts = ({ inner, children }: { inner?: boolean; children: ReactNode }) => (
  <dl className={cx("divide-y divide-line", inner ? "border-y border-line first:border-t-0" : "rounded-in border border-line px-4 py-1")}>{children}</dl>
);

export const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 py-2.5">
    <dt className="text-mut">{label}</dt>
    <dd className="num min-w-0 break-words">{children || "—"}</dd>
  </div>
);

export const Kpi = ({ label, children, bad }: { label: string; children: ReactNode; bad?: boolean }) => (
  <div className="rounded-card bg-white px-5 py-4">
    <p className="text-[13px] text-mut">{label}</p>
    <p className={cx("mt-1 text-[26px] leading-tight font-medium tracking-tight", bad && "text-red-h")}>{children}</p>
  </div>
);

export const Note = ({ tone = "info", children }: { tone?: "info" | "bad"; children: ReactNode }) => (
  <div className={cx("rounded-in px-4 py-3 text-[13.5px]", { info: "bg-navy-t", bad: "bg-red-t" }[tone])}>
    {children}
  </div>
);

export const ClearX = ({ onClick, label }: { onClick: () => void; label: string }) => (
  <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-7 flex-none place-items-center rounded-full text-mut hover:bg-hov">
    <X className="size-4" />
  </button>
);

export const FileInput = ({ className, ...p }: Omit<ComponentProps<"input">, "type">) => (
  <input type="file" {...p} className={cx("w-full min-w-0 rounded-fld bg-soft p-3 file:mr-3 file:rounded-full file:bg-white file:px-4 file:py-2", className)} />
);

/** Серая строка списка: название, под ним мелкие подробности, справа корзина. С href нажатие на строку открывает файл. */
export function NoteRow({
  title,
  children,
  href,
  removeLabel,
  disabled,
  onRemove,
}: {
  title: ReactNode;
  children: ReactNode;
  href?: string;
  removeLabel: string;
  disabled?: boolean;
  onRemove: () => void;
}) {
  const text = (
    <>
      <span className="block wrap-break-word">{title}</span>
      <span className="block text-[12.5px] wrap-break-word text-mut">{children}</span>
    </>
  );
  return (
    <li className={cx("relative flex items-center gap-3 rounded-in bg-soft py-1.5 pr-2 pl-4", href && "transition hover:bg-hov")}>
      {href ? (
        <a href={href} target="_blank" rel="noreferrer" title="Открыть файл" className="min-w-0 flex-1 font-medium after:absolute after:inset-0 after:rounded-in [&>span+span]:font-normal">
          {text}
        </a>
      ) : (
        <span className="min-w-0 flex-1">{text}</span>
      )}
      <IconBtn icon={Trash2} className="relative z-1" label={removeLabel} disabled={disabled} onClick={onRemove} />
    </li>
  );
}
