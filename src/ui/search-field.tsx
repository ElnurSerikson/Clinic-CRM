import { Search, X } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { List } from "./select";
import { Input } from "./ui";

/**
 * Поиск прямо в поле. Выбранное стоит в самом поле и остаётся, пока не выбрали другое:
 * нажатие открывает список, ввод ищет, уход без выбора возвращает прежнее.
 * Ищет по Enter или лупе, пустой запрос показывает всех. С live список меняется уже при вводе.
 */
export function SearchField<T extends { _id: string; name: string }>({
  value,
  onChange,
  useRows,
  note,
  live,
  optional,
  placeholder,
  empty,
  hint,
  find,
  clear,
}: {
  value: { _id: string; name: string } | null;
  onChange: (x: T | null) => void;
  /** Хук поиска. null — искать не нужно; undefined в ответ — ещё грузится. */
  useRows: (text: string | null) => T[] | undefined;
  /** Вторая строка варианта. */
  note: (x: T) => string;
  live?: boolean;
  /** Поле можно оставить пустым: у выбранного есть крестик. */
  optional?: boolean;
  placeholder: string;
  /** «Пациент не найден» */
  empty: string;
  /** «Выберите пациента из списка» — если текст ввели, а вариант не выбрали. */
  hint: string;
  /** «Найти пациента» */
  find: string;
  /** «Убрать пациента» */
  clear: string;
}) {
  /** Что набирают. null — не правят, в поле стоит выбранное. */
  const [text, setText] = useState<string | null>(null);
  /** Что ищем. null — список закрыт. */
  const [asked, ask] = useState<string | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const [left, leave] = useState(false);
  const rows = useRows(asked);
  const box = useRef<HTMLSpanElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const id = useId();
  const open = asked !== null && rows !== undefined;
  // Пока не двигались по списку, подсвечено выбранное, а без него первое.
  const at = active ?? Math.max(0, rows?.findIndex((x) => x._id === value?._id) ?? 0);

  const search = (what: string) => {
    setActive(null);
    ask(what);
    field.current?.focus({ preventScroll: true });
  };
  const pick = (i: number) => {
    const p = rows?.[i];
    if (!p) return;
    ask(null);
    setText(null);
    leave(false);
    if (p._id !== value?._id) onChange(p);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      // Enter ищет, а когда список открыт — выбирает. Форму он не отправляет.
      e.preventDefault();
      if (open && rows.length) pick(at);
      else search(text ?? "");
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (open) setActive(Math.max(0, Math.min(rows.length - 1, at + (e.key === "ArrowDown" ? 1 : -1))));
      else search(text ?? "");
    } else if (e.key === "Tab") ask(null);
  };

  return (
    <span ref={box} className="relative block min-w-0">
      <Input
        ref={field}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open && rows.length ? `${id}-${at}` : undefined}
        enterKeyHint="search"
        autoComplete="off"
        placeholder={placeholder}
        className="truncate pr-12"
        value={text ?? value?.name ?? ""}
        // Имя выделено целиком: можно сразу набирать другое.
        onFocus={(e) => e.target.select()}
        onClick={() => asked === null && search(text ?? "")}
        onChange={(e) => {
          const v = e.target.value;
          setText(v);
          leave(false);
          setActive(v.trim() ? 0 : null);
          ask(live || !v.trim() ? v : null);
        }}
        onKeyDown={onKey}
        onBlur={() => {
          ask(null);
          if (text === null) return;
          if (!text.trim()) {
            setText(null);
            if (optional && value) onChange(null);
          } else if (value) setText(null);
          else leave(true);
        }}
      />
      {optional && value && text === null ? (
        <button
          type="button"
          aria-label={clear}
          title={clear}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            ask(null);
            onChange(null);
          }}
          className="absolute top-0 right-0 grid size-[46px] place-items-center"
        >
          <X className="size-4" />
        </button>
      ) : (
        <button
          type="button"
          aria-label={find}
          title={find}
          // Фокус остаётся в поле, иначе набранное сбросится раньше поиска.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => search(text ?? "")}
          className="absolute top-0 right-0 grid size-[46px] place-items-center"
        >
          <Search className="size-[18px]" />
        </button>
      )}
      {left && text && <small className="mt-1.5 block text-[12.5px] text-red-h">{hint}</small>}
      {open && (
        <List
          id={id}
          items={rows.map((p) => ({ value: p._id, text: p.name, note: note(p) }))}
          empty={empty}
          value={value?._id ?? ""}
          active={at}
          anchor={field}
          back={field}
          box={box}
          onActive={setActive}
          onPick={pick}
          onClose={() => ask(null)}
        />
      )}
    </span>
  );
}
