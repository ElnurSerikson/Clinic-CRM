import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { addDays, clinicNow, weekday } from "../../convex/lib/schedule";
import { dateHead, dateText, maskDate, month, monthYear, parseDate } from "../lib/format";
import { useFloating } from "./floating";
import { IconBtn, INPUT, cx } from "./ui";

const WEEK = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const YEARS = 20;

/** Плитка календаря: выбранная и сегодняшняя выделены. */
const tile = (on: boolean, now: boolean) =>
  cx(
    "grid place-items-center rounded-full transition hover:bg-navy-t disabled:pointer-events-none disabled:text-grey",
    now && "bg-navy-t font-medium",
    on && "bg-navy font-medium text-white hover:bg-navy-h",
  );

/** Тот же день через n месяцев; 31-е число превращается в последний день короткого месяца. */
function addMonths(date: string, n: number) {
  const [y, m, d] = date.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}

/** Чипса с датой: по нажатию открывает календарь. */
export function DateChip({ value, onChange, className }: { value: string; onChange: (d: string) => void; className?: string }) {
  const [open, set] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const chip = useRef<HTMLButtonElement>(null);
  return (
    <div ref={box} className={className}>
      {/* На телефоне шрифт меньше: рядом стоят стрелки, а дата должна помещаться целиком. */}
      <h2 className="text-[min(3.9vw,15px)] md:text-[17px]">
        <button
          ref={chip}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          title="Выбрать дату"
          onClick={() => set(!open)}
          className={cx(
            "flex h-10 w-full items-center gap-2 rounded-full px-3.5 transition md:gap-2.5",
            open ? "bg-navy-t" : "bg-white hover:bg-navy-t",
          )}
        >
          <CalendarDays className="size-[18px] flex-none" />
          <span className="truncate">{dateHead(value)}</span>
        </button>
      </h2>
      {open && <Calendar anchor={box} back={chip} value={value} onPick={onChange} onClose={() => set(false)} />}
    </div>
  );
}

/**
 * Поле даты для форм и фильтров: дату можно набрать цифрами или выбрать в календаре.
 * Наружу отдаёт YYYY-MM-DD или пустую строку. Недописанную дату наружу не отдаёт и не даёт отправить форму.
 */
export function DateInput({
  value,
  onChange,
  min,
  max,
  required,
  form,
  className,
  inputClassName,
  "aria-label": label,
}: {
  value: string;
  onChange: (d: string) => void;
  min?: string;
  max?: string;
  required?: boolean;
  form?: string;
  className?: string;
  inputClassName?: string;
  "aria-label"?: string;
}) {
  const [text, setText] = useState(() => dateText(value));
  const [seen, see] = useState(value);
  const [open, set] = useState(false);
  const [touched, touch] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const typed = parseDate(text);
  // Дату поменяли снаружи — показываем новую; пока человек печатает, его текст не трогаем.
  if (value !== seen) {
    see(value);
    if (value !== typed) setText(dateText(value));
  }

  const error = !text
    ? ""
    : !typed
      ? "Введите дату полностью: ДД.ММ.ГГГГ"
      : min && typed < min
        ? `Не раньше ${dateText(min)}`
        : max && typed > max
          ? `Не позже ${dateText(max)}`
          : "";
  useEffect(() => input.current?.setCustomValidity(error), [error]);

  return (
    <span ref={box} className={cx("relative block min-w-0", className)}>
      <input
        ref={input}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="ДД.ММ.ГГГГ"
        aria-label={label}
        aria-invalid={(touched && !!error) || undefined}
        title={(touched && error) || undefined}
        required={required}
        form={form}
        value={text}
        onChange={(e) => {
          const el = e.target;
          const next = maskDate(el.value, text, el.selectionStart === el.value.length);
          setText(next);
          const iso = parseDate(next);
          if (iso || !next) onChange(iso);
        }}
        onBlur={() => {
          touch(true);
          // Приводим 1.5.2026 к 01.05.2026 и возвращаем прежнюю дату, если новую не приняли.
          if (typed || !text) setText(dateText(value));
        }}
        className={cx(
          INPUT,
          "num h-[46px] pr-9 pl-4",
          touched && error && "shadow-[inset_0_0_0_1.5px_var(--color-red)] hover:shadow-[inset_0_0_0_1.5px_var(--color-red)]",
          inputClassName,
        )}
      />
      <button
        ref={btn}
        type="button"
        aria-label="Открыть календарь"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => set(!open)}
        className="absolute top-1/2 right-1 grid size-8 -translate-y-1/2 place-items-center rounded-full transition hover:bg-navy-t disabled:pointer-events-none disabled:text-mut-2"
      >
        <CalendarDays className="size-[17px]" />
      </button>
      {open && <Calendar anchor={box} back={btn} value={value} min={min || undefined} max={max || undefined} onPick={onChange} onClose={() => set(false)} />}
    </span>
  );
}

/**
 * Календарь поверх всего: дни, месяцы и годы.
 */
function Calendar({
  anchor,
  back,
  value,
  min = "1900-01-01",
  max = "2100-12-31",
  onPick,
  onClose,
}: {
  anchor: RefObject<HTMLElement | null>;
  /** Куда вернуть фокус после закрытия. */
  back: RefObject<HTMLElement | null>;
  value: string;
  min?: string;
  max?: string;
  onPick: (d: string) => void;
  onClose: () => void;
}) {
  const [today] = useState(() => clinicNow(Date.now()).date);
  const clamp = (d: string) => (d < min ? min : d > max ? max : d);
  // День под курсором клавиатуры; его месяц и показываем.
  const [cursor, setCursor] = useState(() => clamp(value || today));
  const [view, setView] = useState<"days" | "months" | "years">("days");
  const pop = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const year = Number(cursor.slice(0, 4));
  const [page, setPage] = useState(0);

  useFloating({ pop, anchor, back, onClose });
  useEffect(() => {
    if (follow.current) pop.current?.querySelector<HTMLElement>("[data-current]")?.focus({ preventScroll: true });
    follow.current = false;
  }, [cursor, view]);

  const go = (d: string) => setCursor(clamp(d));
  const show = (v: typeof view) => {
    follow.current = true;
    setPage(0);
    setView(v);
  };
  const pick = (d: string) => {
    onPick(d);
    onClose();
    back.current?.focus({ preventScroll: true });
  };

  const first = cursor.slice(0, 8) + "01";
  const start = addDays(first, 1 - weekday(first));
  // Всегда шесть недель, чтобы окно не меняло высоту при листании.
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const from = Math.floor(year / YEARS) * YEARS + page * YEARS;
  const years = Array.from({ length: YEARS }, (_, i) => from + i);

  const onKey = (e: KeyboardEvent) => {
    const step: Record<string, () => string> = {
      ArrowLeft: () => addDays(cursor, -1),
      ArrowRight: () => addDays(cursor, 1),
      ArrowUp: () => addDays(cursor, -7),
      ArrowDown: () => addDays(cursor, 7),
      Home: () => addDays(cursor, 1 - weekday(cursor)),
      End: () => addDays(cursor, 7 - weekday(cursor)),
      PageUp: () => addMonths(cursor, -1),
      PageDown: () => addMonths(cursor, 1),
    };
    const next = step[e.key]?.();
    if (!next) return;
    e.preventDefault();
    follow.current = clamp(next) !== cursor;
    go(next);
  };

  const nav = {
    days: {
      title: monthYear(cursor),
      hint: "Выбрать год и месяц",
      prev: "Предыдущий месяц",
      next: "Следующий месяц",
      step: (n: number) => go(addMonths(cursor, n)),
      noPrev: first <= min,
      noNext: addMonths(first, 1) > max,
    },
    months: {
      title: String(year),
      hint: "Выбрать год",
      prev: "Предыдущий год",
      next: "Следующий год",
      step: (n: number) => go(addMonths(cursor, 12 * n)),
      noPrev: `${year}-01-01` <= min,
      noNext: `${year + 1}-01-01` > max,
    },
    years: {
      title: `${from} – ${from + YEARS - 1}`,
      hint: "Вернуться к дням",
      prev: "Предыдущие годы",
      next: "Следующие годы",
      step: (n: number) => setPage(page + n),
      noPrev: `${from}-01-01` <= min,
      noNext: `${from + YEARS}-01-01` > max,
    },
  }[view];

  return (
    <div
      ref={pop}
      popover="manual"
      role="dialog"
      aria-label="Выбор даты"
      // Поле может стоять внутри <label>: без этого нажатие мимо дня переводило бы фокус в поле.
      onClick={(e) => e.preventDefault()}
      className="fixed inset-auto w-[312px] rounded-card bg-white p-4 text-[14px] font-normal tracking-normal text-tx shadow-win animate-[pop-in_.16s_var(--ease-kit)]"
    >
      <div className="mb-3 flex items-center gap-1.5">
        <button
          type="button"
          title={nav.hint}
          aria-live="polite"
          onClick={() => show(view === "days" ? "years" : view === "months" ? "years" : "days")}
          className="num mr-auto flex h-9 items-center gap-1.5 rounded-full px-3 text-[15px] font-medium transition hover:bg-navy-t"
        >
          {nav.title}
          <ChevronDown className={cx("size-4 transition-transform", view === "years" && "rotate-180")} />
        </button>
        <IconBtn icon={ChevronLeft} label={nav.prev} disabled={nav.noPrev} className="size-9 bg-soft" onClick={() => nav.step(-1)} />
        <IconBtn icon={ChevronRight} label={nav.next} disabled={nav.noNext} className="size-9 bg-soft" onClick={() => nav.step(1)} />
      </div>
      {view === "days" && (
        <>
          <div aria-hidden className="grid h-[30px] grid-cols-7 items-center text-center text-[12px] text-mut">
            {WEEK.map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>
          <div onKeyDown={onKey} className="num grid grid-cols-7 gap-y-0.5">
            {days.map((d) => (
              <button
                key={d}
                type="button"
                data-current={d === cursor || undefined}
                tabIndex={d === cursor ? 0 : -1}
                disabled={d < min || d > max}
                aria-label={`${dateHead(d)} ${d.slice(0, 4)}`}
                aria-pressed={d === value}
                aria-current={d === today ? "date" : undefined}
                onClick={() => pick(d)}
                className={cx(
                  "mx-auto size-9",
                  d.slice(0, 7) !== cursor.slice(0, 7) ? "text-mut-2" : weekday(d) > 5 && "text-mut",
                  tile(d === value, d === today),
                )}
              >
                {Number(d.slice(8))}
              </button>
            ))}
          </div>
        </>
      )}
      {/* Высота как у шести недель: окно не прыгает при смене вида. */}
      {view === "months" && (
        <div className="grid h-[256px] grid-cols-3 gap-2">
          {Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`).map((m) => (
            <button
              key={m}
              type="button"
              data-current={m === cursor.slice(0, 7) || undefined}
              disabled={m < min.slice(0, 7) || m > max.slice(0, 7)}
              aria-label={monthYear(m)}
              onClick={() => {
                go(addMonths(cursor, Number(m.slice(5)) - Number(cursor.slice(5, 7))));
                show("days");
              }}
              className={tile(m === value.slice(0, 7), m === today.slice(0, 7))}
            >
              {month(m)}
            </button>
          ))}
        </div>
      )}
      {view === "years" && (
        <div className="num grid h-[256px] grid-cols-4 gap-2">
          {years.map((y) => (
            <button
              key={y}
              type="button"
              data-current={y === year || undefined}
              disabled={y < Number(min.slice(0, 4)) || y > Number(max.slice(0, 4))}
              onClick={() => {
                go(addMonths(cursor, 12 * (y - year)));
                show("months");
              }}
              className={tile(String(y) === value.slice(0, 4), String(y) === today.slice(0, 4))}
            >
              {y}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
