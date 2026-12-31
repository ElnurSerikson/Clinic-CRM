import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ArchiveRestore, CalendarDays, ChartColumn, FileHeart, Paperclip, Pencil, Plus, WalletCards } from "lucide-react";
import { useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { api } from "../../convex/_generated/api";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import { clinicNow } from "../../convex/lib/schedule";
import { age, dateLong, dateShort, dateTime, METHOD, money, month, phone, plural, SEX, time, VISIT_TYPE, years } from "../lib/format";
import { useAutosave } from "../lib/autosave";
import { useAction, useMedia, useNow, useUpload } from "../lib/hooks";
import { Columns, Ranks } from "../ui/chart";
import { DateInput } from "../ui/date-picker";
import { Drawer } from "../ui/overlay";
import { PageHead } from "../ui/toolbar";
import { Options, Select } from "../ui/select";
import { Area, Avatar, Btn, Card, Cell, Empty, Field, Info, Input, Kpi, Loading, Note, Row, Table, Tabs, Tag, VisitTag } from "../ui/ui";
import { AppointmentDrawer, PayForm } from "./appointment-drawer";
import { checkPerson, fromForm, PersonFields, toForm } from "./person-fields";

const TABS = {
  card: { label: "Медкарта", icon: FileHeart },
  visits: { label: "Посещения", icon: CalendarDays },
  finance: { label: "Финансы", icon: WalletCards },
  analytics: { label: "Аналитика", icon: ChartColumn },
};
type Tab = keyof typeof TABS;
type Visit = FunctionReturnType<typeof api.patients.visits>[number];

const BACK = { to: "/patients", label: "К списку пациентов" };

export function PatientPage() {
  const { id = "" } = useParams();
  const p = useQuery(api.patients.get, { id });
  const visits = useQuery(api.patients.visits, p ? { id: p._id } : "skip");
  const { date: today } = useNow();
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab") ?? "";
  const tab: Tab = raw in TABS ? (raw as Tab) : "card";
  const [editing, edit] = useState(false);
  const setPhoto = useMutation(api.patients.setPhoto);
  const setArchived = useMutation(api.patients.setArchived);
  const upload = useUpload();
  const { run } = useAction();
  const narrow = !useMedia("(min-width: 768px)");

  if (!p)
    return (
      <>
        <PageHead title="Пациент" back={BACK} />
        {p === undefined ? (
          <Loading />
        ) : (
          <Card>
            <Empty title="Пациент не найден" />
          </Card>
        )}
      </>
    );
  const name = [p.lastName, p.firstName, p.middleName].filter(Boolean).join(" ");
  const a = age(p.birthDate, today);
  // На телефоне анкета высокая: вкладки стоят под ней, рядом со своим содержимым.
  const tabs = <Tabs tabs={TABS} value={tab} onChange={(t) => setParams(t === "card" ? {} : { tab: t }, { replace: true })} />;
  return (
    <>
      <PageHead title={name} back={BACK} bar={!narrow && tabs}>
        <Btn icon={Pencil} onClick={() => edit(true)}>
          Изменить
        </Btn>
      </PageHead>
      {p.archivedAt !== undefined && (
        <Note>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="min-w-0 flex-1">Карточка в архиве</span>
            <Btn sm variant="white" icon={ArchiveRestore} onClick={() => run(() => setArchived({ ids: [p._id], archived: false }), "Пациент возвращён из архива")}>
              Вернуть
            </Btn>
          </div>
        </Note>
      )}
      <Card>
        <div className="flex flex-wrap items-start gap-5">
          <Avatar
            name={name}
            src={p.photo}
            size="size-24 text-2xl"
            onPick={(f) => run(async () => setPhoto({ id: p._id, storageId: await upload(f) }), "Фото обновлено")}
          />
          <div className="min-w-0 flex-1 basis-72">
            <dl className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-x-4 gap-y-3">
              <Info label="Дата рождения">
                {dateLong(p.birthDate)}
                {a !== undefined && ` (${years(a)})`}
              </Info>
              <Info label="Пол">{p.sex && SEX[p.sex]}</Info>
              <Info label="ИИН">{p.iin}</Info>
              <Info label="Телефон">{phone(p.phone)}</Info>
              <Info label="Электронная почта">{p.email}</Info>
              <div className="grid gap-3">
                <Info label="Дата регистрации">{dateLong(clinicNow(p._creationTime).date)}</Info>
                <Info label="Последний визит">{dateLong(p.stats.lastVisit)}</Info>
              </div>
            </dl>
          </div>
        </div>
      </Card>
      {narrow && tabs}
      {tab === "card" ? (
        <MedCard p={p} today={today} />
      ) : !visits ? (
        <Loading />
      ) : tab === "visits" ? (
        <Visits visits={visits} today={today} />
      ) : tab === "finance" ? (
        <Finance p={p} visits={visits} />
      ) : (
        <Analytics visits={visits} today={today} paid={p.stats.paid} />
      )}
      {editing && <Edit p={p} onClose={() => edit(false)} />}
    </>
  );
}

function Edit({ p, onClose }: { p: Doc<"patients">; onClose: () => void }) {
  const update = useMutation(api.patients.update);
  const auto = useAutosave(toForm(p), (f) => update({ id: p._id, ...fromForm(f) }), (f) => checkPerson(f, true));
  return (
    <Drawer title="Пациент" onClose={onClose} auto={auto}>
      <div className="grid gap-3">
        <PersonFields value={auto.draft} onChange={(f) => auto.set(f, "pause")} phoneRequired email />
      </div>
    </Drawer>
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

function MedCard({ p, today }: { p: Doc<"patients">; today: string }) {
  const data = useQuery(api.patients.medcard, { id: p._id });
  const [open, set] = useState<"health" | "note" | "prescription" | "document" | null>(null);
  const close = () => set(null);
  const add = (k: typeof open, label = "Добавить") => (
    <Btn sm variant="soft" icon={k === "health" ? Pencil : Plus} onClick={() => set(k)}>
      {label}
    </Btn>
  );
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card title="Особенности здоровья" action={add("health", "Изменить")}>
        <dl className="grid gap-3">
          {(Object.keys(HEALTH) as (keyof typeof HEALTH)[]).map((k) => (
            <div key={k} className={k === "allergies" && p.allergies ? "rounded-in bg-red-t px-4 py-3" : "rounded-in bg-soft px-4 py-3"}>
              <dt className="text-[13px] text-mut">{HEALTH[k]}</dt>
              <dd className="whitespace-pre-line">{p[k] ?? "Не указаны"}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <Card title="Медицинская история" action={add("note")}>
        {!data ? (
          <Loading rows={2} />
        ) : data.notes.length ? (
          <ul className="grid gap-2">
            {data.notes.map((n) => (
              <li key={n._id} className="grid gap-1.5 rounded-in bg-soft px-4 py-3">
                <span className="text-[12.5px] text-mut">{[dateLong(n.date), n.doctor].filter(Boolean).join(" · ")}</span>
                {n.diagnosis && <b className="font-medium">{n.diagnosis}</b>}
                {n.complaints && <p><span className="text-mut">Жалобы: </span>{n.complaints}</p>}
                {n.conclusion && <p><span className="text-mut">Заключение: </span>{n.conclusion}</p>}
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="Записей пока нет" text="Здесь будут жалобы, диагнозы и заключения врачей." />
        )}
      </Card>
      <Card title="Назначения" action={add("prescription")}>
        {!data ? (
          <Loading rows={2} />
        ) : data.prescriptions.length ? (
          <ul className="grid gap-2">
            {data.prescriptions.map((n) => (
              <li key={n._id} className="flex items-start gap-3 rounded-in bg-soft px-4 py-3">
                <span className="min-w-0 flex-1">
                  <b className="font-medium">{n.title}</b>
                  {n.details && <span className="block">{n.details}</span>}
                  <span className="block text-[12.5px] text-mut">{[dateLong(n.date), n.doctor].filter(Boolean).join(" · ")}</span>
                </span>
                <Tag>{PRESCRIPTION[n.kind]}</Tag>
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="Назначений пока нет" text="Препараты, процедуры и рекомендации." />
        )}
      </Card>
      <Card title="Документы" action={add("document")}>
        {!data ? (
          <Loading rows={2} />
        ) : data.documents.length ? (
          <ul className="grid gap-2">
            {data.documents.map((x) => (
              <li key={x._id}>
                <a href={x.url ?? undefined} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-in bg-soft px-4 py-3 hover:bg-navy-t">
                  <Paperclip className="size-[18px] flex-none" />
                  <span className="min-w-0 flex-1">
                    <b className="block truncate font-medium">{x.name}</b>
                    <span className="text-[12.5px] text-mut">{dateLong(clinicNow(x._creationTime).date)}</span>
                  </span>
                  <Tag>{DOCUMENT[x.kind]}</Tag>
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="Документов пока нет" text="Анализы, обследования, снимки и вложения." />
        )}
      </Card>
      {open === "health" && <HealthForm p={p} onClose={close} />}
      {open === "note" && <NoteForm id={p._id} today={today} onClose={close} />}
      {open === "prescription" && <PrescriptionForm id={p._id} today={today} onClose={close} />}
      {open === "document" && <DocumentForm id={p._id} onClose={close} />}
    </div>
  );
}

/** Общая обёртка форм, которые добавляют запись в медкарту. */
function FormDrawer({ title, onSubmit, onClose, children }: { title: string; onSubmit: () => Promise<unknown>; onClose: () => void; children: React.ReactNode }) {
  const { busy, run } = useAction();
  return (
    <Drawer title={title} onClose={onClose} footer={<Btn type="submit" form="med" disabled={busy}>Добавить</Btn>}>
      <form
        id="med"
        className="grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if ((await run(onSubmit, "Добавлено")) !== undefined) onClose();
        }}
      >
        {children}
      </form>
    </Drawer>
  );
}

function HealthForm({ p, onClose }: { p: Doc<"patients">; onClose: () => void }) {
  const save = useMutation(api.patients.setHealth);
  const auto = useAutosave({ allergies: p.allergies ?? "", chronic: p.chronic ?? "", contraindications: p.contraindications ?? "" }, (f) => save({ id: p._id, ...f }));
  return (
    <Drawer title="Особенности здоровья" onClose={onClose} auto={auto}>
      {(Object.keys(HEALTH) as (keyof typeof HEALTH)[]).map((k) => (
        <Field key={k} label={HEALTH[k]}>
          <Area placeholder={HEALTH_HINT[k]} value={auto.draft[k]} onChange={(e) => auto.set({ [k]: e.target.value }, "pause")} />
        </Field>
      ))}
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

function NoteForm({ id, today, onClose }: { id: Id<"patients">; today: string; onClose: () => void }) {
  const [initial] = useState({ doctorId: "", date: today, complaints: "", diagnosis: "", conclusion: "" });
  const [f, set] = useState(initial);
  const add = useMutation(api.patients.addNote);
  return (
    <FormDrawer title="Запись в медкарту" onClose={onClose} onSubmit={() => add({ ...f, doctorId: optDoctor(f.doctorId), patientId: id })}>
      <DoctorAndDate value={f} onChange={(v) => set({ ...f, ...v })} />
      <Field label="Жалобы">
        <Area placeholder="Что беспокоит и как давно" value={f.complaints} onChange={(e) => set({ ...f, complaints: e.target.value })} />
      </Field>
      <Field label="Диагноз">
        <Input placeholder="Например, J06.9, ОРВИ" value={f.diagnosis} onChange={(e) => set({ ...f, diagnosis: e.target.value })} />
      </Field>
      <Field label="Заключение врача">
        <Area rows={5} placeholder="Результаты осмотра и рекомендации" value={f.conclusion} onChange={(e) => set({ ...f, conclusion: e.target.value })} />
      </Field>
    </FormDrawer>
  );
}

function PrescriptionForm({ id, today, onClose }: { id: Id<"patients">; today: string; onClose: () => void }) {
  const [initial] = useState({ doctorId: "", date: today, kind: "drug" as keyof typeof PRESCRIPTION, title: "", details: "" });
  const [f, set] = useState(initial);
  const add = useMutation(api.patients.addPrescription);
  return (
    <FormDrawer title="Новое назначение" onClose={onClose} onSubmit={() => add({ ...f, doctorId: optDoctor(f.doctorId), patientId: id })}>
      <DoctorAndDate value={f} onChange={(v) => set({ ...f, ...v })} />
      <Field label="Вид">
        <Select value={f.kind} onChange={(e) => set({ ...f, kind: e.target.value as typeof f.kind })}>
          <Options of={PRESCRIPTION} />
        </Select>
      </Field>
      <Field label="Назначение">
        <Input required placeholder={PRESCRIPTION_HINT[f.kind][0]} value={f.title} onChange={(e) => set({ ...f, title: e.target.value })} />
      </Field>
      <Field label="Как применять">
        <Area placeholder={PRESCRIPTION_HINT[f.kind][1]} value={f.details} onChange={(e) => set({ ...f, details: e.target.value })} />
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
        {next.length ? table(next) : <Empty title="Нет предстоящих записей" text="Записать пациента можно в расписании." />}
      </Card>
      <Card title="История визитов">{past.length ? table(past) : <Empty title="Визитов ещё не было" />}</Card>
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
          <div className="grid gap-3 lg:grid-cols-2">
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
          <Table head={["Дата и время", "Услуга и визит", "Врач", "Способ", "Сотрудник", ["Сумма", "right"]]} min={860}>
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
          <Empty title="Платежей пока нет" text="Оплата появится здесь сразу после фиксации в записи." />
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
      <div className="grid gap-4 xl:grid-cols-2">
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
