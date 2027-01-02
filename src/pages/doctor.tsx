import { useConvex, useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { BriefcaseMedical, CalendarPlus, ChartColumn, Plus, Tags, Trash2, UsersRound } from "lucide-react";
import { useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { WorkDay } from "../../convex/lib/schedule";
import { dateShort, duration, EXCEPTION, money, month, monthYear, phone, plural, soonest, time, VISIT_TYPE } from "../lib/format";
import { useAutosave, type Autosave } from "../lib/autosave";
import { ROWS, useAction, useLast, useMedia, useNow, useQuery } from "../lib/hooks";
import { Columns } from "../ui/chart";
import { DateInput } from "../ui/date-picker";
import { ExportBtn, stamp } from "../ui/export-btn";
import { Pagination, usePageSize } from "../ui/list-tools";
import { Drawer } from "../ui/overlay";
import { Picker } from "../ui/picker";
import { SaveError, SaveStatus } from "../ui/save-status";
import { PageHead } from "../ui/toolbar";
import { Options, Select } from "../ui/select";
import { toast } from "../ui/toast";
import { TimeInput } from "../ui/time-picker";
import { Avatar, Btn, Card, Cell, Empty, Fact, Field, IconBtn, Input, Kpi, Line, Loading, NoteRow, Row, Table, Tabs, Tag, cx } from "../ui/ui";
import { AppointmentDrawer, type Target } from "./appointment-drawer";
import { BookingsDialog, leavingText, type Booking } from "./bookings-dialog";
import { checkDoctor, DoctorFields, fromDoctor, toDoctor, type DoctorDraft } from "./doctor-fields";
import { fullName } from "../../convex/lib/model";
import { DetailLayout } from "./detail-layout";
import { DoctorDocuments } from "./documents";
import { PersonCard } from "./person-card";
import { PersonPhoto } from "./person-photo";
import { BirthField, ContactFields, IinField, NameFields, SexField, type PersonForm } from "./person-fields";
import { FILL, LINE, ServiceDrawer, ServiceSums, splitVisits, statusText, VisitTable } from "./visit-rows";

type D = NonNullable<FunctionReturnType<typeof api.doctors.get>>;
const TABS = {
  work: { label: "Специальность", icon: BriefcaseMedical },
  services: { label: "Услуги", icon: Tags },
  patients: { label: "Пациенты", icon: UsersRound },
  analytics: { label: "Аналитика", icon: ChartColumn },
};
type Tab = keyof typeof TABS;
const DAYS = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"];
/** На самых узких телефонах полное название дня не помещается рядом с часами. */
const SHORT = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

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
        // Две равные половины, каждая своей высоты: списки снизу растут и не тянут за собой соседей. В тесноте — друг под другом.
        <div className="grid grid-cols-1 items-start gap-4 @min-[760px]:grid-cols-2 *:@container *:grid *:min-w-0 *:gap-4">
          <div>
            <Work d={d} form={form(true)} />
            <DoctorDocuments id={d._id} />
          </div>
          <div>
            <WeekCard d={d} />
            <Exceptions d={d} today={today} />
          </div>
        </div>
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
  const convex = useConvex();
  const { busy, run } = useAction();
  /** Кто записан к врачу, которого выключают. Спрашиваем сервер в этот момент, а не держим подписку. */
  const [booked, ask] = useState<Booking[] | null>(null);
  const { draft: f, set } = form;
  return (
    <Card title="Профессиональные данные" action={<SaveStatus auto={form} />}>
      <div className="grid gap-3 @min-[380px]:grid-cols-2" onBlur={form.flush}>
        <DoctorFields value={f} set={set}>
          <Field label="Статус">
            <Select
              disabled={busy}
              value={f.active ? "on" : "off"}
              onChange={async (e) => {
                if (e.target.value === "on") return set({ active: true });
                const list = await run(() => convex.query(api.doctors.upcoming, { id: d._id }));
                if (list?.length) ask(list);
                else if (list) set({ active: false });
              }}
            >
              <Options of={ACTIVE} />
            </Select>
          </Field>
        </DoctorFields>
      </div>
      <SaveError auto={form} className="mt-4" />
      {booked && (
        <BookingsDialog
          title="К врачу записаны пациенты"
          text={leavingText(booked.length)}
          list={booked}
          back="Отмена"
          confirm="Выключить врача"
          onConfirm={() => {
            ask(null);
            set({ active: false });
          }}
          onClose={() => ask(null)}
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

function Exceptions({ d, today }: { d: D; today: string }) {
  const [adding, setAdding] = useState(false);
  const remove = useMutation(api.doctors.removeException);
  const add = useMutation(api.doctors.addException);
  const { busy, run } = useAction();
  /** Вопроса нет: ошибку отменяют кнопкой в сообщении, как у документов и услуг. */
  const drop = ({ _id, _creationTime, ...e }: D["exceptions"][number]) =>
    run(async () => {
      await remove({ id: _id });
      toast("Исключение удалено", "ok", { label: "Отменить", onClick: () => void run(() => add({ ...e, force: true })) });
    });
  return (
    <>
      <Card title="Исключения" action={<Btn sm icon={Plus} className="max-sm:px-3" onClick={() => setAdding(true)}>Добавить</Btn>}>
        {d.exceptions.length ? (
          <ul className="grid gap-2">
            {d.exceptions.map((e) => (
              <NoteRow
                key={e._id}
                title={
                  <>
                    <b className="font-medium">{EXCEPTION[e.kind]}</b>
                    {e.kind === "custom" && ` ${time(e.start!)}–${time(e.end!)}`}
                  </>
                }
                removeLabel="Удалить исключение"
                disabled={busy}
                onRemove={() => drop(e)}
              >
                {dateShort(e.dateFrom)}
                {e.dateTo !== e.dateFrom && ` – ${dateShort(e.dateTo)}`}
                {e.note && ` · ${e.note}`}
              </NoteRow>
            ))}
          </ul>
        ) : (
          <Empty title="Исключений нет" />
        )}
      </Card>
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
/** Новый перерыв — обед, а если он занят или день короче, первый свободный час внутри рабочего дня. */
const newBreak = (w: WorkDay) => {
  const starts = [LUNCH.start, ...Array.from({ length: 24 }, (_, i) => w.start + (i + 1) * 60)];
  const start = starts.find((x) => x > w.start && x + 60 < w.end && !w.breaks.some((b) => x < b.end && b.start < x + 60));
  return start === undefined ? LUNCH : { start, end: start + 60 };
};

/** Два времени через тире. Иконки часов скрыты: список открывается нажатием на само поле. */
function Hours({ label, start, end, onChange }: { label: string; start: number; end: number; onChange: (p: { start?: number; end?: number }) => void }) {
  const field = { className: "w-[54px] flex-none @min-[620px]:w-[62px]", inputClassName: "h-9 px-0 text-center" };
  return (
    <span className="flex items-center gap-1 @min-[620px]:gap-1.5 [&_button]:hidden">
      <TimeInput {...field} aria-label={`${label}: начало`} value={start} onChange={(x) => onChange({ start: x })} />
      –
      <TimeInput {...field} aria-label={`${label}: конец`} value={end} onChange={(x) => onChange({ end: x })} />
    </span>
  );
}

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
          const addBreak = (className: string) => (
            <IconBtn
              icon={Plus}
              className={cx("size-9 @min-[620px]:size-8", className)}
              label={`${name}: добавить перерыв`}
              onClick={() => w && patch(day, { breaks: [...w.breaks, newBreak(w)].sort((a, b) => a.start - b.start) })}
            />
          );
          return (
            // В узкой секции три колонки: день, часы, кнопка. Перерыв встаёт ниже по тем же колонкам. В широкой всё в одну строку.
            <li
              key={name}
              className="grid grid-cols-[minmax(0,1fr)_auto_36px] items-center gap-1.5 py-2 first:pt-0 last:pb-0 @min-[620px]:flex @min-[620px]:items-start @min-[620px]:gap-x-3 @min-[620px]:py-1.5"
            >
              <label className="flex h-9 items-center gap-2.5 whitespace-nowrap @min-[620px]:w-[122px] @min-[620px]:flex-none">
                <input
                  type="checkbox"
                  className="size-[18px] flex-none accent-navy"
                  checked={!!w}
                  aria-label={name}
                  onChange={(e) =>
                    set(
                      e.target.checked
                        ? [...week, { day, start: 540, end: 1080, breaks: [LUNCH] }].sort((a, b) => a.day - b.day)
                        : week.filter((x) => x.day !== day),
                    )
                  }
                />
                <span className="@max-[335px]:hidden">{name}</span>
                <span className="@min-[335px]:hidden">{SHORT[i]}</span>
              </label>
              {w ? (
                <>
                  <Hours label={name} start={w.start} end={w.end} onChange={(p) => patch(day, p, "pause")} />
                  {addBreak("@min-[620px]:hidden")}
                  <div className="contents @min-[620px]:grid @min-[620px]:gap-1.5">
                    {w.breaks.map((b, n) => (
                      <div key={n} className="contents @min-[620px]:flex @min-[620px]:items-center @min-[620px]:gap-1.5">
                        {/* Подпись ровно под названием дня. */}
                        <span className="pl-7 text-[13px] text-mut @min-[620px]:pr-1 @min-[620px]:pl-0">Перерыв</span>
                        <Hours
                          label={`${name}, перерыв`}
                          start={b.start}
                          end={b.end}
                          onChange={(p) => patch(day, { breaks: w.breaks.map((x, k) => (k === n ? { ...x, ...p } : x)) }, "pause")}
                        />
                        <IconBtn
                          icon={Trash2}
                          className="size-9 @min-[620px]:-ml-1 @min-[620px]:size-8"
                          label={`${name}: убрать перерыв`}
                          onClick={() => patch(day, { breaks: w.breaks.filter((_, k) => k !== n) })}
                        />
                        {n === w.breaks.length - 1 && addBreak("-ml-1 @max-[620px]:hidden")}
                      </div>
                    ))}
                    {!w.breaks.length && (
                      <div className="flex items-center gap-1.5 @max-[620px]:hidden">
                        <span className="text-[13px] text-mut">Без перерыва</span>
                        {addBreak("")}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <span className="col-span-2 flex h-9 w-[157px] items-center text-mut">Выходной</span>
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
  const { busy, run } = useAction();
  const cards = !useMedia(ROWS);
  const [adding, setAdding] = useState(false);
  if (!all) return <Loading />;
  const byName = all.filter((s) => !s.archived).sort((a, b) => a.name.localeCompare(b.name, "ru"));
  const mine = byName.filter((s) => d.serviceIds.includes(s._id));
  const link = (serviceId: Id<"services">, on: boolean) => run(() => setLink({ doctorId: d._id, serviceId, on }).then(() => true));
  /** Вопроса нет: ошибку отменяют кнопкой в сообщении. */
  const remove = async (s: (typeof all)[number]) => {
    if (await link(s._id, false)) toast(`Услуга убрана: ${s.name}`, "ok", { label: "Отменить", onClick: () => void link(s._id, true) });
  };
  const bin = (s: (typeof all)[number]) => <IconBtn icon={Trash2} className="size-9" label={`Убрать услугу: ${s.name}`} disabled={busy} onClick={() => remove(s)} />;
  const off = (s: (typeof all)[number]) => !s.active && <Tag tone="ok">Неактивна</Tag>;
  return (
    <>
      <Card title="Оказываемые услуги" action={<Btn sm icon={Plus} className="max-sm:px-3" onClick={() => setAdding(true)}>Добавить</Btn>}>
        {!mine.length ? (
          <Empty title="Без услуг к врачу нельзя записаться" />
        ) : cards ? (
          <ul className="grid grid-cols-1 gap-2">
            {mine.map((s) => (
              <Line key={s._id} title={s.name} note={duration(s.duration)} tag={off(s)} right={money(s.price)} side={bin(s)} />
            ))}
          </ul>
        ) : (
          <Table head={["Время", "Стоимость", "Услуга"]} min={0} tail tight>
            {mine.map((s) => (
              <Row key={s._id}>
                <Cell className={cx(LINE, "num")}>{duration(s.duration)}</Cell>
                <Cell className={cx(LINE, "num")}>{money(s.price)}</Cell>
                <Cell className={FILL}>
                  <span className="flex items-center gap-2">
                    <span className="line-clamp-2">{s.name}</span>
                    {off(s)}
                  </span>
                </Cell>
                <Cell className="w-px py-0 pr-2 pl-0">{bin(s)}</Cell>
              </Row>
            ))}
          </Table>
        )}
      </Card>
      {adding && (
        <Drawer title="Услуги врача" onClose={() => setAdding(false)}>
          <Picker
            placeholder="Начните вводить название"
            items={byName.map((s) => ({ id: s._id, label: s.name, note: s.active ? `${money(s.price)} · ${duration(s.duration)}` : "Неактивна" }))}
            selected={d.serviceIds}
            onToggle={link}
          />
        </Drawer>
      )}
    </>
  );
}

/* ---------- Пациенты ---------- */

/** Страница списка внутри секции. Короткому списку переключатель страниц не нужен. */
function usePages<T>(rows: T[], section: string) {
  const [n, setN] = useState(1);
  const [size, setSize] = usePageSize(section);
  const page = Math.min(n, Math.max(1, Math.ceil(rows.length / size)));
  return {
    here: rows.slice((page - 1) * size, page * size),
    pages: rows.length > 10 && <Pagination page={page} size={size} total={rows.length} onPage={setN} onSize={setSize} />,
  };
}

function Patients({ d }: { d: D }) {
  const data = useQuery(api.doctors.patients, { id: d._id });
  return data ? <PatientLists d={d} data={data} /> : <Loading />;
}

function PatientLists({ d, data }: { d: D; data: FunctionReturnType<typeof api.doctors.patients> }) {
  const { date: today, minute } = useNow();
  const navigate = useNavigate();
  const cards = !useMedia(ROWS);
  const [target, setTarget] = useState<Target | null>(null);
  const { next, past } = splitVisits(data.visits, today);
  const people = usePages(data.patients, "doctor.patients");
  const history = usePages(past, "doctor.visits");
  const open = (id: Id<"patients">) => () => navigate(`/patients/${id}`);
  const visits = (rows: typeof past) => <VisitTable rows={rows} head="Пациент" who={(v) => v.patient} onOpen={(id) => setTarget({ id })} />;
  return (
    <>
      <Card
        title="Предстоящие визиты"
        action={
          // К выключенному врачу записать нельзя: его нет в расписании.
          <Btn sm icon={CalendarPlus} className="max-sm:px-3" disabled={!d.active} onClick={() => setTarget({ date: today, start: soonest(minute), doctorId: d._id })}>
            Записать
          </Btn>
        }
      >
        {visits(next)}
      </Card>
      <Card
        title="Список пациентов"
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
            {people.here.map((p) => (
              <Line
                key={p._id}
                lead={<Avatar name={p.name} src={p.photo} size="size-9 text-xs" />}
                title={p.name}
                note={phone(p.phone)}
                right={plural(p.visits, "визит", "визита", "визитов")}
                onClick={open(p._id)}
              />
            ))}
          </ul>
        ) : (
          <Table head={["ФИО", "Телефон", "Визиты", "Последний визит"]} min={0} tight>
            {people.here.map((p) => (
              <Row key={p._id} onClick={open(p._id)}>
                {/* Колонки стоят сразу за именем, свободное место остаётся справа. В тесноте его нет, тогда переносится имя. */}
                <Cell className={cx(FILL, "@min-[700px]:w-auto")}>
                  <span className="flex items-center gap-3">
                    <Avatar name={p.name} src={p.photo} size="size-9 text-xs" />
                    <Link to={`/patients/${p._id}`} className="line-clamp-2 @min-[700px]:whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      {p.name}
                    </Link>
                  </span>
                </Cell>
                <Cell className={cx(LINE, "num")}>{phone(p.phone)}</Cell>
                <Cell className={cx(LINE, "num")}>{p.visits}</Cell>
                <Cell className={cx(LINE, "num @min-[700px]:w-full")}>{dateShort(p.last)}</Cell>
              </Row>
            ))}
          </Table>
        )}
        {people.pages}
      </Card>
      <Card
        title="История визитов"
        action={
          <ExportBtn
            name={`${fullName(d)}, история визитов`}
            head={["Дата", "Статус", "Пациент", "Услуга", "Тип визита"]}
            rows={past.map((v) => [stamp(v.date, v.start), statusText(v), v.patient, v.service, VISIT_TYPE[v.visitType]])}
          />
        }
      >
        {visits(history.here)}
        {history.pages}
      </Card>
      {target && <AppointmentDrawer target={target} onClose={() => setTarget(null)} />}
    </>
  );
}

/* ---------- Аналитика ---------- */

function Analytics({ d, today }: { d: D; today: string }) {
  const [openId, setOpen] = useState<string | null>(null);
  const data = useLast(useQuery(api.doctors.analytics, { id: d._id, today }));
  if (!data) return <Loading />;
  const label = (m: string) => month(m);
  const service = data.services.find((s) => s._id === openId);
  const byMonth = (title: string, unit: string, key: "visits" | "revenue") => (
    <ExportBtn
      name={`${fullName(d)}, ${title}`}
      head={["Месяц", unit]}
      rows={data.byMonth.some((m) => m[key]) ? data.byMonth.map((m) => [monthYear(m.month), m[key]]) : []}
    />
  );
  return (
    <>
      {/* Похожие показатели стоят там же, где у пациента: поступившие деньги, средний чек, визиты. */}
      <div className="grid gap-4 @min-[360px]:grid-cols-2 @min-[360px]:@max-[540px]:*:first:col-span-2 @min-[540px]:grid-cols-3">
        <Kpi label="Выручка">{money(data.revenue)}</Kpi>
        <Kpi label="Средний чек">{money(data.averageCheck)}</Kpi>
        <Kpi label="Загруженность">{data.load}%</Kpi>
      </div>
      <div className="grid gap-4 @min-[360px]:grid-cols-2">
        <Kpi label="Визиты">{data.visits}</Kpi>
        <Kpi label="Пациенты">{data.patients}</Kpi>
      </div>
      <div className="grid gap-4 @min-[700px]:grid-cols-2">
        <Card title="Посещения" action={byMonth("посещения по месяцам", "Визиты", "visits")}>
          <Columns format={(n) => plural(n, "визит", "визита", "визитов")} data={data.byMonth.map((m) => ({ label: label(m.month), value: m.visits }))} />
        </Card>
        <Card title="Выручка" action={byMonth("выручка по месяцам", "Выручка, ₸", "revenue")}>
          <Columns format={money} data={data.byMonth.map((m) => ({ label: label(m.month), value: m.revenue }))} />
        </Card>
      </div>
      <Card
        title="Оказанные услуги"
        action={<ExportBtn name={`${fullName(d)}, оказанные услуги`} head={["Услуга", "Количество", "Выручка, ₸", "Последний визит"]} rows={data.services.map((s) => [s.name, s.visits, s.revenue, s.times[0] && stamp(s.times[0].date)])} />}
      >
        <ServiceSums rows={data.services.map((s) => ({ id: s._id, name: s.name, count: s.visits, sum: s.revenue, last: s.times[0]?.date }))} sum="Выручка" onOpen={setOpen} />
      </Card>
      {service && (
        <ServiceDrawer name={service.name} count={service.visits} countLabel="Оказана" times={service.times.map((v) => ({ ...v, who: v.patient }))} onClose={() => setOpen(null)}>
          <Fact label="Пациенты">{new Set(service.times.map((v) => v.patientId)).size}</Fact>
          <Fact label="Стоимость">{money(service.times.reduce((s, v) => s + v.price, 0))}</Fact>
          <Fact label="Выручка">{money(service.revenue)}</Fact>
        </ServiceDrawer>
      )}
    </>
  );
}
