import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { UserPlus } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { api } from "../../convex/_generated/api";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import { plural } from "../lib/format";
import { useAutosave } from "../lib/autosave";
import { useAction, useLast, useNow } from "../lib/hooks";
import { DateInput } from "../ui/date-picker";
import { Drawer } from "../ui/overlay";
import { BookingsDialog } from "./bookings-dialog";
import { Picker } from "../ui/picker";
import { Chips, Filters, PageHead, SearchBox, Sort, sortBy, type SortState } from "../ui/toolbar";
import { Options, Select } from "../ui/select";
import { Avatar, Btn, Card, Empty, Field, Input, Loading, Tag, Toggle } from "../ui/ui";
import { checkPerson, emptyPerson, fromForm, PersonFields, toForm } from "./person-fields";

type D = FunctionReturnType<typeof api.doctors.list>[number];
const CHIPS = { all: "Все врачи", today: "Работают сегодня", free: "Есть свободные окна", inactive: "Неактивные" };
const inChip: Record<keyof typeof CHIPS, (d: D) => boolean> = {
  all: () => true,
  today: (d) => d.worksToday,
  free: (d) => d.freeToday,
  inactive: (d) => !d.active,
};
const SORT = {
  name: ["ФИО", "А–Я", "Я–А"],
  next: ["Ближайшее свободное окно", "От ближайшего к позднему", null],
  load: ["Загруженность за 30 дней", "Меньше → больше", "Больше → меньше"],
  exp: ["Стаж", "Меньше → больше", "Больше → меньше"],
  revenue: ["Выручка за 30 дней", "Меньше → больше", "Больше → меньше"],
} satisfies Record<string, [string, string, string | null]>;
const NONE = { spec: "", service: "" as Id<"services"> | "", free: "", date: "", status: "" };

export function DoctorsPage() {
  const { date: today, minute } = useNow(15);
  const year = Number(today.slice(0, 4));
  const [q, setQ] = useState("");
  const [chip, setChip] = useState<keyof typeof CHIPS>("all");
  const [f, setF] = useState(NONE);
  const [sort, setSort] = useState<SortState<keyof typeof SORT>>({ key: "name", desc: false });
  const [adding, setAdding] = useState(false);
  const navigate = useNavigate();
  const set = (p: Partial<typeof NONE>) => setF((x) => ({ ...x, ...p }));
  const onDate = f.free === "date" && f.date ? f.date : undefined;
  const rows = useLast(useQuery(api.doctors.list, { today, minute, onDate }));
  const services = useQuery(api.services.list);

  const sortValue: Record<keyof typeof SORT, (d: D) => string | number | undefined> = {
    name: (d) => d.name,
    next: (d) => d.next && `${d.next.date} ${String(d.next.start).padStart(4, "0")}`,
    load: (d) => d.load,
    exp: (d) => d.practiceSince && year - d.practiceSince,
    revenue: (d) => d.revenue,
  } as Record<keyof typeof SORT, (d: D) => string | number | undefined>;
  const filtered = (rows ?? []).filter(
    (d) =>
      `${d.name} ${d.specialization}`.toLowerCase().includes(q.trim().toLowerCase()) &&
      (!f.spec || d.specialization === f.spec) &&
      (!f.service || d.serviceIds.includes(f.service)) &&
      (!f.free ||
        (f.free === "today" ? d.freeToday : f.free === "tomorrow" ? d.freeTomorrow : !onDate || d.freeOnDate)) &&
      (!f.status || (f.status === "on") === d.active),
  );
  const shown = sortBy(filtered.filter(inChip[chip]), sortValue[sort.key], sort.desc);
  const specs = [...new Set(rows?.map((d) => d.specialization))].sort((a, b) => a.localeCompare(b, "ru"));

  return (
    <>
      <PageHead
        title="Врачи"
        bar={
          <>
            <SearchBox value={q} onChange={setQ} placeholder="ФИО или специализация" />
            <Filters count={[f.spec, f.service, f.free, f.status].filter(Boolean).length} onReset={() => setF(NONE)}>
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
              <div className="grid gap-1.5">
                <span className="text-[13px] text-tx2">Услуга</span>
                <Picker
                  single
                  placeholder="Найти услугу"
                  items={(services ?? []).map((s) => ({ id: s._id, label: s.name }))}
                  selected={f.service ? [f.service] : []}
                  onToggle={(id, on) => set({ service: on ? id : "" })}
                />
              </div>
            </Filters>
            <Sort labels={SORT} value={sort} onChange={setSort} />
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
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-4">
          {shown.map((d) => (
            <li key={d._id}>
              <Link to={`/doctors/${d._id}`} className="group grid h-full content-start justify-items-center gap-3 rounded-card bg-white p-5 text-center transition hover:bg-navy-t">
                <Avatar name={d.name} src={d.photo} size="size-20 text-xl" />
                <span>
                  <b className="block text-[17px] leading-snug font-medium">{d.name}</b>
                  <span className="text-mut">{d.specialization}</span>
                </span>
                <span className="flex flex-wrap justify-center gap-1.5">
                  <Tag tone="soft">{plural(d.serviceIds.length, "услуга", "услуги", "услуг")}</Tag>
                  <Tag tone={d.active ? "ok" : "soft"}>{d.active ? "Активен" : "Неактивен"}</Tag>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Card>
          <Empty title={rows.length ? "Врачей не нашли" : "Врачей пока нет"} text={rows.length ? "Измените запрос или сбросьте фильтры." : "Добавьте первого врача, чтобы открыть расписание."}>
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
      {adding && <DoctorForm onClose={() => setAdding(false)} onCreated={(id) => navigate(`/doctors/${id}`)} />}
    </>
  );
}

export function DoctorForm({ doctor, onClose, onCreated }: { doctor?: Doc<"doctors">; onClose: () => void; onCreated?: (id: Id<"doctors">) => void }) {
  const [initial] = useState(() => ({
    person: doctor ? toForm(doctor) : emptyPerson,
    specialization: doctor?.specialization ?? "",
    practiceSince: doctor?.practiceSince?.toString() ?? "",
    hiredAt: doctor?.hiredAt ?? "",
    active: doctor?.active ?? true,
  }));
  const save = useMutation(api.doctors.save);
  const { busy, run } = useAction();
  const booked = useQuery(api.doctors.upcoming, doctor ? { id: doctor._id } : "skip");
  const [asking, ask] = useState(false);
  const send = (f: typeof initial) =>
    save({
      id: doctor?._id,
      ...fromForm(f.person),
      specialization: f.specialization,
      practiceSince: f.practiceSince ? Number(f.practiceSince) : undefined,
      hiredAt: f.hiredAt,
      active: f.active,
    });
  const auto = useAutosave(initial, doctor ? send : null, (f) => {
    const year = Number(f.practiceSince);
    return (
      checkPerson(f.person) ||
      (!f.specialization.trim() ? "Укажите специализацию" : "") ||
      (f.practiceSince && !(year > 1940 && year <= new Date().getFullYear()) ? "Проверьте год начала практики" : "")
    );
  });
  const { draft: f, set } = auto;
  return (
    <Drawer
      title={doctor ? "Анкета врача" : "Новый врач"}
      onClose={onClose}
      auto={auto}
      filled={!doctor && f !== initial}
      footer={
        doctor ? undefined : (
          <Btn type="submit" form="doctor" disabled={busy}>
            Добавить врача
          </Btn>
        )
      }
    >
      <form
        id="doctor"
        className="grid gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (doctor) return void auto.flush();
          const id = await run(() => send(f), "Врач добавлен");
          if (id) onCreated?.(id);
        }}
      >
        <PersonFields value={f.person} onChange={(person) => set({ person }, "pause")} email />
        <Field label="Специализация">
          <Input required value={f.specialization} onChange={(e) => set({ specialization: e.target.value }, "pause")} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Год начала практики" hint="По нему считается стаж">
            <Input type="number" min={1941} placeholder="Например, 2012" value={f.practiceSince} onChange={(e) => set({ practiceSince: e.target.value }, "pause")} />
          </Field>
          <Field label="Дата трудоустройства">
            <DateInput value={f.hiredAt} onChange={(hiredAt) => set({ hiredAt })} />
          </Field>
        </div>
        <Toggle label="Врач активен" hint="Виден в расписании и доступен для новых записей. Если выключить, созданные записи останутся в карточке врача" checked={f.active} disabled={!!doctor && !booked} onChange={(active) => (!active && booked?.length ? ask(true) : set({ active }))} />
      </form>
      {asking && !!booked?.length && (
        <BookingsDialog
          title="К врачу записаны пациенты"
          text={`${plural(booked.length, "ожидаемая запись", "ожидаемые записи", "ожидаемых записей")}. Если выключить врача, они пропадут из общего расписания, но не отменятся. Перенести или отменить их можно в карточке врача.`}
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
    </Drawer>
  );
}
