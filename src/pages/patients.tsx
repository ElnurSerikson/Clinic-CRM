import { useMutation } from "convex/react";
import { Archive, ArchiveRestore, CalendarPlus, Pencil, UserPlus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { plain } from "../../convex/lib/text";
import { addDays } from "../../convex/lib/schedule";
import { dateShort, money, phone, plural, soonest } from "../lib/format";
import { useAction, useMedia, useNow, useQuery } from "../lib/hooks";
import { usePatients, type PatientRow } from "../lib/patients";
import { DateInput } from "../ui/date-picker";
import { BulkBar, Check44, Pagination, RowActions, usePageSize, useSelection, type RowAction } from "../ui/list-tools";
import { Chips, Filters, PageHead, SearchBox, Sort, sortBy, type SortOption } from "../ui/toolbar";
import { Options, Select } from "../ui/select";
import { toast } from "../ui/toast";
import { Avatar, Btn, Card, Cell, Empty, Field, Loading, Row, Table, cx, HUG_TEXT } from "../ui/ui";
import { AppointmentDrawer, type Target } from "./appointment-drawer";
import { PatientCreate } from "./patient-create";

type P = PatientRow & { nextVisit?: string; today: boolean };

const CHIPS = { all: "Все пациенты", today: "Записаны сегодня", noshow: "Не явились", debt: "Есть задолженность" };
const inChip: Record<keyof typeof CHIPS, (p: P) => boolean> = {
  all: () => true,
  today: (p) => p.today,
  // Показываем только тех, с кем ещё нужно связаться: не пришёл, не перезаписан и не был после неявки.
  noshow: (p) => !!p.lastNoShow && !p.nextVisit && (p.lastVisit ?? "") <= p.lastNoShow,
  debt: (p) => p.debt > 0,
};

const NONE = { doctor: "", last: "", from: "", to: "", next: "", count: "", debt: "", archive: "" };
const SORT = {
  recent: { label: "Недавно были на приёме", by: (p) => p.lastVisit, desc: true },
  away: { label: "Давно не были на приёме", by: (p) => p.lastVisit },
  created: { label: "Новее по дате регистрации", by: (p) => p.createdAt, desc: true },
  name: { label: "По ФИО, от А до Я", by: (p) => p.name },
  visits: { label: "Больше посещений", by: (p) => p.visits, desc: true },
  paid: { label: "Больше сумма оплат", by: (p) => p.paid, desc: true },
  debt: { label: "Больше задолженность", by: (p) => p.debt, desc: true },
} satisfies Record<string, SortOption<P>>;
const SORT0: keyof typeof SORT = "recent";
const START = { q: "", chip: "all" as keyof typeof CHIPS, f: NONE, sort: SORT0 as keyof typeof SORT, at: { of: "", page: 1 } };
/** Где был список, когда открыли карточку: после возврата он на том же месте. */
let kept: typeof START | null = null;

/** Второстепенные колонки: видны, когда таблице хватает ширины. */
const MID = "hidden @min-[720px]:table-cell";
const WIDE = "hidden whitespace-nowrap @min-[1100px]:table-cell";

export function PatientsPage() {
  const { date: today, minute } = useNow();
  const patients = usePatients();
  const upcoming = useQuery(api.patients.upcoming, { today });
  const rows = useMemo(() => {
    if (!patients || !upcoming) return undefined;
    const next = new Map(upcoming.map((a) => [a.patientId, a.date]));
    return patients.map((p): P => ({ ...p, nextVisit: next.get(p._id), today: next.get(p._id) === today }));
  }, [patients, upcoming, today]);
  const doctors = useQuery(api.services.doctorOptions);
  const navigate = useNavigate();
  const [first] = useState(kept ?? START);
  useEffect(() => {
    kept = null;
  }, []);
  const [q, setQ] = useState(first.q);
  const [chip, setChip] = useState(first.chip);
  const [f, setF] = useState(first.f);
  const [sort, setSort] = useState(first.sort);
  const [at, setAt] = useState(first.at);
  const [size, setSize] = usePageSize("patients");
  const [adding, setAdding] = useState(false);
  const [target, book] = useState<Target | null>(null);
  const setArchived = useMutation(api.patients.setArchived);
  const { busy, run } = useAction();
  const cards = !useMedia("(min-width: 768px)");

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
      p.archived === !!f.archive &&
      match(p) &&
      (!f.doctor || p.doctorIds.some((d) => d === f.doctor)) &&
      lastOk(p) &&
      nextOk(p) &&
      (!f.count || (f.count === "2" ? p.visits >= 2 : p.visits === Number(f.count))) &&
      (!f.debt || (f.debt === "yes") === p.debt > 0),
  );
  const shown = sortBy(filtered.filter(inChip[chip]), SORT[sort]);
  const count = [f.doctor, f.last, f.next, f.count, f.debt, f.archive].filter(Boolean).length;
  // Другой поиск, фильтр или порядок — список с первой страницы.
  const of = JSON.stringify([text, chip, f, sort, size]);
  const page = Math.min(at.of === of ? at.page : 1, Math.max(1, Math.ceil(shown.length / size)));
  const rowsHere = shown.slice((page - 1) * size, page * size);
  const sel = useSelection(
    shown.map((p) => p._id),
    rowsHere.map((p) => p._id),
  );
  const chosen = shown.filter((p) => sel.has(p._id));

  const open = (p: P) => {
    kept = { q, chip, f, sort, at };
    navigate(`/patients/${p._id}`);
  };
  /** В архив или обратно. Вопроса нет: ошибку отменяют кнопкой в сообщении. */
  const move = async (list: P[], archived: boolean) => {
    const done: Id<"patients">[] = [];
    const waiting: string[] = [];
    const ids = list.map((p) => p._id);
    await run(async () => {
      for (let i = 0; i < ids.length; i += 200) {
        const r = await setArchived({ ids: ids.slice(i, i + 200), archived });
        done.push(...r.done);
        waiting.push(...r.waiting);
      }
    });
    const left =
      !done.length && waiting.length === 1
        ? `${waiting[0]}: есть предстоящая запись, в архив нельзя`
        : waiting.length
          ? `Остались с предстоящей записью: ${waiting.length}`
          : "";
    if (!done.length) return left && toast(left, "bad");
    // Иначе в архиве эти пациенты откроются уже выбранными.
    sel.drop(done);
    const what = done.length === 1 ? list.find((p) => p._id === done[0])!.name : plural(done.length, "пациент", "пациента", "пациентов");
    toast(`${archived ? "В архиве" : "Возвращено из архива"}: ${what}${left && `. ${left}`}`, "ok", {
      label: "Отменить",
      onClick: () => void run(async () => {
        for (let i = 0; i < done.length; i += 200) await setArchived({ ids: done.slice(i, i + 200), archived: !archived });
      }),
    });
  };
  const actions = (p: P): RowAction[] => [
    { label: "Изменить", icon: Pencil, onClick: () => open(p) },
    { label: "Записать на приём", icon: CalendarPlus, onClick: () => book({ date: today, start: soonest(minute), patientId: p._id }) },
    p.archived
      ? { label: "Вернуть из архива", icon: ArchiveRestore, onClick: () => move([p], false) }
      : { label: "В архив", icon: Archive, onClick: () => move([p], true) },
  ];
  const debt = (p: P) => p.debt > 0 && <span className="num block text-[12.5px] text-red-h max-md:text-[13px]">Долг {money(p.debt)}</span>;
  const link = (p: P, lines?: boolean) => (
    <Link
      to={`/patients/${p._id}`}
      className="font-medium"
      onClick={(e) => {
        e.stopPropagation();
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        open(p);
      }}
    >
      {/* В карточке на телефоне: фамилия строкой выше, имя и отчество под ней. */}
      {lines ? p.name.split(/ (.*)/, 2).map((x) => <span key={x} className="block truncate">{x}</span>) : p.name}
    </Link>
  );
  const check = (p: P) => <Check44 label={`Выбрать: ${p.name}`} checked={sel.has(p._id)} onChange={(on, shift) => sel.toggle(p._id, on, shift)} />;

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
            <Filters count={count} value={f} initial={NONE} onApply={setF}>
              {(f, set) => (
                <>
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
                  <Field label="Архив">
                    <Select value={f.archive} onChange={(e) => set({ archive: e.target.value })}>
                      <option value="">Без архива</option>
                      <Options of={{ yes: "Только архив" }} />
                    </Select>
                  </Field>
                </>
              )}
            </Filters>
            <Sort options={SORT} value={sort} initial={SORT0} onApply={setSort} />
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
            {cards ? (
              <ul className="grid grid-cols-1 gap-2">
                {rowsHere.map((p) => (
                  // Каркас у всех одинаковый: имя всегда в две строки, данные всегда в две, поэтому карточки одной высоты.
                  <li
                    key={p._id}
                    onClick={() => open(p)}
                    className={cx("cursor-pointer rounded-in pt-2 pb-3 transition", sel.has(p._id) ? "bg-hov" : "bg-soft")}
                  >
                    <div className="flex items-center pr-1.5">
                      {check(p)}
                      <Avatar name={p.name} src={p.photo} size="mr-3 size-10 text-[13px]" />
                      <div className="min-w-0 flex-1 leading-snug">{link(p, true)}</div>
                      <RowActions menu name={p.name} actions={actions(p)} />
                    </div>
                    <dl className="num mt-1.5 grid grid-cols-[1fr_auto] gap-x-3 px-[13px] text-[13px] whitespace-nowrap text-mut">
                      <dt className="sr-only">Телефон</dt>
                      <dd>{phone(p.phone)}</dd>
                      <dt className="sr-only">Дата рождения</dt>
                      <dd className="text-right">{dateShort(p.birthDate)}</dd>
                      <dt className="sr-only">Визиты</dt>
                      <dd>{p.visits ? `${plural(p.visits, "визит", "визита", "визитов")} · ${dateShort(p.lastVisit)}` : "Визитов нет"}</dd>
                      <dt className="sr-only">{p.debt > 0 ? "Задолженность" : "Оплачено"}</dt>
                      <dd className="text-right">{debt(p) || money(p.paid)}</dd>
                    </dl>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="@container">
                <Table
                  min={0}
                  hug={880}
                  tail
                  lead={<Check44 label="Выбрать всех на странице" checked={sel.page.checked} some={sel.page.some} onChange={sel.page.toggle} className="h-7" />}
                  head={[
                    ["ФИО", "left", "pl-1"],
                    ["Дата рождения", "left", WIDE],
                    "Телефон",
                    "Оплачено",
                    ["Визиты", "left", WIDE],
                    ["Последний визит", "left", MID],
                  ]}
                >
                  {rowsHere.map((p) => (
                    <Row key={p._id} on={sel.has(p._id)} onClick={() => open(p)}>
                      <Cell className="w-px p-0">{check(p)}</Cell>
                      {/* Высота с запасом на строку долга, чтобы все строки были одинаковыми. */}
                      <Cell className="h-[60px] pl-1">
                        <span className="flex items-center gap-3">
                          <Avatar name={p.name} src={p.photo} size="size-9 text-xs" />
                          <span className={HUG_TEXT}>
                            {link(p)}
                            {debt(p)}
                          </span>
                        </span>
                      </Cell>
                      <Cell className={WIDE}>{dateShort(p.birthDate)}</Cell>
                      <Cell className="num whitespace-nowrap">{phone(p.phone)}</Cell>
                      <Cell className="num whitespace-nowrap">{money(p.paid)}</Cell>
                      <Cell className={cx("num", WIDE)}>{p.visits}</Cell>
                      <Cell className={cx("whitespace-nowrap", MID)}>{dateShort(p.lastVisit)}</Cell>
                      <Cell tail className="w-px py-1 pr-2 pl-0">
                        <RowActions name={p.name} actions={actions(p)} />
                      </Cell>
                    </Row>
                  ))}
                </Table>
              </div>
            )}
            <Pagination page={page} size={size} total={shown.length} onPage={(n) => setAt({ of, page: n })} onSize={setSize} />
          </>
        ) : rows.length ? (
          <Empty title={f.archive && !rows.some((p) => p.archived) ? "В архиве никого нет" : "Ничего не нашли"}>
            <Btn variant="soft" onClick={reset}>
              Сбросить всё
            </Btn>
          </Empty>
        ) : (
          <Empty title="Пациентов нет" />
        )}
      </Card>
      <BulkBar count={sel.picked.length} total={shown.length} onAll={sel.everything} onClear={sel.clear}>
        <Btn
          sm
          variant="white"
          icon={f.archive ? ArchiveRestore : Archive}
          disabled={busy}
          onClick={() => move(chosen, !f.archive)}
        >
          {f.archive ? "Вернуть" : "В архив"}
        </Btn>
      </BulkBar>
      {target && <AppointmentDrawer target={target} onClose={() => book(null)} />}
      {adding && (
        <PatientCreate drawer onCancel={() => setAdding(false)} onDone={(id) => navigate(`/patients/${id}`)} />
      )}
    </>
  );
}
