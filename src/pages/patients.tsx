import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { UserPlus } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { api } from "../../convex/_generated/api";
import { plain } from "../../convex/lib/text";
import { addDays } from "../../convex/lib/schedule";
import { age, dateShort, money, phone, years } from "../lib/format";
import { useNow } from "../lib/hooks";
import { DateInput } from "../ui/date-picker";
import { Drawer } from "../ui/overlay";
import { Chips, Filters, PageHead, SearchBox, Sort, sortBy, type SortState } from "../ui/toolbar";
import { Options, Select } from "../ui/select";
import { Avatar, Btn, Card, Cell, Empty, Field, Loading, Row, Table } from "../ui/ui";
import { PatientCreate } from "./patient-create";

type P = FunctionReturnType<typeof api.patients.list>[number];

const CHIPS = { all: "Все пациенты", today: "Записаны сегодня", noshow: "Не явились", debt: "Есть задолженность" };
const inChip: Record<keyof typeof CHIPS, (p: P) => boolean> = {
  all: () => true,
  today: (p) => p.today,
  // Показываем только тех, с кем ещё нужно связаться: не пришёл, не перезаписан и не был после неявки.
  noshow: (p) => !!p.lastNoShow && !p.nextVisit && (p.lastVisit ?? "") <= p.lastNoShow,
  debt: (p) => p.debt > 0,
};

const NONE = { doctor: "", last: "", from: "", to: "", next: "", count: "", debt: "" };
const SORT = {
  last: ["Последнее посещение", "Давние → недавние", "Недавние → давние"],
  created: ["Дата регистрации", "Старые → новые", "Новые → старые"],
  name: ["ФИО", "А–Я", "Я–А"],
  visits: ["Количество посещений", "Меньше → больше", "Больше → меньше"],
  paid: ["Общая сумма оплат", "Меньше → больше", "Больше → меньше"],
  debt: ["Сумма задолженности", "Меньше → больше", "Больше → меньше"],
} satisfies Record<string, [string, string, string]>;
const sortValue: Record<keyof typeof SORT, (p: P) => string | number | undefined> = {
  last: (p) => p.lastVisit,
  created: (p) => p.createdAt,
  name: (p) => p.name,
  visits: (p) => p.visits,
  paid: (p) => p.paid,
  debt: (p) => p.debt,
};
const PAGE = 50;

export function PatientsPage() {
  const { date: today } = useNow();
  const rows = useQuery(api.patients.list, { today });
  const doctors = useQuery(api.services.doctorOptions);
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [chip, setChip] = useState<keyof typeof CHIPS>("all");
  const [f, setF] = useState(NONE);
  const [sort, setSort] = useState<SortState<keyof typeof SORT>>({ key: "last", desc: true });
  const [limit, setLimit] = useState(PAGE);
  const [adding, setAdding] = useState(false);
  const set = (p: Partial<typeof NONE>) => setF((x) => ({ ...x, ...p }));

  const text = plain(q);
  const digits = /\p{L}/u.test(text) ? "" : text.replace(/\D/g, "");
  const match = (p: P) =>
    !text ||
    (digits
      ? p.phoneDigits.includes(digits) || p.phoneDigits.includes(digits.replace(/^8/, "7")) || !!p.iin?.includes(digits)
      : text.split(/\s+/).every((w) => plain(p.name).includes(w)));

  const lastOk = (p: P) => {
    if (!f.last) return true;
    const d = p.lastVisit;
    if (!d) return false;
    if (f.last === "today") return d === today;
    if (f.last === "old") return d < addDays(today, -90);
    if (f.last === "range") return (!f.from || d >= f.from) && (!f.to || d <= f.to);
    return d > addDays(today, -Number(f.last)) && d <= today;
  };
  const nextOk = (p: P) =>
    !f.next ||
    (f.next === "none"
      ? !p.nextVisit
      : !!p.nextVisit &&
        (f.next === "any" || (f.next === "today" ? p.today : p.nextVisit <= addDays(today, 7))));
  const filtered = (rows ?? []).filter(
    (p) =>
      match(p) &&
      (!f.doctor || p.doctorIds.some((d) => d === f.doctor)) &&
      lastOk(p) &&
      nextOk(p) &&
      (!f.count || (f.count === "2" ? p.visits >= 2 : p.visits === Number(f.count))) &&
      (!f.debt || (f.debt === "yes") === p.debt > 0),
  );
  const shown = sortBy(filtered.filter(inChip[chip]), sortValue[sort.key], sort.desc);
  const count = [f.doctor, f.last, f.next, f.count, f.debt].filter(Boolean).length;
  const reset = () => {
    setQ("");
    setChip("all");
    setF(NONE);
  };

  return (
    <>
      <PageHead
        title="Пациенты"
        bar={
          <>
            <SearchBox value={q} onChange={setQ} placeholder="ФИО, телефон или ИИН" />
            <Filters count={count} onReset={() => setF(NONE)}>
              <Field label="Врач">
                <Select value={f.doctor} onChange={(e) => set({ doctor: e.target.value })}>
                  <option value="">Все врачи</option>
                  {doctors?.map((d) => (
                    <option key={d._id} value={d._id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Последнее посещение">
                <Select value={f.last} onChange={(e) => set({ last: e.target.value, from: "", to: "" })}>
                  <option value="">Любое</option>
                  <Options of={{ today: "Сегодня" }} />
                  <option value="7">За 7 дней</option>
                  <option value="30">За 30 дней</option>
                  <option value="90">За 90 дней</option>
                  <option value="old">Более 90 дней назад</option>
                  <option value="range">Свой период</option>
                </Select>
              </Field>
              {f.last === "range" && (
                <div className="grid grid-cols-2 gap-2">
                  <DateInput aria-label="С даты" value={f.from} max={f.to} onChange={(from) => set({ from })} />
                  <DateInput aria-label="По дату" value={f.to} min={f.from} onChange={(to) => set({ to })} />
                </div>
              )}
              <Field label="Предстоящая запись">
                <Select value={f.next} onChange={(e) => set({ next: e.target.value })}>
                  <option value="">Все</option>
                  <Options of={{ any: "Есть запись", none: "Нет записи", today: "Сегодня", week: "Ближайшие 7 дней" }} />
                </Select>
              </Field>
              <Field label="Количество посещений">
                <Select value={f.count} onChange={(e) => set({ count: e.target.value })}>
                  <option value="">Все</option>
                  <option value="0">Ни одного</option>
                  <option value="1">Одно</option>
                  <option value="2">Два и более</option>
                </Select>
              </Field>
              <Field label="Задолженность">
                <Select value={f.debt} onChange={(e) => set({ debt: e.target.value })}>
                  <option value="">Все</option>
                  <Options of={{ yes: "Есть", no: "Нет" }} />
                </Select>
              </Field>
            </Filters>
            <Sort labels={SORT} value={sort} onChange={setSort} />
          </>
        }
      >
        <Btn icon={UserPlus} onClick={() => setAdding(true)}>
          Добавить пациента
        </Btn>
      </PageHead>
      <Chips
        options={CHIPS}
        value={chip}
        onChange={setChip}
        counts={
          rows && {
            all: filtered.length,
            today: filtered.filter(inChip.today).length,
            noshow: filtered.filter(inChip.noshow).length,
            debt: filtered.filter(inChip.debt).length,
          }
        }
      />
      <Card>
        {!rows ? (
          <Loading rows={8} />
        ) : shown.length ? (
          <>
            <Table head={["ФИО", "Возраст", "Телефон", ["Визиты", "right"], "Последний визит", ["Оплачено", "right"]]}>
              {shown.slice(0, limit).map((p) => {
                const a = age(p.birthDate, today);
                return (
                  <Row key={p._id} onClick={() => navigate(`/patients/${p._id}`)}>
                    <Cell>
                      <span className="flex items-center gap-3">
                        <Avatar name={p.name} size="size-9 text-xs" />
                        <span>
                          <Link to={`/patients/${p._id}`} className="font-medium" onClick={(e) => e.stopPropagation()}>
                            {p.name}
                          </Link>
                          {p.debt > 0 && <span className="num block text-[12.5px] text-red-h">Долг {money(p.debt)}</span>}
                        </span>
                      </span>
                    </Cell>
                    <Cell>{a === undefined ? "—" : years(a)}</Cell>
                    <Cell className="num whitespace-nowrap">{phone(p.phone)}</Cell>
                    <Cell right>{p.visits}</Cell>
                    <Cell>{dateShort(p.lastVisit)}</Cell>
                    <Cell right>{money(p.paid)}</Cell>
                  </Row>
                );
              })}
            </Table>
            {shown.length > limit && (
              <div className="mt-3 text-center">
                <Btn variant="soft" onClick={() => setLimit(limit + PAGE)}>
                  Показать ещё
                </Btn>
              </div>
            )}
          </>
        ) : rows.length ? (
          <Empty title="Никого не нашли" text="Измените запрос или сбросьте фильтры.">
            <Btn variant="soft" onClick={reset}>
              Сбросить всё
            </Btn>
          </Empty>
        ) : (
          <Empty title="Пациентов пока нет" text="Добавьте первого пациента или создайте его вместе с записью." />
        )}
      </Card>
      {adding && (
        <Drawer title="Новый пациент" onClose={() => setAdding(false)}>
          <PatientCreate email onCancel={() => setAdding(false)} onDone={(id) => navigate(`/patients/${id}`)} />
        </Drawer>
      )}
    </>
  );
}
