import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { UserPlus } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { plural } from "../lib/format";
import { useAction, useLast, useNow } from "../lib/hooks";
import { DateInput } from "../ui/date-picker";
import { Drawer } from "../ui/overlay";
import { Chips, Filters, PageHead, SearchBox, Sort, sortBy, type SortOption } from "../ui/toolbar";
import { toast } from "../ui/toast";
import { Options, Select } from "../ui/select";
import { Avatar, Btn, Card, Empty, Field, Loading, Tag, Toggle } from "../ui/ui";
import { checkDoctor, DoctorFields, fromDoctor, toDoctor } from "./doctor-fields";
import { PersonFields } from "./person-fields";

type D = FunctionReturnType<typeof api.doctors.list>[number];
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

export function DoctorsPage() {
  const { date: today, minute } = useNow(15);
  const [q, setQ] = useState("");
  const [chip, setChip] = useState<keyof typeof CHIPS>("all");
  const [f, setF] = useState(NONE);
  const [sort, setSort] = useState<keyof typeof SORT>(SORT0);
  const [adding, setAdding] = useState(false);
  const navigate = useNavigate();
  const onDate = f.free === "date" && f.date ? f.date : undefined;
  const rows = useLast(useQuery(api.doctors.list, { today, minute, onDate }));
  const services = useQuery(api.services.list);

  const filtered = (rows ?? []).filter(
    (d) =>
      `${d.name} ${d.specialization}`.toLowerCase().includes(q.trim().toLowerCase()) &&
      (!f.spec || d.specialization === f.spec) &&
      (!f.service || d.serviceIds.includes(f.service)) &&
      (!f.free ||
        (f.free === "today" ? d.freeToday : f.free === "tomorrow" ? d.freeTomorrow : !onDate || d.freeOnDate)) &&
      (!f.status || (f.status === "on") === d.active),
  );
  const shown = sortBy(filtered.filter(inChip[chip]), SORT[sort]);
  const specs = [...new Set(rows?.map((d) => d.specialization))].sort((a, b) => a.localeCompare(b, "ru"));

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
                      {services?.map((x) => (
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
      {adding && <DoctorForm onClose={() => setAdding(false)} onCreated={(id) => navigate(`/doctors/${id}`)} />}
    </>
  );
}

function DoctorForm({ onClose, onCreated }: { onClose: () => void; onCreated: (id: Id<"doctors">) => void }) {
  const [f, setF] = useState(toDoctor());
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const save = useMutation(api.doctors.save);
  const { busy, run } = useAction();
  return (
    <Drawer
      title="Новый врач"
      onClose={onClose}
      footer={
        <Btn type="submit" form="doctor" disabled={busy}>
          Добавить врача
        </Btn>
      }
    >
      <form
        id="doctor"
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const problem = checkDoctor(f);
          if (problem) return toast(problem, "bad");
          const id = await run(() => save(fromDoctor(f)), "Врач добавлен");
          if (id) onCreated(id);
        }}
      >
        <PersonFields value={f.person} onChange={(person) => set({ person })} email wide="sm:col-span-2" />
        <DoctorFields value={f} set={set} wide="sm:col-span-2" hint="По нему считается стаж" />
        <div className="sm:col-span-2">
          <Toggle label="Врач активен" hint="Виден в расписании и доступен для новых записей" checked={f.active} onChange={(active) => set({ active })} />
        </div>
      </form>
    </Drawer>
  );
}
