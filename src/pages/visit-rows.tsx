import { type ReactNode, useState } from "react";
import type { Id } from "../../convex/_generated/dataModel";
import { dateShort, money, plural, time } from "../lib/format";
import { ROWS, useMedia } from "../lib/hooks";
import { Drawer } from "../ui/overlay";
import { Btn, Cell, cx, Empty, Fact, Facts, Line, Row, Table, VisitTag } from "../ui/ui";

/** Строки визитов, платежей и услуг в одну линию и одной высоты. Остальное о строке — в дровере по нажатию. */
export const LINE = "h-[52px] py-0 whitespace-nowrap";
/** Колонка забирает свободную ширину. В тесноте название встаёт в две строки, высота строки та же. */
export const FILL = cx(LINE, "w-full whitespace-normal leading-tight");

const initials = (name: string) => name.split(" ").map((w, i) => (i ? `${w[0]}.` : w)).join(" ");

export type VisitRow = {
  _id: Id<"appointments">;
  date: string;
  start: number;
  status: "booked" | "visited" | "noshow";
  cancelled: boolean;
  service: string;
};

export const statusText = (v: VisitRow) => (v.cancelled ? "Отменена" : { booked: "Записан", visited: "Посетил", noshow: "Не явился" }[v.status]);

/** Предстоящие по порядку и прошедшие с последнего. С сервера внутри дня — порядок создания, время сортируем здесь. */
export function splitVisits<V extends VisitRow>(visits: V[], today: string) {
  const isNext = (v: V) => !v.cancelled && v.status === "booked" && v.date >= today;
  const late = (a: V, b: V) => b.date.localeCompare(a.date) || b.start - a.start;
  return {
    next: visits.filter(isNext).sort((a, b) => late(b, a)),
    past: visits.filter((v) => !isNext(v)).sort(late),
  };
}

/** Визиты пациента (who — врач) или врача (who — пациент): одна таблица на обеих страницах. */
export function VisitTable<V extends VisitRow>({ rows, head, who, onOpen }: { rows: V[]; head: "Врач" | "Пациент"; who: (v: V) => string; onOpen: (id: V["_id"]) => void }) {
  const cards = !useMedia(ROWS);
  if (!rows.length) return <Empty title="Визитов нет" />;
  if (cards)
    return (
      <ul className="grid grid-cols-1 gap-2">
        {rows.map((v) => (
          <Line
            key={v._id}
            // Врач у пациента виден в дровере, а у врача без имени пациента строка ничего не говорит.
            title={head === "Пациент" ? `${initials(who(v))} · ${v.service}` : v.service}
            note={`${dateShort(v.date)}, ${time(v.start)}`}
            right={<VisitTag status={v.status} cancelled={v.cancelled} />}
            onClick={() => onOpen(v._id)}
          />
        ))}
      </ul>
    );
  return (
    <Table head={["Дата", "Статус", head, "Услуга"]} min={0} tight>
      {rows.map((v) => (
        <Row key={v._id} onClick={() => onOpen(v._id)}>
          <Cell className={cx(LINE, "num")}>
            <button type="button">
              {dateShort(v.date)}, {time(v.start)}
            </button>
          </Cell>
          <Cell className={LINE}>
            <VisitTag status={v.status} cancelled={v.cancelled} />
          </Cell>
          <Cell className={LINE}>
            <span className="@min-[900px]:hidden">{initials(who(v))}</span>
            <span className="hidden @min-[900px]:inline">{who(v)}</span>
          </Cell>
          <Cell className={FILL}>
            <span className="line-clamp-2">{v.service}</span>
          </Cell>
        </Row>
      ))}
    </Table>
  );
}

/** Услуги с количеством и суммой: «Полученные» у пациента, «Оказанные» у врача. id — когда у разных услуг может совпасть название. */
export function ServiceSums({ rows, sum, onOpen }: { rows: { id?: string; name: string; count: number; sum: number; last?: string }[]; sum: string; onOpen?: (id: string) => void }) {
  const cards = !useMedia(ROWS);
  const dated = rows.some((s) => s.last);
  if (!rows.length) return <Empty title="Услуг нет" />;
  if (cards)
    return (
      <ul className="grid grid-cols-1 gap-2">
        {rows.map((s) => (
          <Line key={s.id ?? s.name} title={s.name} note={plural(s.count, "раз", "раза", "раз") + (s.last ? ` · ${dateShort(s.last)}` : "")} right={money(s.sum)} onClick={onOpen && (() => onOpen(s.id ?? s.name))} />
        ))}
      </ul>
    );
  return (
    <Table head={["Кол-во", sum, ...(dated ? ["Последний визит"] : []), "Услуга"]} min={0} tight>
      {rows.map((s) => (
        <Row key={s.id ?? s.name} onClick={onOpen && (() => onOpen(s.id ?? s.name))}>
          <Cell className={cx(LINE, "num")}>{onOpen ? <button type="button" aria-label={`${s.name}: подробнее`}>{s.count}</button> : s.count}</Cell>
          <Cell className={cx(LINE, "num")}>{money(s.sum)}</Cell>
          {dated && <Cell className={cx(LINE, "num")}>{dateShort(s.last)}</Cell>}
          <Cell className={FILL}>
            <span className="line-clamp-2">{s.name}</span>
          </Cell>
        </Row>
      ))}
    </Table>
  );
}

/** Услуга подробно: сводка (children — деньги, у пациента и врача они разные) и каждый визит. who — врач у пациента, пациент у врача. */
export function ServiceDrawer({
  name,
  count,
  countLabel,
  times,
  children,
  onClose,
}: {
  name: string;
  count: number;
  countLabel: string;
  times: { _id: string; date: string; start: number; price: number; who: string }[];
  children: ReactNode;
  onClose: () => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? times : times.slice(0, 10);
  return (
    <Drawer title="Услуга" onClose={onClose}>
      <Facts>
        <Fact label="Название">{name}</Fact>
        <Fact label={countLabel}>{plural(count, "раз", "раза", "раз")}</Fact>
        {children}
      </Facts>
      {shown.length > 0 && (
        <div className="grid gap-1.5">
          <span className="text-[13px] text-tx2">Визиты</span>
          <Facts>
            {shown.map((v) => (
              <Fact key={v._id} label={`${dateShort(v.date)}, ${time(v.start)}`}>
                {v.who}
                <span className="block text-mut">{money(v.price)}</span>
              </Fact>
            ))}
          </Facts>
          {shown.length < times.length && (
            <Btn variant="soft" className="mt-1.5" onClick={() => setAll(true)}>
              Показать все визиты: {times.length}
            </Btn>
          )}
        </div>
      )}
    </Drawer>
  );
}
