import { Clock } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { maskTime, readTime, time } from "../lib/format";
import { List } from "./select";
import { INPUT, cx } from "./ui";

/** В списке — рабочая часть дня через 15 минут. Остальное время (07:20, 23:00) набирают в поле. */
const TIMES = Array.from({ length: 61 }, (_, i) => 420 + i * 15);
const ITEMS = TIMES.map((m) => ({ value: String(m), text: time(m) }));

/** Поле времени: можно выбрать из списка или набрать цифрами. Значение — минуты от начала дня, шаг 5 минут. */
export function TimeInput({
  value,
  onChange,
  form,
  className,
  inputClassName,
  "aria-label": label,
}: {
  value: number;
  onChange: (m: number) => void;
  form?: string;
  className?: string;
  inputClassName?: string;
  "aria-label"?: string;
}) {
  const [text, setText] = useState(() => time(value));
  const [seen, see] = useState(value);
  const [open, set] = useState(false);
  const [touched, touch] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const [active, setActive] = useState(0);
  const id = useId();
  const typed = readTime(text);
  // Время поменяли снаружи — показываем новое; пока человек печатает, его текст не трогаем.
  if (value !== seen) {
    see(value);
    if (value !== typed) setText(time(value));
  }
  const error = !text || typed !== null ? "" : "Введите время с шагом 5 минут, например 09:30";
  useEffect(() => input.current?.setCustomValidity(error), [error]);

  const show = () => {
    // Ближайшее к текущему время: 09:20 в списке нет, встаём на 09:15.
    setActive(Math.max(0, Math.min(TIMES.length - 1, Math.round((value - TIMES[0]) / 15))));
    set(true);
  };
  const pick = (i: number) => {
    set(false);
    setText(time(TIMES[i]));
    onChange(TIMES[i]);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Tab") return set(false);
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) {
      e.preventDefault();
      if (open) setActive(Math.max(0, Math.min(TIMES.length - 1, active + step)));
      else show();
    } else if (open && e.key === "Enter") {
      e.preventDefault();
      pick(active);
    }
  };

  return (
    <span ref={box} onKeyDown={onKey} className={cx("relative block min-w-0", className)}>
      <input
        ref={input}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        onClick={show}
        inputMode="numeric"
        autoComplete="off"
        placeholder="ЧЧ:ММ"
        aria-label={label}
        aria-invalid={(touched && !!error) || undefined}
        title={(touched && error) || undefined}
        required
        form={form}
        value={text}
        onChange={(e) => {
          const next = maskTime(e.target.value, text);
          setText(next);
          set(false);
          const m = readTime(next);
          if (m !== null) onChange(m);
        }}
        onBlur={() => {
          touch(true);
          if (typed !== null) setText(time(typed));
        }}
        className={cx(
          INPUT,
          "num h-[46px] pr-9 pl-3.5",
          touched && error && "shadow-[inset_0_0_0_1.5px_var(--color-red)] hover:shadow-[inset_0_0_0_1.5px_var(--color-red)]",
          inputClassName,
        )}
      />
      <button
        ref={btn}
        type="button"
        aria-label="Выбрать время"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? set(false) : show())}
        className="absolute top-1/2 right-1 grid size-8 -translate-y-1/2 place-items-center rounded-full transition hover:bg-navy-t disabled:pointer-events-none disabled:text-mut-2"
      >
        <Clock className="size-[17px]" />
      </button>
      {open && <List id={id} items={ITEMS} value={String(value)} active={active} anchor={box} back={btn} box={box} fit={264} onActive={setActive} onPick={pick} onClose={() => set(false)} />}
    </span>
  );
}
