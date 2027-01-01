import { Check, ChevronDown } from "lucide-react";
import {
  Children,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import { useFloating } from "./floating";
import { INPUT, cx } from "./ui";

type Item = { value: string; text: string; note?: string; disabled?: boolean };
type OptionProps = { value?: string; disabled?: boolean; children?: ReactNode; "data-note"?: string };

/** Варианты из словаря «значение — подпись». Ставится только внутрь Select. */
export const Options = ({ of }: { of: Record<string, string> }) =>
  Object.entries(of).map(([k, v]) => (
    <option key={k} value={k}>
      {v}
    </option>
  ));

const read = (children: ReactNode): Item[] =>
  Children.toArray(children)
    .filter(isValidElement)
    .flatMap((el) => {
      if (el.type === Options)
        return Object.entries((el as ReactElement<{ of: Record<string, string> }>).props.of).map(([value, text]) => ({ value, text }));
      const p = el.props as OptionProps;
      const text = Children.toArray(p.children).join("");
      return [{ value: p.value ?? text, text, note: p["data-note"], disabled: p.disabled }];
    });

/**
 * Выпадающий список. Пишется как обычный select: внутри option и Options, data-note — вторая строка варианта.
 * Недоступный вариант с пустым значением — подсказка в поле, в самом списке его нет.
 */
export function Select({
  value,
  onChange,
  children,
  className,
  disabled,
  required,
  "aria-label": label,
}: {
  value: string;
  onChange: (e: { target: { value: string } }) => void;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  required?: boolean;
  "aria-label"?: string;
}) {
  const all = read(children);
  const items = all.filter((x) => !(x.disabled && x.value === ""));
  const current = all.find((x) => x.value === value);
  const [open, set] = useState(false);
  const [active, setActive] = useState(0);
  const [missed, miss] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const id = useId();
  const bad = missed && !value;

  const show = () => {
    setActive(Math.max(0, items.findIndex((x) => x.value === value)));
    set(true);
    // Safari не ставит фокус на кнопку по нажатию, а стрелки и набор букв слушает именно она.
    btn.current?.focus({ preventScroll: true });
  };
  const pick = (i: number) => {
    const x = items[i];
    if (!x || x.disabled) return;
    set(false);
    if (x.value !== value) onChange({ target: { value: x.value } });
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Tab") return set(false);
    const now = Date.now();
    const typing = e.key.length === 1 && (e.key !== " " || (typed.current.text !== "" && now - typed.current.at < 700));
    if (typing) {
      // Набор первых букв переводит к подходящему варианту.
      const text = (now - typed.current.at < 700 ? typed.current.text : "") + e.key.toLowerCase();
      typed.current = { text, at: now };
      const i = items.findIndex((x) => x.text.toLowerCase().startsWith(text));
      if (!open) show();
      if (i >= 0) setActive(i);
      return e.preventDefault();
    }
    const last = items.length - 1;
    const step: Record<string, () => void> = {
      ArrowDown: () => setActive(Math.min(last, active + 1)),
      ArrowUp: () => setActive(Math.max(0, active - 1)),
      Home: () => setActive(0),
      End: () => setActive(last),
      Enter: () => pick(active),
      " ": () => pick(active),
    };
    if (!step[e.key]) return;
    e.preventDefault();
    if (open) step[e.key]();
    else if (e.key !== "Home" && e.key !== "End") show();
  };

  return (
    <span ref={box} className="relative block min-w-0">
      <button
        ref={btn}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        aria-label={label}
        aria-required={required}
        aria-invalid={bad || undefined}
        disabled={disabled}
        onClick={() => (open ? set(false) : show())}
        onKeyDown={onKey}
        className={cx(
          INPUT,
          "flex h-[46px] items-center gap-2 text-left",
          bad && "shadow-[inset_0_0_0_1.5px_var(--color-red)] hover:shadow-[inset_0_0_0_1.5px_var(--color-red)]",
          className,
          open && "bg-white shadow-[inset_0_0_0_1.5px_var(--color-navy)] hover:shadow-[inset_0_0_0_1.5px_var(--color-navy)]",
        )}
      >
        <span className={cx("min-w-0 flex-1 truncate", (!current || current.disabled) && "text-mut")}>
          {current?.text}
          {current?.note && <span className="text-mut"> · {current.note}</span>}
        </span>
        <ChevronDown className={cx("size-4 flex-none transition-transform", open && "rotate-180")} />
      </button>
      {required && (
        // Не даёт отправить форму без выбора; вместо подсказки браузера обводим само поле.
        <input
          required
          tabIndex={-1}
          aria-hidden
          disabled={disabled}
          value={value}
          onChange={() => {}}
          onInvalid={(e) => {
            e.preventDefault();
            miss(true);
            const first = [...(e.currentTarget.form?.elements ?? [])].find((x) => "validity" in x && !(x as HTMLInputElement).validity.valid);
            if (first === e.currentTarget) btn.current?.focus();
          }}
          className="pointer-events-none absolute inset-0 opacity-0"
        />
      )}
      {bad && <small className="mt-1.5 block text-[12.5px] text-red-h">Выберите вариант</small>}
      {open && <List id={id} items={items} value={value} active={active} anchor={btn} back={btn} box={box} onActive={setActive} onPick={pick} onClose={() => set(false)} />}
    </span>
  );
}

/** Окно со списком вариантов: общее для Select и поля времени. */
export function List({
  id,
  items,
  value,
  active,
  anchor,
  back,
  box,
  fit = 320,
  empty = "Нет вариантов",
  onActive,
  onPick,
  onClose,
}: {
  id: string;
  items: Item[];
  value: string;
  active: number;
  anchor: RefObject<HTMLElement | null>;
  back: RefObject<HTMLElement | null>;
  box: RefObject<HTMLElement | null>;
  fit?: number;
  /** Что написать, когда показать нечего. */
  empty?: string;
  onActive: (i: number) => void;
  onPick: (i: number) => void;
  onClose: () => void;
}) {
  const pop = useRef<HTMLDivElement>(null);
  useFloating({ pop, anchor, box, back, onClose, fit });
  const opened = useRef(false);
  useEffect(() => {
    pop.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: opened.current ? "nearest" : "center" });
    opened.current = true;
  }, [active]);
  return (
    <div
      ref={pop}
      id={id}
      popover="manual"
      role="listbox"
      // Фокус остаётся на поле, а нажатие не доходит до <label>, внутри которого стоит список.
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => e.preventDefault()}
      className="fixed inset-auto scroll-py-1.5 overflow-y-auto overscroll-contain rounded-[20px] bg-white p-1.5 text-[14px] text-tx shadow-win animate-[pop-in_.16s_var(--ease-kit)]"
    >
      {items.length === 0 && <p className="px-3 py-2.5 text-mut">{empty}</p>}
      {items.map((x, i) => (
        <div
          key={x.value}
          id={`${id}-${i}`}
          data-i={i}
          role="option"
          aria-selected={x.value === value}
          aria-disabled={x.disabled || undefined}
          onMouseMove={() => i !== active && onActive(i)}
          onClick={() => onPick(i)}
          className={cx(
            "flex min-h-10 cursor-pointer items-center gap-3 rounded-fld px-3 py-2 leading-snug",
            i === active && "bg-hov",
            x.disabled && "cursor-default text-mut-2",
          )}
        >
          <span className="min-w-0 flex-1 wrap-break-word">
            <span className={cx("block", x.value === value && "font-medium")}>{x.text}</span>
            {x.note && <span className="num block text-[12.5px] text-mut">{x.note}</span>}
          </span>
          {x.value === value && <Check className="size-4 flex-none" />}
        </div>
      ))}
    </div>
  );
}
