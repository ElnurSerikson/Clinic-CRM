import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Ban, CalendarPlus, CircleCheck, Pencil, UserPlus } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { freeWindows, type Interval } from "../../convex/lib/schedule";
import { plain } from "../../convex/lib/text";
import { NO_SPEC, plural, soonest } from "../lib/format";
import { useAction, useLast, useNow, useQuery } from "../lib/hooks";
import { DateInput } from "../ui/date-picker";
import { BulkBar, Check44, RowActions, useSelection, type RowAction } from "../ui/list-tools";
import { Drawer } from "../ui/overlay";
import { Chips, Filters, PageHead, SearchBox, Sort, sortBy, type SortOption } from "../ui/toolbar";
import { toast } from "../ui/toast";
import { Options, Select } from "../ui/select";
import { Avatar, Btn, Card, Empty, Field, Loading, Tag } from "../ui/ui";
import { AppointmentDrawer, type Target } from "./appointment-drawer";
import { BookingsDialog, leavingText } from "./bookings-dialog";
import { checkPerson, emptyPerson, fromForm, PersonFields } from "./person-fields";

type D = FunctionReturnType<typeof api.doctors.list>[number] & {
  freeToday: boolean;
  freeOnDate: boolean;
  next?: { date: string; start: number } | null;
  load?: number;
  revenue?: number;
};
const CHIPS = { all: "Все врачи", today: "Работают сегодня", free: "Есть свободные окна", inactive: "Неактивные" };
const inChip: Record<keyof typeof CHIPS, (d: D) => boolean> = {
  all: () => true,
  today: (d) => d.worksToday,
  free: (d) => d.freeToday,
  inactive: (d) => !d.active,
};
const SORT = {
  name: { label: "По ФИО, от А до Я", by: (d) => d.name },
  next: { label: "Раньше свободное окно", by: (d) => d.next && `${d.next.date} ${String(d.next.start).padStart(4, "0")}` },
  busy: { label: "Больше загруженность за 30 дней", by: (d) => d.load, desc: true },
  idle: { label: "Меньше загруженность за 30 дней", by: (d) => d.load },
  // Чем раньше начал практику, тем больше стаж.
  exp: { label: "Больше стаж", by: (d) => d.practiceSince },
  revenue: { label: "Больше выручка за 30 дней", by: (d) => d.revenue, desc: true },
} satisfies Record<string, SortOption<D>>;
const SORT0: keyof typeof SORT = "name";
const NONE = { spec: "", service: "" as Id<"services"> | "", free: "", date: "", status: "" };
const START = { q: "", chip: "all" as keyof typeof CHIPS, f: NONE, sort: SORT0 as keyof typeof SORT };
/** Где был список, когда открыли карточку: после возврата он на том же месте. */
let kept: typeof START | null = null;

export function DoctorsPage() {
  const { date: today, minute } = useNow(15);
  const [first] = useState(kept ?? START);
  useEffect(() => {
    kept = null;
  }, []);
  const [q, setQ] = useState(first.q);
  const [chip, setChip] = useState(first.chip);
  const [f, setF] = useState(first.f);
  const [sort, setSort] = useState(first.sort);
  const [adding, setAdding] = useState(false);
  const [target, book] = useState<Target | null>(null);
  /** Врач, которого выключают, а к нему ещё записаны: сначала показываем записи. */
  const [asking, ask] = useState<D | null>(null);
  const setActive = useMutation(api.doctors.setActive);
  const { busy, run } = useAction();
  const navigate = useNavigate();
  const onDate = f.free === "date" && f.date ? f.date : undefined;
  const list = useLast(useQuery(api.doctors.list, { today }));
  // Расчёты по записям и деньгам запрашиваем, только когда по ним фильтруют или сортируют.
  const later = !!onDate && onDate > today;
  const dated = useLast(useQuery(api.doctors.freeOn, later ? { date: onDate } : "skip"));
  const nextFree = useLast(useQuery(api.doctors.nextFree, sort === "next" ? { today } : "skip"));
  const month = useLast(useQuery(api.doctors.month, sort === "busy" || sort === "idle" || sort === "revenue" ? { today } : "skip"));
  const rows = (later && !dated ? undefined : list)?.map((d): D => {
    const left = (windows: Interval[] = []) => freeWindows(windows, [], minute);
    const [soon] = left(d.windowsToday);
    const onDay = dated?.find((x) => x._id === d._id)?.windows;
    const m = month?.find((x) => x._id === d._id);
    return {
      ...d,
      freeToday: !!soon,
      freeOnDate: onDate === today ? !!soon : later && !!onDay?.length,
      next: soon ? { date: today, start: soon.start } : nextFree?.find((x) => x._id === d._id)?.next,
      load: m?.load,
      revenue: m?.revenue,
    };
  });
  const services = useQuery(api.services.list);

  const text = plain(q);
  const filtered = (rows ?? []).filter(
    (d) =>
      text.split(/\s+/).every((w) => plain(`${d.name} ${d.specialization}`).includes(w)) &&
      (!f.spec || d.specialization === f.spec) &&
      (!f.service || d.serviceIds.includes(f.service)) &&
      (!f.free ||
        (f.free === "today" ? d.freeToday : f.free === "tomorrow" ? d.freeTomorrow : !onDate || d.freeOnDate)) &&
      (!f.status || (f.status === "on") === d.active),
  );
  const shown = sortBy(filtered.filter(inChip[chip]), SORT[sort]);
  const specs = [...new Set(rows?.map((d) => d.specialization).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ru"));

  const ids = shown.map((d) => d._id);
  const sel = useSelection(ids, ids);
  const chosen = shown.filter((d) => sel.has(d._id));

  const open = (d: D) => {
    kept = { q, chip, f, sort };
    navigate(`/doctors/${d._id}`);
  };
  /** Вопроса нет, пока нет записей: ошибку отменяют кнопкой в сообщении. */
  const turn = async (list: D[], active: boolean, force = false) => {
    const r = await run(() => setActive({ ids: list.map((d) => d._id), active, force }));
    if (!r) return;
    const { done, waiting } = r;
    if (list.length === 1 && waiting.length) return ask(list[0]);
    const left = waiting.length ? `Остались с предстоящими записями: ${waiting.length}` : "";
    if (!done.length) return left && toast(left, "bad");
    const what = done.length === 1 ? list.find((d) => d._id === done[0])!.name : plural(done.length, "врач", "врача", "врачей");
    toast(`${active ? "Включено" : "Выключено"}: ${what}${left && `. ${left}`}`, "ok", {
      label: "Отменить",
      onClick: () => void run(() => setActive({ ids: done, active: !active, force: true })),
    });
  };
  const actions = (d: D): RowAction[] => [
    { label: "Изменить", icon: Pencil, onClick: () => open(d) },
    // Выключенного врача нет в расписании, записать к нему нельзя.
    { label: "Записать на приём", icon: CalendarPlus, disabled: !d.active, onClick: () => book({ date: today, start: soonest(minute), doctorId: d._id }) },
    d.active
      ? { label: "Выключить", icon: Ban, onClick: () => turn([d], false) }
      : { label: "Включить", icon: CircleCheck, onClick: () => turn([d], true) },
  ];

  return (
    <>
      <PageHead
        title="Врачи"
        bar={
          <>
            <SearchBox value={q} onChange={setQ} placeholder="ФИО или специализация" />
            <Filters count={[f.spec, f.service, f.free, f.status].filter(Boolean).length} value={f} initial={NONE} onApply={setF}>
              {(f, set) => (
                <>
                  <Field label="Специализация">
                    <Select value={f.spec} onChange={(e) => set({ spec: e.target.value })}>
                      <option value="">Все</option>
                      {specs.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Доступность">
                    <Select value={f.free} onChange={(e) => set({ free: e.target.value, date: "" })}>
                      <option value="">Все</option>
                      <Options of={{ today: "Сегодня", tomorrow: "Завтра", date: "Выбранная дата" }} />
                    </Select>
                  </Field>
                  {f.free === "date" && (
                    <DateInput aria-label="Дата доступности" min={today} value={f.date} onChange={(date) => set({ date })} />
                  )}
                  <Field label="Статус">
                    <Select value={f.status} onChange={(e) => set({ status: e.target.value })}>
                      <option value="">Все</option>
                      <Options of={{ on: "Активные", off: "Неактивные" }} />
                    </Select>
                  </Field>
                  <Field label="Услуга">
                    <Select value={f.service} onChange={(e) => set({ service: e.target.value as typeof f.service })}>
                      <option value="">Все</option>
                      {services?.filter((x) => !x.archived).map((x) => (
                        <option key={x._id} value={x._id}>
                          {x.name}
                        </option>
                      ))}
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
          Добавить врача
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
            free: filtered.filter(inChip.free).length,
            inactive: filtered.filter(inChip.inactive).length,
          }
        }
      />
      {!rows ? (
        <Loading />
      ) : shown.length ? (
        // Узкая карточка (две в ряд на планшете) чуть плотнее. Фото ровно по высоте текста.
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-4 xl:grid-cols-[repeat(auto-fill,minmax(350px,1fr))] xl:gap-5">
          {shown.map((d) => {
            const [last, rest] = d.name.split(/ (.*)/, 2);
            return (
              <li
                key={d._id}
                data-on={sel.has(d._id) || undefined}
                onClick={() => open(d)}
                className="group @container relative cursor-pointer rounded-card bg-white transition hover:bg-navy-l data-on:bg-navy-l"
              >
                <div className="flex items-center gap-3.5 p-[18px] @min-[330px]:gap-5 @min-[330px]:p-6">
                  <Avatar name={d.name} src={d.photo} size="size-24 text-2xl [&>span]:group-hover:bg-hov [&>span]:group-data-on:bg-hov @min-[330px]:size-[104px] @min-[330px]:text-[26px]" />
                  <div className="min-w-0 flex-1">
                    <Link
                      to={`/doctors/${d._id}`}
                      className="block text-base leading-[22px] font-medium"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                        e.preventDefault();
                        open(d);
                      }}
                    >
                      <span className="block truncate pr-7">{last}</span>
                      <span className="block truncate">{rest}</span>
                    </Link>
                    <p className="mt-0.5 truncate leading-5 text-mut group-hover:text-tx2 group-data-on:text-tx2">{d.specialization || NO_SPEC}</p>
                    <div className="mt-2 flex flex-wrap gap-1.5 @min-[330px]:mt-3.5 [&>span]:px-2.5">
                      <Tag tone="soft">{d.serviceIds.length ? plural(d.serviceIds.length, "услуга", "услуги", "услуг") : "Нет услуг"}</Tag>
                      <Tag tone={d.active ? "on" : "soft"}>{d.active ? "Активен" : "Неактивен"}</Tag>
                    </div>
                  </div>
                </div>
                <Check44 label={`Выбрать: ${d.name}`} checked={sel.has(d._id)} onChange={(on, shift) => sel.toggle(d._id, on, shift)} className="absolute -top-0.5 -left-0.5 @min-[330px]:top-0.5 @min-[330px]:left-0.5" />
                <div className="absolute top-0.5 right-0.5 @min-[330px]:top-1.5 @min-[330px]:right-1.5">
                  <RowActions menu name={d.name} actions={actions(d)} />
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <Card>
          <Empty title={rows.length ? "Ничего не нашли" : "Врачей нет"}>
            {rows.length > 0 && (
              <Btn
                variant="soft"
                onClick={() => {
                  setQ("");
                  setChip("all");
                  setF(NONE);
                }}
              >
                Сбросить всё
              </Btn>
            )}
          </Empty>
        </Card>
      )}
      <BulkBar count={sel.picked.length} total={shown.length} onAll={sel.everything} onClear={sel.clear}>
        {chosen.some((d) => !d.active) && (
          <Btn sm variant="white" icon={CircleCheck} disabled={busy} onClick={() => turn(chosen, true)}>
            Включить
          </Btn>
        )}
        {chosen.some((d) => d.active) && (
          <Btn sm variant="white" icon={Ban} disabled={busy} onClick={() => turn(chosen, false)}>
            Выключить
          </Btn>
        )}
      </BulkBar>
      {target && <AppointmentDrawer target={target} onClose={() => book(null)} />}
      {asking && (
        <Leaving
          d={asking}
          onClose={() => ask(null)}
          onConfirm={() => {
            ask(null);
            turn([asking], false, true);
          }}
        />
      )}
      {adding && <DoctorForm onClose={() => setAdding(false)} onCreated={(id) => navigate(`/doctors/${id}`)} />}
    </>
  );
}

function Leaving({ d, onClose, onConfirm }: { d: D; onClose: () => void; onConfirm: () => void }) {
  const list = useQuery(api.doctors.upcoming, { id: d._id });
  if (!list) return null;
  return <BookingsDialog title="К врачу записаны пациенты" text={leavingText(list.length)} list={list} back="Отмена" confirm="Выключить врача" onConfirm={onConfirm} onClose={onClose} />;
}

/** Поля те же, что у нового пациента. Специальность, график и услуги заполняют на странице врача. */
function DoctorForm({ onClose, onCreated }: { onClose: () => void; onCreated: (id: Id<"doctors">) => void }) {
  const [form, set] = useState(emptyPerson);
  const save = useMutation(api.doctors.save);
  const { busy, run } = useAction();
  return (
    <Drawer
      title="Новый врач"
      onClose={onClose}
      footer={
        <>
          <Btn variant="soft" onClick={onClose}>
            Отмена
          </Btn>
          <Btn type="submit" form="doctor" disabled={busy}>
            Добавить врача
          </Btn>
        </>
      }
    >
      <form
        id="doctor"
        className="grid gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const problem = checkPerson(form, true);
          if (problem) return toast(problem, "bad");
          const id = await run(() => save({ ...fromForm(form), specialization: "", active: true }), "Врач добавлен");
          if (id) onCreated(id);
        }}
      >
        <PersonFields value={form} onChange={set} phoneRequired email />
      </form>
    </Drawer>
  );
}
