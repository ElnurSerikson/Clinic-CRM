import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { ArchiveRestore, CalendarDays, CalendarPlus, ChartColumn, FileHeart, Paperclip, Plus, WalletCards } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useParams, useSearchParams } from "react-router";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { fullName } from "../../convex/lib/model";
import { clinicNow } from "../../convex/lib/schedule";
import { dateLong, dateShort, dateTime, METHOD, money, month, monthYear, plural, soonest, time, VISIT_TYPE } from "../lib/format";
import { useAutosave, type Autosave } from "../lib/autosave";
import { useAction, useMedia, useNow, useUpload } from "../lib/hooks";
import { Columns } from "../ui/chart";
import { DateInput } from "../ui/date-picker";
import { ExportBtn, stamp } from "../ui/export-btn";
import { Drawer } from "../ui/overlay";
import { SaveError, SaveStatus } from "../ui/save-status";
import { PageHead } from "../ui/toolbar";
import { Options, Select } from "../ui/select";
import { Area, Btn, Card, Cell, Empty, Field, Info, Input, Kpi, Loading, Note, Row, Table, Tabs, Tag, VisitTag, cx } from "../ui/ui";
import { AppointmentDrawer, PayForm, type Target } from "./appointment-drawer";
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
        ) : !visits ? (
          <Loading />
        ) : tab === "visits" ? (
          <Visits p={p} visits={visits} />
        ) : tab === "finance" ? (
          <Finance p={p} visits={visits} />
        ) : (
          <Analytics p={p} visits={visits} today={today} />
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
    <Btn sm icon={Plus} className="max-sm:px-3" onClick={() => set({ kind, id: "new" })}>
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

const baseName = (file: File | null) => file?.name.replace(/\.[^.]+$/, "") ?? "";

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
      onSubmit={async () => {
        // До загрузки файла: иначе он останется в хранилище без документа.
        if (!name.trim()) throw new ConvexError("Укажите название документа");
        return add({ patientId: id, name, kind, storageId: await upload(file!) });
      }}
    >
      <Field label="Файл" hint="До 20 МБ">
        <input
          type="file"
          required
          className="rounded-fld bg-soft p-3 file:mr-3 file:rounded-full file:bg-white file:px-4 file:py-2"
          onChange={(e) => {
            const x = e.target.files?.[0] ?? null;
            setFile(x);
            // Выбрали другой файл — название тоже меняем, если его не правили руками.
            if (x && (!name.trim() || name === baseName(file))) setName(baseName(x));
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

/** Строки визитов и платежей в одну линию и одной высоты. Остальное о строке — в дровере по нажатию. */
const LINE = "h-[52px] py-0 whitespace-nowrap";
/** Колонка услуги забирает свободную ширину. В тесноте название встаёт в две строки, высота строки та же. */
const FILL = cx(LINE, "w-full whitespace-normal leading-tight");

const initials = (name: string) => name.split(" ").map((w, i) => (i ? `${w[0]}.` : w)).join(" ");

/** Та же строка на телефоне. Текст одного размера и жирности, второстепенное отличается только цветом. */
const Line = ({ title, action, note, tag, right, onClick }: { title: string; action?: string; note: string; tag?: ReactNode; right: ReactNode; onClick?: () => void }) => (
  <li onClick={onClick} className={cx("rounded-in bg-soft px-3.5 py-2.5", onClick && "cursor-pointer transition hover:bg-navy-t")}>
    {onClick ? (
      <button type="button" className="flex w-full gap-3 text-left">
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {action && <span className="underline underline-offset-4">{action}</span>}
      </button>
    ) : (
      <p className="truncate">{title}</p>
    )}
    <div className="num flex min-h-6 items-center justify-between gap-3 whitespace-nowrap">
      <span className="flex min-w-0 items-center gap-2">
        <span className="truncate text-mut">{note}</span>
        {tag}
      </span>
      {right}
    </div>
  </li>
);

const statusText = (v: Visit) => (v.cancelled ? "Отменена" : { booked: "Записан", visited: "Посетил", noshow: "Не явился" }[v.status]);

function Visits({ p, visits }: { p: Patient; visits: Visit[] }) {
  const { date: today, minute } = useNow();
  const cards = !useMedia("(min-width: 768px)");
  const [target, setTarget] = useState<Target | null>(null);
  const set = (id: Id<"appointments">) => setTarget({ id });
  const isNext = (v: Visit) => !v.cancelled && v.status === "booked" && v.date >= today;
  const next = visits.filter(isNext).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  // С сервера визиты идут по дате, а внутри дня — в порядке создания: время досортировываем здесь.
  const past = visits.filter((v) => !isNext(v)).sort((a, b) => b.date.localeCompare(a.date) || b.start - a.start);
  const table = (rows: Visit[]) =>
    cards ? (
      <ul className="grid grid-cols-1 gap-2">
        {rows.map((v) => (
          <Line
            key={v._id}
            title={v.service}
            note={`${dateShort(v.date)}, ${time(v.start)}`}
            right={<VisitTag status={v.status} cancelled={v.cancelled} />}
            onClick={() => set(v._id)}
          />
        ))}
      </ul>
    ) : (
      <Table head={["Дата", "Статус", "Врач", "Услуга"]} min={0} tight>
        {rows.map((v) => (
          <Row key={v._id} onClick={() => set(v._id)}>
            <Cell className={cx(LINE, "num")}>
              <button type="button">
                {dateShort(v.date)}, {time(v.start)}
              </button>
            </Cell>
            <Cell className={LINE}>
              <VisitTag status={v.status} cancelled={v.cancelled} />
            </Cell>
            <Cell className={LINE}>
              <span className="@min-[900px]:hidden">{initials(v.doctor)}</span>
              <span className="hidden @min-[900px]:inline">{v.doctor}</span>
            </Cell>
            <Cell className={FILL}>
              <span className="line-clamp-2">{v.service}</span>
            </Cell>
          </Row>
        ))}
      </Table>
    );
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
        {next.length ? table(next) : <Empty title="Визитов нет" />}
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
        {past.length ? table(past) : <Empty title="Визитов нет" />}
      </Card>
      {target && <AppointmentDrawer target={target} onClose={() => setTarget(null)} />}
    </>
  );
}

/* ---------- Финансы ---------- */

/** История платежей. Сверху неоплаченные визиты: долг виден там же, где оплаты, и гасится из своей строки. */
function Finance({ p, visits }: { p: Patient; visits: Visit[] }) {
  /** Открытая строка: платёж или неоплаченный визит. */
  const [openId, setOpen] = useState<string | null>(null);
  const cards = !useMedia("(min-width: 768px)");
  const debts = visits.filter((v) => !v.cancelled && v.rendered && v.left > 0);
  const ops = visits
    .flatMap((v) => v.operations.map((o) => ({ ...o, visit: v })))
    .sort((a, b) => b.at - a.at);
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
            head={["Дата", "Операция", "Способ", "Сумма, ₸", "Долг, ₸", "Услуга", "Врач", "Сотрудник", "Комментарий"]}
            rows={[
              ...debts.map((v) => [stamp(v.date, v.start), "Долг", "", undefined, v.left, v.service, v.doctor]),
              ...ops.map((o) => {
                const at = clinicNow(o.at);
                const back = o.kind === "refund";
                return [stamp(at.date, at.minute), back ? "Возврат" : "Оплата", METHOD[o.method], back ? -o.amount : o.amount, undefined, o.visit.service, o.visit.doctor, o.staff, o.comment];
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
                title={o.visit.service}
                note={dateTime(o.at).split(", ")[0]}
                tag={<Tag tone="ok">{METHOD[o.method]}</Tag>}
                // «Возврат» словом рядом с датой и способом не помещается, хватает красной суммы с минусом.
                right={o.kind === "refund" ? <span className="text-red-h">{money(-o.amount)}</span> : money(o.amount)}
                onClick={() => setOpen(o._id)}
              />
            ))}
          </ul>
        ) : (
          <Table head={["Дата", "Способ", "Сумма", "Услуга"]} min={0} tight>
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
                  <span className="line-clamp-2">{o.visit.service}</span>
                </Cell>
              </Row>
            ))}
          </Table>
        )}
      </Card>
      {visit && (
        <Drawer title={op?.kind === "refund" ? "Возврат" : "Оплата"} onClose={() => setOpen(null)}>
          <dl className="grid grid-cols-2 gap-3">
            <Info label="Услуга">{visit.service}</Info>
            <Info label="Врач">{visit.doctor}</Info>
            <Info label="Визит">{visitAt(visit)}</Info>
            <Info label="Стоимость">{money(visit.price)}</Info>
            {op ? (
              <>
                <Info label={op.kind === "refund" ? "Дата возврата" : "Дата оплаты"}>{dateTime(op.at)}</Info>
                <Info label="Сумма">{sum(op)}</Info>
                <Info label="Способ">{METHOD[op.method]}</Info>
                <Info label="Сотрудник">{op.staff}</Info>
                {op.comment && (
                  <div className="col-span-2">
                    <Info label={op.kind === "refund" ? "Причина возврата" : "Комментарий"}>{op.comment}</Info>
                  </div>
                )}
              </>
            ) : (
              <>
                <Info label="Оплачено">{money(visit.paid)}</Info>
                <Info label="Долг">
                  <span className="text-red-h">{money(visit.left)}</span>
                </Info>
              </>
            )}
          </dl>
          {due && <PayForm key={due.left} id={due._id} left={due.left} />}
        </Drawer>
      )}
    </>
  );
}

/* ---------- Аналитика ---------- */

function Analytics({ p, visits, today }: { p: Patient; visits: Visit[]; today: string }) {
  const { stats } = p;
  const done = visits.filter((v) => !v.cancelled && v.status === "visited");
  const paidVisits = visits.filter((v) => v.paid > 0).length;
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(today.slice(0, 7) + "-01T00:00:00Z");
    d.setUTCMonth(d.getUTCMonth() - 5 + i);
    return d.toISOString().slice(0, 7);
  });
  const ops = visits.flatMap((v) => v.operations);
  const cards = !useMedia("(min-width: 768px)");
  /** Сумма — согласованная стоимость оказанных услуг, как в «Финансах», а не поступившие оплаты. */
  const byService = new Map<string, { name: string; count: number; sum: number }>();
  for (const v of visits.filter((v) => !v.cancelled && v.rendered)) {
    const s = byService.get(v.service) ?? { name: v.service, count: 0, sum: 0 };
    byService.set(v.service, { ...s, count: s.count + 1, sum: s.sum + v.price });
  }
  const services = [...byService.values()].sort((a, b) => b.count - a.count || b.sum - a.sum);
  const visitsBy = months.map((m) => done.filter((v) => v.date.startsWith(m)).length);
  const paidBy = months.map((m) =>
    ops.filter((o) => clinicNow(o.at).date.startsWith(m)).reduce((s, o) => s + (o.kind === "refund" ? -o.amount : o.amount), 0),
  );
  const byMonth = (title: string, values: number[], unit: string) => (
    <ExportBtn name={`${fullName(p)}, ${title}`} head={["Месяц", unit]} rows={values.some(Boolean) ? months.map((m, i) => [monthYear(m), values[i]]) : []} />
  );
  return (
    <>
      {/* Деньги и визиты двумя рядами на всю ширину, без пустого места в конце. */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Kpi label="Стоимость услуг">{money(stats.rendered)}</Kpi>
        <Kpi label="Оплачено">{money(stats.paid)}</Kpi>
        <Kpi label="Задолженность" bad={stats.debt > 0}>
          {money(stats.debt)}
        </Kpi>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Kpi label="Визиты">{done.length}</Kpi>
        <Kpi label="Средний чек">{money(paidVisits ? Math.round(stats.paid / paidVisits) : 0)}</Kpi>
      </div>
      <div className="grid gap-4 xl:@min-[700px]:grid-cols-2">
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
        action={<ExportBtn name={`${fullName(p)}, полученные услуги`} head={["Услуга", "Количество", "Сумма, ₸"]} rows={services.map((s) => [s.name, s.count, s.sum])} />}
      >
        {!services.length ? (
          <Empty title="Услуг нет" />
        ) : cards ? (
          <ul className="grid grid-cols-1 gap-2">
            {services.map((s) => (
              <Line key={s.name} title={s.name} note={plural(s.count, "раз", "раза", "раз")} right={money(s.sum)} />
            ))}
          </ul>
        ) : (
          <Table head={["Кол-во", "Сумма", "Услуга"]} min={0} tight>
            {services.map((s) => (
              <Row key={s.name}>
                <Cell className={cx(LINE, "num")}>{s.count}</Cell>
                <Cell className={cx(LINE, "num")}>{money(s.sum)}</Cell>
                <Cell className={FILL}>
                  <span className="line-clamp-2">{s.name}</span>
                </Cell>
              </Row>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
