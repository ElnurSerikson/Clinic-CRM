import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ArchiveRestore, CalendarDays, CalendarPlus, ChartColumn, FileHeart, Plus, WalletCards } from "lucide-react";
import { useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { fullName } from "../../convex/lib/model";
import { clinicNow } from "../../convex/lib/schedule";
import { dateLong, dateShort, dateTime, METHOD, money, month, monthYear, plural, soonest, time, VISIT_TYPE } from "../lib/format";
import { useAutosave, type Autosave } from "../lib/autosave";
import { ROWS, useAction, useMedia, useNow, useQuery } from "../lib/hooks";
import { Columns } from "../ui/chart";
import { DateInput } from "../ui/date-picker";
import { ExportBtn, stamp } from "../ui/export-btn";
import { Drawer } from "../ui/overlay";
import { SaveError, SaveStatus } from "../ui/save-status";
import { PageHead } from "../ui/toolbar";
import { Options, Select } from "../ui/select";
import { Area, Btn, Card, Cell, Empty, Fact, Facts, Field, Input, Kpi, Line, Loading, Note, Row, Table, Tabs, Tag, cx } from "../ui/ui";
import { AppointmentDrawer, PayForm, type Target } from "./appointment-drawer";
import { BirthField, checkPerson, ContactFields, fromForm, IinField, NameFields, SexField, toForm, type PersonForm } from "./person-fields";
import { DetailLayout } from "./detail-layout";
import { PatientDocuments } from "./documents";
import { PersonCard } from "./person-card";
import { PersonPhoto } from "./person-photo";
import { FILL, LINE, ServiceDrawer, ServiceSums, splitVisits, statusText, VisitTable } from "./visit-rows";

const TABS = {
  card: { label: "Медкарта", icon: FileHeart },
  visits: { label: "Посещения", icon: CalendarDays },
  finance: { label: "Финансы", icon: WalletCards },
  analytics: { label: "Аналитика", icon: ChartColumn },
};
type Tab = keyof typeof TABS;
type Visit = FunctionReturnType<typeof api.patients.visits>[number];
/** Доход пациента без привязки к визиту. */
type Money = FunctionReturnType<typeof api.patients.incomes>[number];

const HEAD = { title: "Пациенты", back: "/patients" };

export function PatientPage() {
  const { id = "" } = useParams();
  const p = useQuery(api.patients.get, { id });
  const { date: today } = useNow();
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab") ?? "";
  const tab: Tab = raw in TABS ? (raw as Tab) : "card";
  // На вкладке «Медкарта» визиты и деньги не нужны.
  const history = p && tab !== "card" ? { id: p._id } : "skip";
  const visits = useQuery(api.patients.visits, history);
  const incomes = useQuery(api.patients.incomes, history);
  const setArchived = useMutation(api.patients.setArchived);
  const { run } = useAction();

  if (!p)
    return (
      <>
        <PageHead {...HEAD} />
        {p === undefined ? (
          <Loading />
        ) : (
          <Card>
            <Empty title="Пациент не найден" />
          </Card>
        )}
      </>
    );
  return (
    <>
      <PageHead {...HEAD} />
      <DetailLayout
        tab={tab}
        note={
          p.archivedAt !== undefined && (
            <Note>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="min-w-0 flex-1">Карточка в архиве</span>
                <Btn sm icon={ArchiveRestore} onClick={() => run(() => setArchived({ ids: [p._id], archived: false }), "Пациент возвращён из архива")}>
                  Вернуть
                </Btn>
              </div>
            </Note>
          )
        }
        card={<Person key={p._id} p={p} />}
        tabs={<Tabs tabs={TABS} value={tab} onChange={(t) => setParams(t === "card" ? {} : { tab: t }, { replace: true })} />}
      >
        {tab === "card" ? (
          <MedCard key={`med-${p._id}`} p={p} today={today} />
        ) : !visits || !incomes ? (
          <Loading />
        ) : tab === "visits" ? (
          <Visits p={p} visits={visits} />
        ) : tab === "finance" ? (
          <Finance p={p} visits={visits} incomes={incomes} />
        ) : (
          <Analytics p={p} visits={visits} incomes={incomes} today={today} />
        )}
      </DetailLayout>
    </>
  );
}

type Patient = NonNullable<FunctionReturnType<typeof api.patients.get>>;

function Person({ p }: { p: Patient }) {
  const update = useMutation(api.patients.update);
  const setPhoto = useMutation(api.patients.setPhoto);
  const removePhoto = useMutation(api.patients.removePhoto);
  const auto = useAutosave(toForm(p), (f) => update({ id: p._id, ...fromForm(f) }), (f) => checkPerson(f, true));
  const person = { value: auto.draft, onChange: (f: PersonForm) => auto.set(f, "pause") };
  return (
    <PersonCard
      name={fullName(p)}
      photo={
        <PersonPhoto
          name={fullName(p)}
          src={p.photo}
          source={p.photoSource}
          crop={p.photoCrop}
          onSave={(x) => setPhoto({ id: p._id, ...x })}
          onRemove={() => removePhoto({ id: p._id })}
        />
      }
      auto={auto}
      sections={[
        {
          label: "Пациент",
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
              <ContactFields {...person} phoneRequired />
            </>
          ),
        },
      ]}
    />
  );
}

/* ---------- Медкарта ---------- */

const HEALTH = { allergies: "Аллергии", chronic: "Хронические заболевания", contraindications: "Противопоказания" } as const;
const PRESCRIPTION = { drug: "Препарат", procedure: "Процедура", advice: "Рекомендация" };
/** Подсказки внутри полей. У назначений и документов зависят от выбранного вида. */
const HEALTH_HINT = {
  allergies: "На что и какая реакция. Например, пенициллин: сыпь",
  chronic: "Например, гипертония с 2015 года",
  contraindications: "Какие препараты и процедуры нельзя",
};
const PRESCRIPTION_HINT = {
  drug: ["Например, амоксициллин 500 мг", "Например, по 1 таблетке 3 раза в день, 7 дней"],
  procedure: ["Например, физиотерапия, 10 сеансов", "Например, через день, в первой половине дня"],
  advice: ["Например, дневник давления", "Например, утром и вечером записывать показания"],
};

type Med = FunctionReturnType<typeof api.patients.medcard>;
const ITEM = "w-full rounded-in bg-soft px-4 py-3 text-left transition hover:bg-hov";

function MedCard({ p, today }: { p: Patient; today: string }) {
  const data = useQuery(api.patients.medcard, { id: p._id });
  // Открытый дровер: новая запись ("new") или та, на которую нажали.
  const [open, set] = useState<{ kind: "note" | "prescription"; id: string } | null>(null);
  const close = () => set(null);
  const add = (kind: "note" | "prescription") => (
    <Btn sm icon={Plus} className="max-sm:px-3" onClick={() => set({ kind, id: "new" })}>
      Добавить
    </Btn>
  );
  return (
    <div className="grid gap-4 @min-[900px]:grid-cols-2">
      <Health p={p} />
      <Card title="Медицинская история" action={add("note")}>
        {!data ? (
          <Loading rows={2} />
        ) : data.notes.length ? (
          <ul className="grid gap-2">
            {data.notes.map((n) => (
              <li key={n._id}>
                <button type="button" onClick={() => set({ kind: "note", id: n._id })} className={cx(ITEM, "grid gap-1.5")}>
                  <span className="text-[12.5px] text-mut">{[dateLong(n.date), n.doctor].filter(Boolean).join(" · ")}</span>
                  {n.diagnosis && <b className="font-medium">{n.diagnosis}</b>}
                  {n.complaints && <span><span className="text-mut">Жалобы: </span>{n.complaints}</span>}
                  {n.conclusion && <span><span className="text-mut">Заключение: </span>{n.conclusion}</span>}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="Записей нет" />
        )}
      </Card>
      <PatientDocuments id={p._id} />
      <Card title="Назначения" action={add("prescription")}>
        {!data ? (
          <Loading rows={2} />
        ) : data.prescriptions.length ? (
          <ul className="grid gap-2">
            {data.prescriptions.map((n) => (
              <li key={n._id}>
                <button type="button" onClick={() => set({ kind: "prescription", id: n._id })} className={cx(ITEM, "flex items-start gap-3")}>
                  <span className="min-w-0 flex-1">
                    <b className="font-medium">{n.title}</b>
                    {n.details && <span className="block">{n.details}</span>}
                    <span className="block text-[12.5px] text-mut">{[dateLong(n.date), n.doctor].filter(Boolean).join(" · ")}</span>
                  </span>
                  <Tag>{PRESCRIPTION[n.kind]}</Tag>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="Назначений нет" />
        )}
      </Card>
      {open?.kind === "note" && <NoteForm id={p._id} note={data?.notes.find((n) => n._id === open.id)} today={today} onClose={close} />}
      {open?.kind === "prescription" && (
        <PrescriptionForm id={p._id} item={data?.prescriptions.find((n) => n._id === open.id)} today={today} onClose={close} />
      )}
    </div>
  );
}

function Health({ p }: { p: Patient }) {
  const save = useMutation(api.patients.setHealth);
  const auto = useAutosave({ allergies: p.allergies ?? "", chronic: p.chronic ?? "", contraindications: p.contraindications ?? "" }, (f) => save({ id: p._id, ...f }));
  return (
    <Card title="Особенности здоровья" action={<SaveStatus auto={auto} />}>
      <SaveError auto={auto} className="mb-3" />
      <div className="grid gap-3" onBlur={auto.flush}>
        {(Object.keys(HEALTH) as (keyof typeof HEALTH)[]).map((k) => (
          <Field key={k} label={HEALTH[k]}>
            <Area
              rows={2}
              placeholder={HEALTH_HINT[k]}
              className={cx("field-sizing-content min-h-[68px]", k === "allergies" && auto.draft.allergies.trim() && "bg-red-t")}
              value={auto.draft[k]}
              onChange={(e) => auto.set({ [k]: e.target.value }, "pause")}
            />
          </Field>
        ))}
      </div>
    </Card>
  );
}

/** Общая обёртка форм медкарты. С auto запись уже есть и правки сохраняются сами, без него её создаёт кнопка. */
function FormDrawer({
  title,
  auto,
  onSubmit,
  onClose,
  children,
}: {
  title: string;
  auto?: Autosave;
  onSubmit: () => Promise<unknown>;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { busy, run } = useAction();
  return (
    <Drawer title={title} onClose={onClose} auto={auto} footer={!auto && <Btn type="submit" form="med" disabled={busy}>Добавить</Btn>}>
      <form
        id="med"
        className="grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (auto) return void auto.flush();
          if ((await run(onSubmit, "Добавлено")) !== undefined) onClose();
        }}
      >
        {children}
      </form>
    </Drawer>
  );
}

function DoctorAndDate({ value, onChange }: { value: { doctorId: string; date: string }; onChange: (v: { doctorId?: string; date?: string }) => void }) {
  const doctors = useQuery(api.services.doctorOptions);
  return (
    <div className="grid gap-3 sm:grid-cols-[1.5fr_1fr]">
      <Field label="Врач">
        <Select value={value.doctorId} onChange={(e) => onChange({ doctorId: e.target.value })}>
          <option value="">Не указан</option>
          {doctors?.map((d) => (
            <option key={d._id} value={d._id}>
              {d.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Дата">
        <DateInput required value={value.date} onChange={(date) => onChange({ date })} />
      </Field>
    </div>
  );
}
const optDoctor = (id: string) => (id ? (id as Id<"doctors">) : undefined);

function NoteForm({ id, note, today, onClose }: { id: Id<"patients">; note?: Med["notes"][number]; today: string; onClose: () => void }) {
  const [initial] = useState({
    doctorId: (note?.doctorId ?? "") as string,
    date: note?.date ?? today,
    complaints: note?.complaints ?? "",
    diagnosis: note?.diagnosis ?? "",
    conclusion: note?.conclusion ?? "",
  });
  const add = useMutation(api.patients.addNote);
  const update = useMutation(api.patients.updateNote);
  const args = (f: typeof initial) => ({ ...f, doctorId: optDoctor(f.doctorId) });
  const auto = useAutosave(initial, note ? (f) => update({ id: note._id, ...args(f) }) : null, (f) => !f.date ? "Укажите дату" : f.complaints.trim() || f.diagnosis.trim() || f.conclusion.trim() ? "" : "Заполните хотя бы одно поле");
  const f = auto.draft;
  const set = (p: Partial<typeof initial>) => auto.set(p, "pause");
  return (
    <FormDrawer title={note ? "Запись в медкарте" : "Новая запись в медкарту"} auto={note && auto} onClose={onClose} onSubmit={() => add({ patientId: id, ...args(f) })}>
      <DoctorAndDate value={f} onChange={(v) => set(v)} />
      <Field label="Жалобы">
        <Area placeholder="Что беспокоит и как давно" value={f.complaints} onChange={(e) => set({ complaints: e.target.value })} />
      </Field>
      <Field label="Диагноз">
        <Input placeholder="Например, J06.9, ОРВИ" value={f.diagnosis} onChange={(e) => set({ diagnosis: e.target.value })} />
      </Field>
      <Field label="Заключение врача">
        <Area rows={5} placeholder="Результаты осмотра и рекомендации" value={f.conclusion} onChange={(e) => set({ conclusion: e.target.value })} />
      </Field>
    </FormDrawer>
  );
}

function PrescriptionForm({ id, item, today, onClose }: { id: Id<"patients">; item?: Med["prescriptions"][number]; today: string; onClose: () => void }) {
  const [initial] = useState({
    doctorId: (item?.doctorId ?? "") as string,
    date: item?.date ?? today,
    kind: item?.kind ?? ("drug" as keyof typeof PRESCRIPTION),
    title: item?.title ?? "",
    details: item?.details ?? "",
  });
  const add = useMutation(api.patients.addPrescription);
  const update = useMutation(api.patients.updatePrescription);
  const args = (f: typeof initial) => ({ ...f, doctorId: optDoctor(f.doctorId) });
  const auto = useAutosave(initial, item ? (f) => update({ id: item._id, ...args(f) }) : null, (f) => !f.date ? "Укажите дату" : f.title.trim() ? "" : "Укажите назначение");
  const f = auto.draft;
  const set = (p: Partial<typeof initial>) => auto.set(p, "pause");
  return (
    <FormDrawer title={item ? "Назначение" : "Новое назначение"} auto={item && auto} onClose={onClose} onSubmit={() => add({ patientId: id, ...args(f) })}>
      <DoctorAndDate value={f} onChange={(v) => set(v)} />
      <Field label="Вид">
        <Select value={f.kind} onChange={(e) => set({ kind: e.target.value as typeof f.kind })}>
          <Options of={PRESCRIPTION} />
        </Select>
      </Field>
      <Field label="Назначение">
        <Input required placeholder={PRESCRIPTION_HINT[f.kind][0]} value={f.title} onChange={(e) => set({ title: e.target.value })} />
      </Field>
      <Field label="Как применять">
        <Area placeholder={PRESCRIPTION_HINT[f.kind][1]} value={f.details} onChange={(e) => set({ details: e.target.value })} />
      </Field>
    </FormDrawer>
  );
}

/* ---------- Посещения ---------- */

function Visits({ p, visits }: { p: Patient; visits: Visit[] }) {
  const { date: today, minute } = useNow();
  const [target, setTarget] = useState<Target | null>(null);
  const { next, past } = splitVisits(visits, today);
  const table = (rows: Visit[]) => <VisitTable rows={rows} head="Врач" who={(v) => v.doctor} onOpen={(id) => setTarget({ id })} />;
  return (
    <>
      <Card
        title="Предстоящие визиты"
        action={
          <Btn sm icon={CalendarPlus} className="max-sm:px-3" onClick={() => setTarget({ date: today, start: soonest(minute), patientId: p._id })}>
            Записать
          </Btn>
        }
      >
        {table(next)}
      </Card>
      <Card
        title="История визитов"
        action={
          <ExportBtn
            name={`${fullName(p)}, история визитов`}
            head={["Дата", "Статус", "Врач", "Услуга", "Тип визита", "Стоимость, ₸", "Оплачено, ₸"]}
            rows={past.map((v) => [stamp(v.date, v.start), statusText(v), v.doctor, v.service, VISIT_TYPE[v.visitType], v.price, v.paid])}
          />
        }
      >
        {table(past)}
      </Card>
      {target && <AppointmentDrawer target={target} onClose={() => setTarget(null)} />}
    </>
  );
}

/* ---------- Финансы ---------- */

/** История платежей. Сверху неоплаченные визиты: долг виден там же, где оплаты, и гасится из своей строки. */
function Finance({ p, visits, incomes }: { p: Patient; visits: Visit[]; incomes: Money[] }) {
  /** Открытая строка: платёж или неоплаченный визит. */
  const [openId, setOpen] = useState<string | null>(null);
  const cards = !useMedia(ROWS);
  const debts = visits.filter((v) => !v.cancelled && v.rendered && v.left > 0);
  const ops = [
    ...visits.flatMap((v) => v.operations.map((o) => ({ ...o, visit: v, what: v.service }))),
    ...incomes.map((o) => ({ ...o, visit: undefined, what: o.service || o.title || o.category })),
  ].sort((a, b) => b.at - a.at);
  // Долг погашен полностью — визита здесь уже нет, и дровер закрывается сам.
  const due = debts.find((v) => v._id === openId);
  const op = ops.find((o) => o._id === openId);
  const visit = due ?? op?.visit;
  const sum = (o: (typeof ops)[number]) =>
    o.kind === "refund" ? <span className="text-red-h">Возврат {money(-o.amount)}</span> : money(o.amount);
  const debt = (v: Visit) => <span className="text-red-h">Долг {money(v.left)}</span>;
  const visitAt = (v: Visit) => `${dateShort(v.date)}, ${time(v.start)}`;
  return (
    <>
      <Card
        title="История платежей"
        action={
          <ExportBtn
            name={`${fullName(p)}, история платежей`}
            head={["Дата", "Операция", "Способ", "Сумма, ₸", "Долг, ₸", "За что", "Врач", "Сотрудник", "Комментарий"]}
            rows={[
              ...debts.map((v) => [stamp(v.date, v.start), "Долг", "", undefined, v.left, v.service, v.doctor]),
              ...ops.map((o) => {
                const at = clinicNow(o.at);
                const back = o.kind === "refund";
                return [stamp(at.date, at.minute), back ? "Возврат" : "Оплата", METHOD[o.method], back ? -o.amount : o.amount, undefined, o.what, o.visit?.doctor, "staff" in o ? o.staff : undefined, o.comment];
              }),
            ]}
          />
        }
      >
        {!ops.length && !debts.length ? (
          <Empty title="Платежей нет" />
        ) : cards ? (
          <ul className="grid grid-cols-1 gap-2">
            {debts.map((v) => (
              <Line
                key={v._id}
                title={v.service}
                action="Оплатить"
                note={dateShort(v.date)}
                right={debt(v)}
                onClick={() => setOpen(v._id)}
              />
            ))}
            {ops.map((o) => (
              <Line
                key={o._id}
                title={o.what}
                note={dateTime(o.at).split(", ")[0]}
                tag={<Tag tone="ok">{METHOD[o.method]}</Tag>}
                // «Возврат» словом рядом с датой и способом не помещается, хватает красной суммы с минусом.
                right={o.kind === "refund" ? <span className="text-red-h">{money(-o.amount)}</span> : money(o.amount)}
                onClick={() => setOpen(o._id)}
              />
            ))}
          </ul>
        ) : (
          <Table head={["Дата", "Способ", "Сумма", "За что"]} min={0} tight>
            {debts.map((v) => (
              <Row key={v._id} onClick={() => setOpen(v._id)}>
                <Cell className={cx(LINE, "num")}>{visitAt(v)}</Cell>
                <Cell className={LINE}>
                  {/* Нажатие доходит до строки, она и открывает дровер. */}
                  <Btn sm>
                    Оплатить
                  </Btn>
                </Cell>
                <Cell className={cx(LINE, "num")}>{debt(v)}</Cell>
                <Cell className={FILL}>
                  <span className="line-clamp-2">{v.service}</span>
                </Cell>
              </Row>
            ))}
            {ops.map((o) => (
              <Row key={o._id} onClick={() => setOpen(o._id)}>
                <Cell className={cx(LINE, "num")}>
                  <button type="button">{dateTime(o.at)}</button>
                </Cell>
                <Cell className={LINE}>
                  <Tag tone="ok">{METHOD[o.method]}</Tag>
                </Cell>
                <Cell className={cx(LINE, "num")}>{sum(o)}</Cell>
                <Cell className={FILL}>
                  <span className="line-clamp-2">{o.what}</span>
                </Cell>
              </Row>
            ))}
          </Table>
        )}
      </Card>
      {visit && (
        <Drawer title={op?.kind === "refund" ? "Возврат" : "Оплата"} onClose={() => setOpen(null)}>
          <Facts>
            <Fact label="Услуга">{visit.service}</Fact>
            <Fact label="Врач">{visit.doctor}</Fact>
            <Fact label="Визит">{visitAt(visit)}</Fact>
            <Fact label="Стоимость">{money(visit.price)}</Fact>
            {op ? (
              <>
                <Fact label={op.kind === "refund" ? "Дата возврата" : "Дата оплаты"}>{dateTime(op.at)}</Fact>
                <Fact label="Сумма">{op.kind === "refund" ? <span className="text-red-h">{money(-op.amount)}</span> : money(op.amount)}</Fact>
                <Fact label="Способ">{METHOD[op.method]}</Fact>
                {"staff" in op && <Fact label="Сотрудник">{op.staff}</Fact>}
                {op.comment && <Fact label={op.kind === "refund" ? "Причина" : "Комментарий"}>{op.comment}</Fact>}
              </>
            ) : (
              <>
                <Fact label="Оплачено">{money(visit.paid)}</Fact>
                <Fact label="Долг">
                  <span className="text-red-h">{money(visit.left)}</span>
                </Fact>
              </>
            )}
          </Facts>
          {due && <PayForm key={due.left} id={due._id} left={due.left} />}
        </Drawer>
      )}
      {op && !op.visit && (
        <Drawer title={op.kind === "refund" ? "Возврат" : "Доход"} onClose={() => setOpen(null)}>
          <Facts>
            <Fact label="Категория">{op.category}</Fact>
            {op.service && <Fact label="Услуга">{op.service}</Fact>}
            {op.title && <Fact label="Наименование">{op.title}</Fact>}
            <Fact label="Дата">{dateTime(op.at)}</Fact>
            <Fact label="Сумма">{op.kind === "refund" ? <span className="text-red-h">{money(-op.amount)}</span> : money(op.amount)}</Fact>
            <Fact label="Способ">{METHOD[op.method]}</Fact>
            {op.comment && <Fact label={op.kind === "refund" ? "Причина" : "Комментарий"}>{op.comment}</Fact>}
          </Facts>
        </Drawer>
      )}
    </>
  );
}

/* ---------- Аналитика ---------- */

function Analytics({ p, visits, incomes, today }: { p: Patient; visits: Visit[]; incomes: Money[]; today: string }) {
  const { stats } = p;
  const [openName, setOpen] = useState<string | null>(null);
  const done = visits.filter((v) => !v.cancelled && v.status === "visited");
  const paidVisits = visits.filter((v) => v.paid > 0);
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(today.slice(0, 7) + "-01T00:00:00Z");
    d.setUTCMonth(d.getUTCMonth() - 5 + i);
    return d.toISOString().slice(0, 7);
  });
  const ops = [...visits.flatMap((v) => v.operations), ...incomes];
  /** Сумма — согласованная стоимость оказанных услуг, как в «Финансах», а не поступившие оплаты. */
  const byService = new Map<string, { name: string; count: number; sum: number; last: string }>();
  const rendered = visits.filter((v) => !v.cancelled && v.rendered);
  for (const v of rendered) {
    const s = byService.get(v.service) ?? { name: v.service, count: 0, sum: 0, last: v.date };
    byService.set(v.service, { ...s, count: s.count + 1, sum: s.sum + v.price, last: v.date > s.last ? v.date : s.last });
  }
  const services = [...byService.values()].sort((a, b) => b.count - a.count || b.sum - a.sum);
  const service = byService.get(openName ?? "");
  const times = splitVisits(rendered.filter((v) => v.service === openName), today).past;
  const left = times.reduce((s, v) => s + v.left, 0);
  const visitsBy = months.map((m) => done.filter((v) => v.date.startsWith(m)).length);
  const paidBy = months.map((m) =>
    ops.filter((o) => clinicNow(o.at).date.startsWith(m)).reduce((s, o) => s + (o.kind === "refund" ? -o.amount : o.amount), 0),
  );
  const byMonth = (title: string, values: number[], unit: string) => (
    <ExportBtn name={`${fullName(p)}, ${title}`} head={["Месяц", unit]} rows={values.some(Boolean) ? months.map((m, i) => [monthYear(m), values[i]]) : []} />
  );
  return (
    <>
      {/* Двумя рядами на всю ширину. Похожие показатели стоят там же, где у врача: поступившие деньги, средний чек, визиты. */}
      <div className="grid gap-4 @min-[360px]:grid-cols-2 @min-[360px]:@max-[540px]:*:first:col-span-2 @min-[540px]:grid-cols-3">
        <Kpi label="Оплачено">{money(stats.paid)}</Kpi>
        <Kpi label="Средний чек">{money(paidVisits.length ? Math.round(paidVisits.reduce((s, v) => s + v.paid, 0) / paidVisits.length) : 0)}</Kpi>
        <Kpi label="Задолженность" bad={stats.debt > 0}>
          {money(stats.debt)}
        </Kpi>
      </div>
      <div className="grid gap-4 @min-[360px]:grid-cols-2">
        <Kpi label="Визиты">{done.length}</Kpi>
        <Kpi label="Стоимость услуг">{money(stats.rendered)}</Kpi>
      </div>
      <div className="grid gap-4 @min-[700px]:grid-cols-2">
        <Card title="Посещения" action={byMonth("посещения по месяцам", visitsBy, "Визиты")}>
          <Columns
            format={(n) => plural(n, "визит", "визита", "визитов")}
            data={months.map((m, i) => ({ label: month(m), value: visitsBy[i] }))}
          />
        </Card>
        <Card title="Оплаты" action={byMonth("оплаты по месяцам", paidBy, "Оплаты, ₸")}>
          <Columns
            format={money}
            data={months.map((m, i) => ({ label: month(m), value: paidBy[i] }))}
          />
        </Card>
      </div>
      <Card
        title="Полученные услуги"
        action={<ExportBtn name={`${fullName(p)}, полученные услуги`} head={["Услуга", "Количество", "Сумма, ₸", "Последний визит"]} rows={services.map((s) => [s.name, s.count, s.sum, stamp(s.last)])} />}
      >
        <ServiceSums rows={services} sum="Сумма" onOpen={setOpen} />
      </Card>
      {service && (
        <ServiceDrawer name={service.name} count={service.count} countLabel="Получена" times={times.map((v) => ({ ...v, who: v.doctor }))} onClose={() => setOpen(null)}>
          <Fact label="Сумма">{money(service.sum)}</Fact>
          <Fact label="Оплачено">{money(times.reduce((s, v) => s + v.paid, 0))}</Fact>
          {left > 0 && (
            <Fact label="Долг">
              <span className="text-red-h">{money(left)}</span>
            </Fact>
          )}
        </ServiceDrawer>
      )}
    </>
  );
}
