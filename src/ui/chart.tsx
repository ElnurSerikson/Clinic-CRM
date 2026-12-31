import { useId } from "react";
import { cx } from "./ui";

type Point = { label: string; value: number };

/** Столбцы по периодам: одна серия, один тон, подсказка при наведении и таблица для скринридера. */
export function Columns({ data, format, max }: { data: Point[]; format: (n: number) => string; max?: number }) {
  const id = useId();
  const top = max ?? Math.max(...data.map((d) => d.value), 0);
  if (!data.some((d) => d.value)) return <p className="py-10 text-center text-mut">Пока нет данных за этот период</p>;
  const peak = data.findIndex((d) => d.value === Math.max(...data.map((x) => x.value)));
  return (
    <figure aria-labelledby={id}>
      <div aria-hidden className="flex h-44 items-end gap-2 border-b border-line-2 pt-7">
        {data.map((d, i) => (
          <div key={i} className="group relative flex h-full flex-1 items-end justify-center">
            <div
              className="relative w-full max-w-9 rounded-t bg-navy-2 transition group-hover:bg-navy"
              style={{ height: `${Math.max(d.value > 0 ? 1.5 : 0, (d.value / top) * 100)}%` }}
            >
              <span
                className={cx(
                  "num absolute bottom-full left-1/2 mb-1 -translate-x-1/2 text-xs whitespace-nowrap",
                  i !== peak && i !== data.length - 1 && "opacity-0",
                  "group-hover:z-10 group-hover:rounded-lg group-hover:bg-navy group-hover:px-2 group-hover:py-1 group-hover:text-white group-hover:opacity-100",
                )}
              >
                {format(d.value)}
              </span>
            </div>
          </div>
        ))}
      </div>
      <div aria-hidden className="mt-1.5 flex gap-2 text-xs text-mut">
        {data.map((d, i) => (
          <span key={i} className="flex-1 text-center">
            {d.label}
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption id={id}>Значения по месяцам</caption>
        <tbody>
          {data.map((d, i) => (
            <tr key={i}>
              <th scope="row">{d.label}</th>
              <td>{format(d.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** Горизонтальный рейтинг: подпись, полоса, значение. */
export function Ranks({ data }: { data: { label: string; value: number; note: string }[] }) {
  const top = Math.max(...data.map((d) => d.value), 1);
  if (!data.length) return <p className="py-6 text-center text-mut">Пока нет данных</p>;
  return (
    <ul className="grid gap-3">
      {data.map((d) => (
        <li key={d.label} className="grid gap-1.5">
          <div className="flex justify-between gap-3">
            <span className="min-w-0">{d.label}</span>
            <span className="num flex-none text-mut">{d.note}</span>
          </div>
          <div aria-hidden className="h-2 rounded bg-grey">
            <div className="h-full rounded bg-navy-2" style={{ width: `${(d.value / top) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
