import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { CalendarDays, ChartColumn, ChevronLeft, ChevronRight, Pencil, Plus, Tags, Trash2, UsersRound } from "lucide-react";
import { useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { addDays, weekday, type WorkDay } from "../../convex/lib/schedule";
import { dateLong, dateShort, dateTiny, duration, EXCEPTION, money, month, phone, plural, SEX, time, VISIT_TYPE, years } from "../lib/format";
import { useAutosave } from "../lib/autosave";
import { useAction, useLast, useMedia, useNow, useUpload } from "../lib/hooks";
import { Columns, Ranks } from "../ui/chart";
import { DateInput } from "../ui/date-picker";
import { Drawer } from "../ui/overlay";
import { Picker } from "../ui/picker";
import { PageHead } from "../ui/toolbar";
import { Options, Select } from "../ui/select";
import { TimeInput } from "../ui/time-picker";
import { Avatar, Btn, Card, Cell, Empty, Field, IconBtn, Info, Input, Kpi, Loading, Row, Segmented, Table, Tabs, Tag } from "../ui/ui";
import { AppointmentDrawer, type Target } from "./appointment-drawer";
import { BookingsDialog, type Booking } from "./bookings-dialog";
import { CalendarGrid } from "./calendar-grid";
import { DoctorForm } from "./doctors";

type D = NonNullable<FunctionReturnType<typeof api.doctors.get>>;
const TABS = {
  schedule: { label: "Расписание", icon: CalendarDays },
  services: { label: "Услуги", icon: Tags },
  patients: { label: "Пациенты", icon: UsersRound },
  analytics: { label: "Аналитика", icon: ChartColumn },
};
type Tab = keyof typeof TABS;
const DAYS = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"];

const BACK = { to: "/doctors", label: "К списку врачей" };

export function DoctorPage() {
  const { id = "" } = useParams();
  const d = useQuery(api.doctors.get, { id });
  const { date: today } = useNow();
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab") ?? "";
  const tab: Tab = raw in TABS ? (raw as Tab) : "schedule";
  const [editing, edit] = useState(false);
  const setPhoto = useMutation(api.doctors.setPhoto);
  const upload = useUpload();
  const { run } = useAction();
  const narrow = !useMedia("(min-width: 768px)");

  if (!d)
    return (
      <>
        <PageHead title="Врач" back={BACK} />
        {d === undefined ? (
          <Loading />
        ) : (
          <Card>
            <Empty title="Врач не найден" />
          </Card>
        )}
      </>
    );
  const name = [d.lastName, d.firstName, d.middleName].filter(Boolean).join(" ");
  const exp = d.practiceSince && Number(today.slice(0, 4)) - d.practiceSince;
  // На телефоне анкета высокая: вкладки стоят под ней, рядом со своим содержимым.
  const tabs = <Tabs tabs={TABS} value={tab} onChange={(t) => setParams(t === "schedule" ? {} : { tab: t }, { replace: true })} />;
  return (
    <>
      <PageHead title={name} back={BACK} bar={!narrow && tabs}>
        <Btn icon={Pencil} onClick={() => edit(true)}>
          Изменить
        </Btn>
      </PageHead>
      <Card>
        <div className="flex flex-wrap items-start gap-5">
          <Avatar
            name={name}
            src={d.photo}
            size="size-24 text-2xl"
            onPick={(f) => run(async () => setPhoto({ id: d._id, storageId: await upload(f) }), "Фото обновлено")}
          />
          <div className="min-w-0 flex-1 basis-72">
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-[17px]">
                {d.specialization}
                {exp !== undefined && <span className="text-mut"> · стаж {exp ? years(exp) : "меньше года"}</span>}
              </p>
              <Tag tone={d.active ? "ok" : "soft"}>{d.active ? "Активен" : "Неактивен"}</Tag>
            </div>
            <dl className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-x-4 gap-y-3">
              <Info label="Дата рождения">{dateLong(d.birthDate)}</Info>
              <Info label="Пол">{d.sex && SEX[d.sex]}</Info>
              <Info label="ИИН">{d.iin}</Info>
              <Info label="Телефон">{phone(d.phone)}</Info>
              <Info label="Email">{d.email}</Info>
              <Info label="Дата трудоустройства">{dateLong(d.hiredAt)}</Info>
            </dl>
          </div>
        </div>
      </Card>
      {narrow && tabs}
      {tab === "schedule" && <Schedule d={d} today={today} />}
      {tab === "services" && <Services d={d} />}
      {tab === "patients" && <Patients d={d} />}
      {tab === "analytics" && <Analytics d={d} today={today} />}
      {editing && <DoctorForm doctor={d} onClose={() => edit(false)} />}
    </>
  );
}

/* ---------- Расписание ---------- */

/** Записи, которые окажутся вне графика. Единственное место, где сохранение графика переспрашивает. */
const Conflicts = ({ back = "Вернуться", ...p }: { list: Booking[]; busy?: boolean; back?: string; onConfirm: () => void; onClose: () => void }) => (
  <BookingsDialog
    title="Есть записи вне графика"
    text="На это время уже записаны пациенты. Записи останутся в календаре, их нужно будет перенести или отменить вручную."
    back={back}
    confirm="Всё равно сохранить"
    {...p}
  />
);

function Schedule({ d, today }: { d: D; today: string }) {
  const [form, setForm] = useState<"week" | "exception" | null>(null);
  const remove = useMutation(api.doctors.removeException);
  const { busy, run } = useAction();
  return (
    <>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Рабочий график" action={<Btn sm variant="soft" icon={Pencil} onClick={() => setForm("week")}>Изменить</Btn>}>
          <ul className="num grid gap-1.5">
            {DAYS.map((name, i) => {
              const w = d.week.find((x) => x.day === i + 1);
              return (
                <li key={name} className="flex flex-wrap gap-x-3">
                  <span className="w-28 text-mut">{name}</span>
                  {w ? (
                    <>
                      <span>
                        {time(w.start)}–{time(w.end)}
                      </span>
                      {w.breaks.length > 0 && (
                        <span className="text-mut">перерыв {w.breaks.map((b) => `${time(b.start)}–${time(b.end)}`).join(", ")}</span>
                      )}
                    </>
                  ) : (
                    <span className="text-mut">Выходной</span>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
        <Card title="Исключения" action={<Btn sm variant="soft" icon={Plus} onClick={() => setForm("exception")}>Добавить</Btn>}>
          {d.exceptions.length ? (
            <ul className="grid gap-2">
              {d.exceptions.map((e) => (
                <li key={e._id} className="flex items-center gap-3 rounded-in bg-soft py-1.5 pr-2 pl-4">
                  <span className="min-w-0 flex-1">
                    <b className="font-medium">{EXCEPTION[e.kind]}</b>
                    {e.kind === "custom" && ` ${time(e.start!)}–${time(e.end!)}`}
                    <span className="block text-[12.5px] text-mut">
                      {dateShort(e.dateFrom)}
                      {e.dateTo !== e.dateFrom && ` – ${dateShort(e.dateTo)}`}
                      {e.note && ` · ${e.note}`}
                    </span>
                  </span>
                  <IconBtn icon={Trash2} className="" label="Удалить исключение" disabled={busy} onClick={() => run(() => remove({ id: e._id }), "Исключение удалено")} />
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="Исключений нет" text="Отпуск, больничный, выходной или другие часы работы." />
          )}
        </Card>
      </div>
      <WeekCalendar d={d} today={today} />
      {form === "week" && <WeekForm d={d} onClose={() => setForm(null)} />}
      {form === "exception" && <ExceptionForm d={d} today={today} onClose={() => setForm(null)} />}
    </>
  );
}

function WeekCalendar({ d, today }: { d: D; today: string }) {
  const monday = (x: string) => addDays(x, 1 - weekday(x));
  const [from, setFrom] = useState(monday(today));
  const [target, open] = useState<Target | null>(null);
  const now = useNow();
  const days = useLast(useQuery(api.doctors.week, { id: d._id, from }));
  // Списки для новой записи загружаем заранее, чтобы дровер открывался сразу с формой.
  useQuery(api.appointments.options);
  return (
    <Card className="p-0">
      <div className="flex flex-wrap items-center gap-2 px-5 pt-5">
        <h2 className="mr-auto text-[17px]">
          Календарь записей
          <span className="ml-2 text-[13px] font-normal text-mut">
            {dateShort(from)} – {dateShort(addDays(from, 6))}
          </span>
        </h2>
        <IconBtn icon={ChevronLeft} label="Предыдущая неделя" className="bg-soft" onClick={() => setFrom(addDays(from, -7))} />
        <IconBtn icon={ChevronRight} label="Следующая неделя" className="bg-soft" onClick={() => setFrom(addDays(from, 7))} />
        <Btn sm variant="soft" disabled={from === monday(today)} onClick={() => setFrom(monday(today))}>
          Эта неделя
        </Btn>
      </div>
      {days ? (
        <CalendarGrid
          colMin={116}
          className="[--around:200px] md:[--around:216px]"
          columns={days.map((x) => ({
            key: x.date,
            work: d.active ? x.work : [],
            appointments: x.appointments,
            head: (
              <span className={x.date === today ? "rounded-full bg-sec px-3 py-1 text-white" : "px-1 py-1"}>{dateTiny(x.date)}</span>
            ),
          }))}
          nowMinute={undefined}
          onSlot={(date, start) => open({ date, start, doctorId: d._id })}
          onOpen={(id) => open({ id })}
        />
      ) : (
        <div className="p-5">
          <Loading />
        </div>
      )}
      <span className="sr-only">Сейчас {time(now.minute)}</span>
      {target && <AppointmentDrawer target={target} onClose={() => open(null)} />}
    </Card>
  );
}

function WeekForm({ d, onClose }: { d: D; onClose: () => void }) {
  const [list, setList] = useState<Booking[]>([]);
  const force = useRef(false);
  const save = useMutation(api.doctors.setWeek);
  const auto = useAutosave({ week: d.week }, async ({ week }) => {
    const sure = force.current;
    force.current = false;
    const r = await save({ id: d._id, week, force: sure });
    if (!r.length) return;
    setList(r);
    throw new ConvexError("На это время уже записаны пациенты");
  });
  const { week } = auto.draft;
  const set = (week: WorkDay[], when?: "pause") => auto.set({ week }, when);
  const patch = (day: number, p: Partial<WorkDay>, when?: "pause") => set(week.map((w) => (w.day === day ? { ...w, ...p } : w)), when);
  return (
    <Drawer title="Рабочий график" onClose={onClose} auto={auto}>
      <div className="grid gap-2">
        {DAYS.map((name, i) => {
          const day = i + 1;
          const w = week.find((x) => x.day === day);
          return (
            <div key={name} className="grid gap-2 rounded-in p-3 shadow-[inset_0_0_0_1px_var(--color-line)]">
              <div className="flex min-h-10 flex-wrap items-center gap-2">
                <label className="mr-auto flex items-center gap-3">
                  <input
                    type="checkbox"
                    className="size-[18px] accent-navy"
                    checked={!!w}
                    onChange={(e) =>
                      set(
                        e.target.checked
                          ? [...week, { day, start: 540, end: 1080, breaks: [{ start: 780, end: 840 }] }].sort((a, b) => a.day - b.day)
                          : week.filter((x) => x.day !== day),
                      )
                    }
                  />
                  {name}
                </label>
                {w && (
                  <>
                    <TimeInput className="w-[104px] flex-none" inputClassName="h-10 pl-3" aria-label={`${name}: начало`} value={w.start} onChange={(start) => patch(day, { start }, "pause")} />
                    –
                    <TimeInput className="w-[104px] flex-none" inputClassName="h-10 pl-3" aria-label={`${name}: конец`} value={w.end} onChange={(end) => patch(day, { end }, "pause")} />
                  </>
                )}
              </div>
              {w?.breaks.map((b, n) => {
                const change = (p: Partial<typeof b>) => patch(day, { breaks: w.breaks.map((x, k) => (k === n ? { ...x, ...p } : x)) }, "pause");
                return (
                  <div key={n} className="flex items-center justify-end gap-2">
                    <span className="text-[13px] text-mut">Перерыв</span>
                    <TimeInput className="w-[104px] flex-none" inputClassName="h-10 pl-3" aria-label={`${name}: начало перерыва`} value={b.start} onChange={(start) => change({ start })} />
                    –
                    <TimeInput className="w-[104px] flex-none" inputClassName="h-10 pl-3" aria-label={`${name}: конец перерыва`} value={b.end} onChange={(end) => change({ end })} />
                    <IconBtn icon={Trash2} className="" label="Убрать перерыв" onClick={() => patch(day, { breaks: w.breaks.filter((_, k) => k !== n) })} />
                  </div>
                );
              })}
              {w && (
                <Btn sm variant="ghost" icon={Plus} className="justify-self-end" onClick={() => patch(day, { breaks: [...w.breaks, { start: 780, end: 840 }] })}>
                  Перерыв
                </Btn>
              )}
            </div>
          );
        })}
      </div>
      {list.length > 0 && (
        <Conflicts
          list={list}
          back="Вернуть как было"
          onClose={() => {
            setList([]);
            auto.reset();
          }}
          onConfirm={() => {
            setList([]);
            force.current = true;
            set([...week]);
          }}
        />
      )}
    </Drawer>
  );
}

function ExceptionForm({ d, today, onClose }: { d: D; today: string; onClose: () => void }) {
  const [initial] = useState({ kind: "vacation" as keyof typeof EXCEPTION, dateFrom: today, dateTo: today, start: 540, end: 1080, note: "" });
  const [f, setF] = useState(initial);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const [list, setList] = useState<Booking[]>([]);
  const add = useMutation(api.doctors.addException);
  const { busy, run } = useAction();
  const submit = async (force: boolean) => {
    const r = await run(() => add({ doctorId: d._id, ...f, force }));
    if (!r) return;
    if (r.length) setList(r);
    else onClose();
  };
  return (
    <Drawer
      title="Исключение из графика"
      onClose={onClose}
      footer={
        <Btn type="submit" form="exception" disabled={busy}>
          Добавить
        </Btn>
      }
    >
      <form
        id="exception"
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit(false);
        }}
      >
        <Field label="Причина">
          <Select value={f.kind} onChange={(e) => set({ kind: e.target.value as typeof f.kind })}>
            <Options of={EXCEPTION} />
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="С">
            <DateInput required value={f.dateFrom} onChange={(dateFrom) => set({ dateFrom, dateTo: dateFrom > f.dateTo ? dateFrom : f.dateTo })} />
          </Field>
          <Field label="По">
            <DateInput required min={f.dateFrom} value={f.dateTo} onChange={(dateTo) => set({ dateTo })} />
          </Field>
        </div>
        {f.kind === "custom" && (
          <div className="flex items-center gap-2">
            <span className="mr-auto">Часы работы</span>
            <TimeInput className="w-[104px] flex-none" inputClassName="h-10 pl-3" aria-label="Начало" value={f.start} onChange={(start) => set({ start })} />
            –
            <TimeInput className="w-[104px] flex-none" inputClassName="h-10 pl-3" aria-label="Конец" value={f.end} onChange={(end) => set({ end })} />
          </div>
        )}
        <Field label="Комментарий">
          <Input placeholder="Например, конференция или обучение" value={f.note} onChange={(e) => set({ note: e.target.value })} />
        </Field>
      </form>
      {list.length > 0 && <Conflicts list={list} busy={busy} onClose={() => setList([])} onConfirm={() => submit(true)} />}
    </Drawer>
  );
}

/* ---------- Услуги ---------- */

function Services({ d }: { d: D }) {
  const all = useQuery(api.services.list);
  const setLink = useMutation(api.services.setLink);
  const [managing, manage] = useState(false);
  const { run } = useAction();
  if (!all) return <Loading />;
  const own = all.filter((s) => d.serviceIds.includes(s._id)).sort((a, b) => a.name.localeCompare(b.name, "ru"));
  return (
    <Card title="Оказываемые услуги" action={<Btn sm variant="soft" icon={Pencil} onClick={() => manage(true)}>Управление услугами</Btn>}>
      {own.length ? (
        <Table head={["Наименование", ["Стоимость", "right"], "Продолжительность"]} min={480}>
          {own.map((s) => (
            <Row key={s._id}>
              <Cell>
                {s.name} {!s.active && <Tag>Неактивна</Tag>}
              </Cell>
              <Cell right>{money(s.price)}</Cell>
              <Cell>{duration(s.duration)}</Cell>
            </Row>
          ))}
        </Table>
      ) : (
        <Empty title="Услуги не назначены" text="Без услуг к врачу нельзя записаться. Выберите их из каталога клиники." />
      )}
      {managing && (
        <Drawer title="Услуги врача" onClose={() => manage(false)}>
          <div className="[&_.max-h-56]:max-h-none">
            <Picker
              placeholder="Начните вводить название"
              items={all.map((s) => ({ id: s._id, label: s.name, note: s.active ? money(s.price) : "Неактивна" }))}
              selected={d.serviceIds}
              onToggle={(serviceId, on) => run(() => setLink({ doctorId: d._id, serviceId, on }))}
            />
          </div>
        </Drawer>
      )}
    </Card>
  );
}

/* ---------- Пациенты ---------- */

function Patients({ d }: { d: D }) {
  const data = useQuery(api.doctors.patients, { id: d._id });
  const navigate = useNavigate();
  if (!data) return <Loading />;
  const open = (id: Id<"patients">) => () => navigate(`/patients/${id}`);
  return (
    <div className="grid gap-4 2xl:grid-cols-2">
      <Card title={`Список пациентов · ${data.patients.length}`}>
        {data.patients.length ? (
          <Table head={["ФИО", "Телефон", ["Визиты", "right"], "Последний"]} min={560}>
            {data.patients.map((p) => (
              <Row key={p._id} onClick={open(p._id)}>
                <Cell>
                  <Link to={`/patients/${p._id}`} className="font-medium" onClick={(e) => e.stopPropagation()}>
                    {p.name}
                  </Link>
                </Cell>
                <Cell className="num whitespace-nowrap">{phone(p.phone)}</Cell>
                <Cell right>{p.visits}</Cell>
                <Cell className="whitespace-nowrap">{dateShort(p.last)}</Cell>
              </Row>
            ))}
          </Table>
        ) : (
          <Empty title="Пациентов пока нет" />
        )}
      </Card>
      <Card title="История визитов">
        {data.visits.length ? (
          <Table head={["Дата", "Пациент", "Услуга", "Тип визита"]} min={620}>
            {data.visits.map((v) => (
              <Row key={v._id} onClick={open(v.patientId)}>
                <Cell className="num whitespace-nowrap">
                  {dateShort(v.date)}, {time(v.start)}
                </Cell>
                <Cell>
                  <Link to={`/patients/${v.patientId}`} className="font-medium" onClick={(e) => e.stopPropagation()}>
                    {v.patient}
                  </Link>
                </Cell>
                <Cell>{v.service}</Cell>
                <Cell>{VISIT_TYPE[v.visitType]}</Cell>
              </Row>
            ))}
          </Table>
        ) : (
          <Empty title="Визитов пока нет" />
        )}
      </Card>
    </div>
  );
}

/* ---------- Аналитика ---------- */

function Analytics({ d, today }: { d: D; today: string }) {
  const [months, setMonths] = useState<"3" | "6" | "12">("6");
  const data = useLast(useQuery(api.doctors.analytics, { id: d._id, today, months: Number(months) }));
  if (!data) return <Loading />;
  const label = (m: string) => month(m);
  return (
    <>
      <div className="self-start justify-self-start rounded-full bg-white">
        <Segmented label="Период" options={{ "3": "3 месяца", "6": "6 месяцев", "12": "Год" }} value={months} onChange={setMonths} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Пациенты">{data.patients}</Kpi>
        <Kpi label="Приёмы">{data.visits}</Kpi>
        <Kpi label="Выручка">{money(data.revenue)}</Kpi>
        <Kpi label="Средний чек">{money(data.averageCheck)}</Kpi>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Посещения">
          <Columns format={(n) => plural(n, "визит", "визита", "визитов")} data={data.byMonth.map((m) => ({ label: label(m.month), value: m.visits }))} />
        </Card>
        <Card title="Выручка">
          <Columns format={money} data={data.byMonth.map((m) => ({ label: label(m.month), value: m.revenue }))} />
        </Card>
        <Card title={`Загруженность · ${data.load}% за период`}>
          <Columns max={100} format={(n) => `${n}%`} data={data.byMonth.map((m) => ({ label: label(m.month), value: m.load }))} />
        </Card>
        <Card title="Структура услуг">
          <Ranks
            data={data.services.map((s) => ({
              label: s.name,
              value: s.visits,
              note: `${plural(s.visits, "визит", "визита", "визитов")} · ${money(s.revenue)}`,
            }))}
          />
        </Card>
      </div>
    </>
  );
}
