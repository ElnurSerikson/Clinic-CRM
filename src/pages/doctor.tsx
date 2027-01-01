import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { BriefcaseMedical, ChartColumn, Plus, Tags, Trash2, UsersRound } from "lucide-react";
import { useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { WorkDay } from "../../convex/lib/schedule";
import { dateShort, duration, EXCEPTION, money, month, monthYear, phone, plural, time, VISIT_TYPE } from "../lib/format";
import { useAutosave, type Autosave } from "../lib/autosave";
import { ROWS, useAction, useLast, useMedia, useNow } from "../lib/hooks";
import { Columns, Ranks } from "../ui/chart";
import { DateInput } from "../ui/date-picker";
import { ExportBtn, stamp } from "../ui/export-btn";
import { Drawer } from "../ui/overlay";
import { Picker } from "../ui/picker";
import { SaveError, SaveStatus } from "../ui/save-status";
import { PageHead } from "../ui/toolbar";
import { Options, Select } from "../ui/select";
import { TimeInput } from "../ui/time-picker";
import { Btn, Card, Cell, Empty, Field, IconBtn, Input, Kpi, Line, Loading, Note, Row, Segmented, Table, Tabs, cx } from "../ui/ui";
import { BookingsDialog, type Booking } from "./bookings-dialog";
import { checkDoctor, DoctorFields, fromDoctor, toDoctor, type DoctorDraft } from "./doctor-fields";
import { fullName } from "../../convex/lib/model";
import { DetailLayout } from "./detail-layout";
import { PersonCard } from "./person-card";
import { PersonPhoto } from "./person-photo";
import { BirthField, ContactFields, IinField, NameFields, SexField, type PersonForm } from "./person-fields";

type D = NonNullable<FunctionReturnType<typeof api.doctors.get>>;
const TABS = {
  work: { label: "Специальность", icon: BriefcaseMedical },
  services: { label: "Услуги", icon: Tags },
  patients: { label: "Пациенты", icon: UsersRound },
  analytics: { label: "Аналитика", icon: ChartColumn },
};
type Tab = keyof typeof TABS;
const DAYS = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"];

const HEAD = { title: "Врачи", back: "/doctors" };

export function DoctorPage() {
  const { id = "" } = useParams();
  const d = useQuery(api.doctors.get, { id });
  if (!d)
    return (
      <>
        <PageHead {...HEAD} />
        {d === undefined ? (
          <Loading />
        ) : (
          <Card>
            <Empty title="Врач не найден" />
          </Card>
        )}
      </>
    );
  return (
    <>
      <PageHead {...HEAD} />
      <Doctor key={d._id} d={d} />
    </>
  );
}

function Doctor({ d }: { d: D }) {
  const { date: today } = useNow();
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab") ?? "";
  const tab: Tab = raw in TABS ? (raw as Tab) : "work";
  const save = useMutation(api.doctors.save);
  // Карточка слева и рабочие поля в табе — одна форма с общим сохранением: иначе одно затирало бы другое.
  const auto = useAutosave(toDoctor(d), (f) => save({ id: d._id, ...fromDoctor(f) }), checkDoctor);
  // Статус и ошибку показываем там, где правили последним; если этот таб закрыт — в карточке.
  const [inWork, setInWork] = useState(false);
  const form = (work: boolean): Form => ({
    ...auto,
    status: work === (inWork && tab === "work") ? auto.status : "idle",
    set: (p, when) => {
      setInWork(work);
      auto.set(p, when);
    },
  });
  return (
    <DetailLayout
      tab={tab}
      card={<Person d={d} form={form(false)} />}
      tabs={<Tabs tabs={TABS} value={tab} onChange={(t) => setParams(t === "work" ? {} : { tab: t }, { replace: true })} />}
    >
      {tab === "work" && (
        <>
          <Work d={d} form={form(true)} />
          <WorkHours d={d} today={today} />
        </>
      )}
      {tab === "services" && <Services d={d} />}
      {tab === "patients" && <Patients d={d} />}
      {tab === "analytics" && <Analytics d={d} today={today} />}
    </DetailLayout>
  );
}

type Form = Autosave & { draft: DoctorDraft; set: (p: Partial<DoctorDraft>, when?: "pause") => void };

function Person({ d, form }: { d: D; form: Form }) {
  const setPhoto = useMutation(api.doctors.setPhoto);
  const removePhoto = useMutation(api.doctors.removePhoto);
  const person = { value: form.draft.person, onChange: (x: PersonForm) => form.set({ person: x }, "pause") };
  return (
    <PersonCard
      name={fullName(d)}
      photo={
        <PersonPhoto
          name={fullName(d)}
          src={d.photo}
          source={d.photoSource}
          crop={d.photoCrop}
          onSave={(x) => setPhoto({ id: d._id, ...x })}
          onRemove={() => removePhoto({ id: d._id })}
        />
      }
      auto={form}
      sections={[
        {
          label: "Врач",
          fields: (
            <>
              <NameFields {...person} />
              <SexField {...person} />
            </>
          ),
        },
        {
          label: "Личные данные",
          fields: (
            <>
              <BirthField {...person} />
              <IinField {...person} />
              <ContactFields {...person} />
            </>
          ),
        },
      ]}
    />
  );
}

/* ---------- Специальность ---------- */

const ACTIVE = { on: "Активен", off: "Неактивен" };

function Work({ d, form }: { d: D; form: Form }) {
  const booked = useQuery(api.doctors.upcoming, { id: d._id });
  const [asking, ask] = useState(false);
  const { draft: f, set } = form;
  return (
    <Card>
      <div role="group" aria-label="Специальность" className="relative grid gap-3 @min-[480px]:grid-cols-2 @min-[760px]:grid-cols-4" onBlur={form.flush}>
        <SaveStatus auto={form} className="absolute -top-[18px] right-0 text-xs" />
        <DoctorFields value={f} set={set}>
          <Field label="Статус">
            <Select
              disabled={!booked}
              value={f.active ? "on" : "off"}
              onChange={(e) => {
                const active = e.target.value === "on";
                if (!active && booked?.length) ask(true);
                else set({ active });
              }}
            >
              <Options of={ACTIVE} />
            </Select>
          </Field>
        </DoctorFields>
      </div>
      <SaveError auto={form} className="mt-4" />
      {asking && !!booked?.length && (
        <BookingsDialog
          title="К врачу записаны пациенты"
          text={`${plural(booked.length, "ожидаемая запись", "ожидаемые записи", "ожидаемых записей")}. Если выключить врача, они пропадут из общего расписания, но не отменятся. Перенести или отменить их можно на странице пациента, в «Посещениях».`}
          list={booked}
          back="Отмена"
          confirm="Выключить врача"
          onConfirm={() => {
            ask(false);
            set({ active: false });
          }}
          onClose={() => ask(false)}
        />
      )}
    </Card>
  );
}

/** Записи, которые окажутся вне графика. Единственное место, где сохранение графика переспрашивает. */
const Conflicts = ({ back = "Вернуться", ...p }: { list: Booking[]; busy?: boolean; back?: string; onConfirm: () => void; onClose: () => void }) => (
  <BookingsDialog
    title="Есть записи вне графика"
    text="На это время уже записаны пациенты. Записи останутся в расписании, их нужно будет перенести или отменить вручную."
    back={back}
    confirm="Всё равно сохранить"
    {...p}
  />
);

function WorkHours({ d, today }: { d: D; today: string }) {
  const [adding, setAdding] = useState(false);
  const remove = useMutation(api.doctors.removeException);
  const { busy, run } = useAction();
  return (
    <>
      <div className="grid items-start gap-4 @min-[980px]:grid-cols-[minmax(0,1fr)_300px]">
        <WeekCard d={d} />
        <Card title="Исключения" action={<Btn sm icon={Plus} onClick={() => setAdding(true)}>Добавить</Btn>}>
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
            <Empty title="Исключений нет" />
          )}
        </Card>
      </div>
      {adding && <ExceptionForm d={d} today={today} onClose={() => setAdding(false)} />}
    </>
  );
}

/** Почему график нельзя сохранить. Правила те же, что на сервере. */
const checkWeek = (week: WorkDay[]) =>
  week.some((w) => w.start >= w.end)
    ? "Проверьте часы работы"
    : week.some((w) => w.breaks.some((b) => b.start >= b.end || b.start < w.start || b.end > w.end))
      ? "Перерыв должен быть внутри рабочего дня"
      : "";

const LUNCH = { start: 780, end: 840 };

/** Два времени через тире. Иконки часов скрыты: список открывается нажатием на само поле. */
function Hours({ label, start, end, onChange }: { label: string; start: number; end: number; onChange: (p: { start?: number; end?: number }) => void }) {
  const field = { className: "w-[68px] flex-none", inputClassName: "h-9 px-0 text-center" };
  return (
    <span className="flex items-center gap-1.5 [&_button]:hidden">
      <TimeInput {...field} aria-label={`${label}: начало`} value={start} onChange={(x) => onChange({ start: x })} />
      –
      <TimeInput {...field} aria-label={`${label}: конец`} value={end} onChange={(x) => onChange({ end: x })} />
    </span>
  );
}

/** Перерыв ушёл на вторую строку: его часы стоят ровно под рабочими. На телефоне для этого нет места. */
const UNDER = "@min-[540px]:@max-[680px]:mr-0 @min-[540px]:@max-[680px]:w-[140px]";

function WeekCard({ d }: { d: D }) {
  const [list, setList] = useState<Booking[]>([]);
  const force = useRef(false);
  const save = useMutation(api.doctors.setWeek);
  const auto = useAutosave(
    { week: d.week },
    async ({ week }) => {
      const sure = force.current;
      force.current = false;
      const r = await save({ id: d._id, week, force: sure });
      if (!r.length) return;
      setList(r);
      throw new ConvexError("На это время уже записаны пациенты");
    },
    (f) => checkWeek(f.week),
  );
  const { week } = auto.draft;
  const set = (next: WorkDay[], when?: "pause") => auto.set({ week: next }, when);
  const patch = (day: number, p: Partial<WorkDay>, when?: "pause") => set(week.map((w) => (w.day === day ? { ...w, ...p } : w)), when);
  return (
    <Card title="Рабочий график" action={<SaveStatus auto={auto} />}>
      <SaveError auto={auto} className="mb-3" />
      <ul className="grid divide-y divide-line" onBlur={auto.flush}>
        {DAYS.map((name, i) => {
          const day = i + 1;
          const w = week.find((x) => x.day === day);
          const addBreak = w && (
            <IconBtn icon={Plus} className="size-9" label={`${name}: добавить перерыв`} onClick={() => patch(day, { breaks: [...w.breaks, LUNCH] })} />
          );
          return (
            <li key={name} className="flex flex-wrap items-start gap-x-6 gap-y-1.5 py-1.5 first:pt-0 last:pb-0">
              <label className="flex h-9 w-[122px] flex-none items-center gap-2.5">
                <input
                  type="checkbox"
                  className="size-[18px] accent-navy"
                  checked={!!w}
                  onChange={(e) =>
                    set(
                      e.target.checked
                        ? [...week, { day, start: 540, end: 1080, breaks: [LUNCH] }].sort((a, b) => a.day - b.day)
                        : week.filter((x) => x.day !== day),
                    )
                  }
                />
                {name}
              </label>
              {w ? (
                <>
                  <Hours label={name} start={w.start} end={w.end} onChange={(p) => patch(day, p, "pause")} />
                  <div className="grid gap-1.5 @max-[680px]:w-full">
                    {w.breaks.map((b, n) => (
                      <div key={n} className="flex items-center gap-1.5">
                        <span className={cx("mr-auto pr-1 text-[13px] text-mut", UNDER)}>Перерыв</span>
                        <Hours
                          label={`${name}, перерыв`}
                          start={b.start}
                          end={b.end}
                          onChange={(p) => patch(day, { breaks: w.breaks.map((x, k) => (k === n ? { ...x, ...p } : x)) }, "pause")}
                        />
                        <IconBtn icon={Trash2} className="size-9" label={`${name}: убрать перерыв`} onClick={() => patch(day, { breaks: w.breaks.filter((_, k) => k !== n) })} />
                        {n === w.breaks.length - 1 ? addBreak : <span className="w-9" />}
                      </div>
                    ))}
                    {!w.breaks.length && (
                      <div className="flex items-center gap-1.5">
                        <span className={cx("text-[13px] text-mut @max-[680px]:mr-auto", UNDER)}>Без перерыва</span>
                        {addBreak}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <span className="flex h-9 items-center text-mut">Выходной</span>
              )}
            </li>
          );
        })}
      </ul>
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
    </Card>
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
  const { run } = useAction();
  // Назначенные врачу услуги сверху. Порядок запоминаем при открытии, чтобы строки не прыгали под рукой.
  const [first] = useState(d.serviceIds);
  if (!all) return <Loading />;
  const mine = (s: { _id: Id<"services"> }) => (first.includes(s._id) ? 0 : 1);
  const items = [...all].sort((a, b) => mine(a) - mine(b) || a.name.localeCompare(b.name, "ru"));
  return (
    <Card title={`Оказываемые услуги · ${d.serviceIds.length}`}>
      {!d.serviceIds.length && (
        <div className="mb-3">
          <Note>Без услуг к врачу нельзя записаться. Отметьте, что он делает.</Note>
        </div>
      )}
      <div className="[&_.max-h-56]:max-h-none">
        <Picker
          placeholder="Начните вводить название"
          items={items.map((s) => ({ id: s._id, label: s.name, note: s.active ? `${money(s.price)} · ${duration(s.duration)}` : "Неактивна" }))}
          selected={d.serviceIds}
          onToggle={(serviceId, on) => run(() => setLink({ doctorId: d._id, serviceId, on }))}
        />
      </div>
    </Card>
  );
}

/* ---------- Пациенты ---------- */

function Patients({ d }: { d: D }) {
  const data = useQuery(api.doctors.patients, { id: d._id });
  const navigate = useNavigate();
  const cards = !useMedia(ROWS);
  if (!data) return <Loading />;
  const open = (id: Id<"patients">) => () => navigate(`/patients/${id}`);
  return (
    <div className="grid gap-4 @min-[1200px]:grid-cols-2">
      <Card
        title={`Список пациентов · ${data.patients.length}`}
        action={
          <ExportBtn
            name={`${fullName(d)}, список пациентов`}
            head={["ФИО", "Телефон", "Визиты", "Последний визит"]}
            rows={data.patients.map((p) => [p.name, phone(p.phone), p.visits, dateShort(p.last)])}
          />
        }
      >
        {!data.patients.length ? (
          <Empty title="Пациентов нет" />
        ) : cards ? (
          <ul className="grid grid-cols-1 gap-2">
            {data.patients.map((p) => (
              <Line key={p._id} title={p.name} note={phone(p.phone)} right={plural(p.visits, "визит", "визита", "визитов")} onClick={open(p._id)} />
            ))}
          </ul>
        ) : (
          <Table head={["ФИО", "Телефон", ["Визиты", "right"], "Последний"]} min={0} tight>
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
        )}
      </Card>
      <Card
        title="История визитов"
        action={
          <ExportBtn
            name={`${fullName(d)}, история визитов`}
            head={["Дата", "Пациент", "Услуга", "Тип визита"]}
            rows={data.visits.map((v) => [stamp(v.date, v.start), v.patient, v.service, VISIT_TYPE[v.visitType]])}
          />
        }
      >
        {!data.visits.length ? (
          <Empty title="Визитов нет" />
        ) : cards ? (
          <ul className="grid grid-cols-1 gap-2">
            {data.visits.map((v) => (
              <Line key={v._id} title={v.patient} note={v.service} right={dateShort(v.date)} onClick={open(v.patientId)} />
            ))}
          </ul>
        ) : (
          <Table head={["Дата", "Пациент", "Услуга", "Тип визита"]} min={0} tight>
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
  const byMonth = (title: string, unit: string, key: "visits" | "revenue" | "load") => (
    <ExportBtn
      name={`${fullName(d)}, ${title}`}
      head={["Месяц", unit]}
      rows={data.byMonth.some((m) => m[key]) ? data.byMonth.map((m) => [monthYear(m.month), m[key]]) : []}
    />
  );
  return (
    <>
      <div className="self-start justify-self-start rounded-full bg-white">
        <Segmented label="Период" options={{ "3": "3 месяца", "6": "6 месяцев", "12": "Год" }} value={months} onChange={setMonths} />
      </div>
      <div className="grid gap-4 @min-[360px]:grid-cols-2 @min-[760px]:grid-cols-4">
        <Kpi label="Пациенты">{data.patients}</Kpi>
        <Kpi label="Приёмы">{data.visits}</Kpi>
        <Kpi label="Выручка">{money(data.revenue)}</Kpi>
        <Kpi label="Средний чек">{money(data.averageCheck)}</Kpi>
      </div>
      <div className="grid gap-4 @min-[700px]:grid-cols-2">
        <Card title="Посещения" action={byMonth("посещения по месяцам", "Визиты", "visits")}>
          <Columns format={(n) => plural(n, "визит", "визита", "визитов")} data={data.byMonth.map((m) => ({ label: label(m.month), value: m.visits }))} />
        </Card>
        <Card title="Выручка" action={byMonth("выручка по месяцам", "Выручка, ₸", "revenue")}>
          <Columns format={money} data={data.byMonth.map((m) => ({ label: label(m.month), value: m.revenue }))} />
        </Card>
        <Card title={`Загруженность · ${data.load}%`} action={byMonth("загруженность по месяцам", "Загруженность, %", "load")}>
          <Columns max={100} format={(n) => `${n}%`} data={data.byMonth.map((m) => ({ label: label(m.month), value: m.load }))} />
        </Card>
        <Card
          title="Структура услуг"
          action={
            <ExportBtn
              name={`${fullName(d)}, структура услуг`}
              head={["Услуга", "Визиты", "Выручка, ₸"]}
              rows={data.services.map((s) => [s.name, s.visits, s.revenue])}
            />
          }
        >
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
