import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ArchiveRestore, CalendarDays, ChartColumn, FileHeart, Paperclip, Plus, WalletCards } from "lucide-react";
import { useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { api } from "../../convex/_generated/api";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import { fullName } from "../../convex/lib/model";
import { clinicNow } from "../../convex/lib/schedule";
import { dateLong, dateShort, dateTime, METHOD, money, month, plural, time, VISIT_TYPE } from "../lib/format";
import { useAutosave, type Autosave } from "../lib/autosave";
import { useAction, useNow, useUpload } from "../lib/hooks";
import { Columns, Ranks } from "../ui/chart";
import { DateInput } from "../ui/date-picker";
import { Drawer } from "../ui/overlay";
import { SaveError, SaveStatus } from "../ui/save-status";
import { PageHead } from "../ui/toolbar";
import { Options, Select } from "../ui/select";
import { Area, Btn, Card, Cell, Empty, Field, Input, Kpi, Loading, Note, Row, Table, Tabs, Tag, VisitTag, cx } from "../ui/ui";
import { AppointmentDrawer, PayForm } from "./appointment-drawer";
import { BirthField, checkPerson, ContactFields, fromForm, IinField, NameFields, SexField, toForm, type PersonForm } from "./person-fields";
import { DetailLayout } from "./detail-layout";
import { PersonCard } from "./person-card";
import { PersonPhoto } from "./person-photo";

const TABS = {
  card: { label: "Медкарта", icon: FileHeart },
  visits: { label: "Посещения", icon: CalendarDays },
  finance: { label: "Финансы", icon: WalletCards },
  analytics: { label: "Аналитика", icon: ChartColumn },
};
type Tab = keyof typeof TABS;
type Visit = FunctionReturnType<typeof api.patients.visits>[number];

const HEAD = { title: "Пациенты", back: "/patients" };

export function PatientPage() {
  const { id = "" } = useParams();
  const p = useQuery(api.patients.get, { id });
  const visits = useQuery(api.patients.visits, p ? { id: p._id } : "skip");
  const { date: today } = useNow();
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab") ?? "";
  const tab: Tab = raw in TABS ? (raw as Tab) : "card";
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
                <Btn sm variant="white" icon={ArchiveRestore} onClick={() => run(() => setArchived({ ids: [p._id], archived: false }), "Пациент возвращён из архива")}>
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
        ) : !visits ? (
          <Loading />
        ) : tab === "visits" ? (
          <Visits visits={visits} today={today} />
        ) : tab === "finance" ? (
          <Finance p={p} visits={visits} />
        ) : (
          <Analytics visits={visits} today={today} paid={p.stats.paid} />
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
const DOCUMENT_HINT = {
  analysis: "Например, общий анализ крови",
  exam: "Например, УЗИ почек",
  image: "Например, рентген кисти",
  other: "Например, выписка из стационара",
};
const DOCUMENT = { analysis: "Анализ", exam: "Обследование", image: "Снимок", other: "Другое" };

type Med = FunctionReturnType<typeof api.patients.medcard>;
const ITEM = "w-full rounded-in bg-soft px-4 py-3 text-left transition hover:bg-navy-t";

function MedCard({ p, today }: { p: Patient; today: string }) {
  const data = useQuery(api.patients.medcard, { id: p._id });
  // Открытый дровер: новая запись ("new") или та, на которую нажали.
  const [open, set] = useState<{ kind: "note" | "prescription" | "document"; id: string } | null>(null);
  const close = () => set(null);
  const add = (kind: "note" | "prescription" | "document") => (
    <Btn sm variant="soft" icon={Plus} className="max-sm:px-3" onClick={() => set({ kind, id: "new" })}>
      Добавить
    </Btn>
  );
  return (
    <div className="grid gap-4 xl:@min-[900px]:grid-cols-2">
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
      <Card title="Документы" action={add("document")}>
        {!data ? (
          <Loading rows={2} />
        ) : data.documents.length ? (
          <ul className="grid gap-2">
            {data.documents.map((x) => (
              <DocumentRow key={x._id} x={x} />
            ))}
          </ul>
        ) : (
          <Empty title="Документов нет" />
        )}
      </Card>
      {open?.kind === "note" && <NoteForm id={p._id} note={data?.notes.find((n) => n._id === open.id)} today={today} onClose={close} />}
      {open?.kind === "prescription" && (
        <PrescriptionForm id={p._id} item={data?.prescriptions.find((n) => n._id === open.id)} today={today} onClose={close} />
      )}
      {open?.kind === "document" && <DocumentForm id={p._id} onClose={close} />}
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

/** Название и вид правятся прямо в списке, файл открывает кнопка слева. */
function DocumentRow({ x }: { x: Med["documents"][number] }) {
  const save = useMutation(api.patients.updateDocument);
  const auto = useAutosave({ name: x.name, kind: x.kind }, (f) => save({ id: x._id, ...f }), (f) => (f.name.trim() ? "" : "Укажите название документа"));
  return (
    <li className="grid gap-2 rounded-in bg-soft p-3" onBlur={auto.flush}>
      <div className="flex flex-wrap items-center gap-2">
        <a
          href={x.url ?? undefined}
          target="_blank"
          rel="noreferrer"
          aria-label={`Открыть файл: ${x.name}`}
          title="Открыть файл"
          className="grid size-10 flex-none place-items-center rounded-full bg-white transition hover:bg-navy-t"
        >
          <Paperclip className="size-[18px]" />
        </a>
        <Input
          aria-label="Название документа"
          placeholder={DOCUMENT_HINT[auto.draft.kind]}
          className="h-10 min-w-[180px] flex-1 bg-white"
          value={auto.draft.name}
          onChange={(e) => auto.set({ name: e.target.value }, "pause")}
        />
        <div className="w-[160px] max-sm:w-full">
          <Select aria-label="Вид документа" className="h-10 bg-white" value={auto.draft.kind} onChange={(e) => auto.set({ kind: e.target.value as typeof x.kind })}>
            <Options of={DOCUMENT} />
          </Select>
        </div>
      </div>
      <div className="flex gap-3 px-1 text-[12.5px] text-mut">
        <span className="mr-auto">{dateLong(clinicNow(x._creationTime).date)}</span>
        <SaveStatus auto={auto} className="text-[12.5px]" />
      </div>
      <SaveError auto={auto} />
    </li>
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

function DocumentForm({ id, onClose }: { id: Id<"patients">; onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<keyof typeof DOCUMENT>("analysis");
  const upload = useUpload();
  const add = useMutation(api.patients.addDocument);
  return (
    <FormDrawer
      title="Новый документ"
      onClose={onClose}
      onSubmit={async () => add({ patientId: id, name, kind, storageId: await upload(file!) })}
    >
      <Field label="Файл" hint="До 20 МБ">
        <input
          type="file"
          required
          className="rounded-fld bg-soft p-3 file:mr-3 file:rounded-full file:bg-white file:px-4 file:py-2"
          onChange={(e) => {
            const x = e.target.files?.[0] ?? null;
            setFile(x);
            if (x && !name) setName(x.name.replace(/\.[^.]+$/, ""));
          }}
        />
      </Field>
      <Field label="Название">
        <Input required placeholder={DOCUMENT_HINT[kind]} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Вид">
        <Select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          <Options of={DOCUMENT} />
        </Select>
      </Field>
    </FormDrawer>
  );
}

/* ---------- Посещения ---------- */

function Visits({ visits, today }: { visits: Visit[]; today: string }) {
  const [open, set] = useState<Id<"appointments"> | null>(null);
  const isNext = (v: Visit) => !v.cancelled && v.status === "booked" && v.date >= today;
  const next = visits.filter(isNext).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  const past = visits.filter((v) => !isNext(v));
  const table = (rows: Visit[]) => (
    <Table head={["Дата", "Врач", "Услуга", "Тип визита", "Статус"]} min={720}>
      {rows.map((v) => (
        <Row key={v._id} onClick={() => set(v._id)}>
          <Cell className="num whitespace-nowrap">
            <button type="button" className="font-medium">
              {dateShort(v.date)}, {time(v.start)}
            </button>
          </Cell>
          <Cell>{v.doctor}</Cell>
          <Cell>{v.service}</Cell>
          <Cell>{VISIT_TYPE[v.visitType]}</Cell>
          <Cell>
            <VisitTag status={v.status} cancelled={v.cancelled} />
          </Cell>
        </Row>
      ))}
    </Table>
  );
  return (
    <>
      <Card title="Предстоящие визиты">
        {next.length ? table(next) : <Empty title="Визитов нет" />}
      </Card>
      <Card title="История визитов">{past.length ? table(past) : <Empty title="Визитов нет" />}</Card>
      {open && <AppointmentDrawer target={{ id: open }} onClose={() => set(null)} />}
    </>
  );
}

/* ---------- Финансы ---------- */

function Finance({ p, visits }: { p: Doc<"patients">; visits: Visit[] }) {
  const debts = visits.filter((v) => !v.cancelled && v.rendered && v.left > 0);
  const ops = visits
    .flatMap((v) => v.operations.map((o) => ({ ...o, visit: v })))
    .sort((a, b) => b.at - a.at);
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <Kpi label="Стоимость оказанных услуг">{money(p.stats.rendered)}</Kpi>
        <Kpi label="Оплачено">{money(p.stats.paid)}</Kpi>
        <Kpi label="Задолженность" bad={p.stats.debt > 0}>
          {money(p.stats.debt)}
        </Kpi>
      </div>
      <Card title="Погашение задолженности">
        {debts.length ? (
          <div className="grid gap-3 lg:max-xl:grid-cols-2 xl:@min-[760px]:grid-cols-2">
            {debts.map((v) => (
              <div key={v._id} className="grid content-start gap-3 rounded-in p-4 shadow-[inset_0_0_0_1px_var(--color-line-2)]">
                <div>
                  <b className="font-medium">{v.service}</b>
                  <p className="text-[13px] text-mut">
                    {dateLong(v.date)} · {v.doctor}
                  </p>
                  <p className="num mt-1 text-[13px]">
                    Стоимость {money(v.price)}, оплачено {money(v.paid)}, <b className="font-medium text-red-h">долг {money(v.left)}</b>
                  </p>
                </div>
                <PayForm key={v.left} id={v._id} left={v.left} />
              </div>
            ))}
          </div>
        ) : (
          <Empty title="Задолженности нет" />
        )}
      </Card>
      <Card title="История платежей">
        {ops.length ? (
          <Table head={["Дата и время", "Услуга и визит", "Врач", "Способ", "Сотрудник", ["Сумма", "right"]]} min={740}>
            {ops.map((o) => (
              <Row key={o._id}>
                <Cell className="num whitespace-nowrap">{dateTime(o.at)}</Cell>
                <Cell>
                  {o.visit.service}
                  <span className="block text-[12.5px] text-mut">Визит {dateShort(o.visit.date)}</span>
                </Cell>
                <Cell>{o.visit.doctor}</Cell>
                <Cell>{METHOD[o.method]}</Cell>
                <Cell>{o.staff}</Cell>
                <Cell right className={o.kind === "refund" ? "text-red-h" : undefined}>
                  {o.kind === "refund" ? <>Возврат {money(-o.amount)}</> : money(o.amount)}
                </Cell>
              </Row>
            ))}
          </Table>
        ) : (
          <Empty title="Платежей нет" />
        )}
      </Card>
    </>
  );
}

/* ---------- Аналитика ---------- */

function Analytics({ visits, today, paid }: { visits: Visit[]; today: string; paid: number }) {
  const done = visits.filter((v) => !v.cancelled && v.status === "visited");
  const paidVisits = visits.filter((v) => v.paid > 0).length;
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(today.slice(0, 7) + "-01T00:00:00Z");
    d.setUTCMonth(d.getUTCMonth() - 5 + i);
    return d.toISOString().slice(0, 7);
  });
  const ops = visits.flatMap((v) => v.operations);
  const services = new Map<string, number>();
  for (const v of done.filter((v) => v.rendered)) services.set(v.service, (services.get(v.service) ?? 0) + 1);
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <Kpi label="Визиты">{done.length}</Kpi>
        <Kpi label="Средний чек">{money(paidVisits ? Math.round(paid / paidVisits) : 0)}</Kpi>
        <Kpi label="Общая сумма оплат">{money(paid)}</Kpi>
      </div>
      <div className="grid gap-4 xl:@min-[700px]:grid-cols-2">
        <Card title="Посещения за 6 месяцев">
          <Columns
            format={(n) => plural(n, "визит", "визита", "визитов")}
            data={months.map((m) => ({ label: month(m), value: done.filter((v) => v.date.startsWith(m)).length }))}
          />
        </Card>
        <Card title="Оплаты за 6 месяцев">
          <Columns
            format={money}
            data={months.map((m) => ({
              label: month(m),
              value: ops
                .filter((o) => clinicNow(o.at).date.startsWith(m))
                .reduce((s, o) => s + (o.kind === "refund" ? -o.amount : o.amount), 0),
            }))}
          />
        </Card>
      </div>
      <Card title="Полученные услуги">
        <Ranks
          data={[...services]
            .sort((a, b) => b[1] - a[1])
            .map(([label, value]) => ({ label, value, note: plural(value, "раз", "раза", "раз") }))}
        />
      </Card>
    </>
  );
}
