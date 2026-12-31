import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Link2, UserPlus } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { useAutosave } from "../lib/autosave";
import { useAction, useStaff } from "../lib/hooks";
import { Drawer } from "../ui/overlay";
import { toast } from "../ui/toast";
import { PageHead, SearchBox } from "../ui/toolbar";
import { Avatar, Btn, Card, Cell, Empty, Field, Input, Loading, Note, Row, Segmented, Table, Tag } from "../ui/ui";

type Member = FunctionReturnType<typeof api.staff.list>[number];

const inviteLink = (id: Id<"staff">) => `${location.origin}/join/${id}`;
async function copyLink(id: Id<"staff">) {
  try {
    await navigator.clipboard.writeText(inviteLink(id));
    toast("Ссылка скопирована");
  } catch {
    toast("Не удалось скопировать. Откройте сотрудника и выделите ссылку вручную", "bad");
  }
}

/** Сотрудники клиники и приглашения. Клиника одна, вход свободный: ссылка только подсказывает, кто работает. */
export function SettingsPage() {
  const { list } = useStaff();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Id<"staff"> | "new" | null>(null);
  const text = q.trim().toLowerCase();
  const shown = list?.filter((s) => [s.name, s.role, s.email].some((x) => x?.toLowerCase().includes(text)));
  const member = list?.find((s) => s._id === open);
  return (
    <>
      <PageHead title="Настройки" bar={<SearchBox value={q} onChange={setQ} placeholder="Имя, должность или почта" />}>
        <Btn icon={UserPlus} onClick={() => setOpen("new")}>
          Пригласить
        </Btn>
      </PageHead>
      <Card title="Сотрудники">
        {!shown ? (
          <Loading rows={8} />
        ) : shown.length ? (
          <Table head={["Сотрудник", "Должность", "Почта", ["Приглашение", "right"]]}>
            {shown.map((s) => (
              <Row key={s._id} onClick={() => (s.doctorId ? navigate(`/doctors/${s.doctorId}`) : setOpen(s._id))}>
                <Cell>
                  <span className="flex items-center gap-3">
                    <Avatar name={s.name} src={s.photo} size="size-9 text-xs" />
                    <button type="button" className="min-h-8 text-left font-medium">
                      {s.name}
                    </button>
                  </span>
                </Cell>
                <Cell>{s.role}</Cell>
                <Cell>{s.email ?? "—"}</Cell>
                <Cell right>
                  <span className="inline-flex items-center gap-2">
                    {s.joinedAt && <Tag tone="ok">Принято</Tag>}
                    <Btn
                      sm
                      variant="white"
                      icon={Link2}
                      onClick={(e) => {
                        e.stopPropagation();
                        copyLink(s._id);
                      }}
                    >
                      Скопировать ссылку
                    </Btn>
                  </span>
                </Cell>
              </Row>
            ))}
          </Table>
        ) : (
          <Empty title={text ? "Никого не нашли" : "Сотрудников пока нет"} text={text ? "Измените запрос." : "Пригласите первого сотрудника: от его имени будут оформляться оплаты."} />
        )}
      </Card>
      {open === "new" && <Invite list={list ?? []} onClose={() => setOpen(null)} />}
      {member && <Edit s={member} onClose={() => setOpen(null)} />}
    </>
  );
}

const KIND = { doctor: "Врач", staff: "Сотрудник" };

function Invite({ list, onClose }: { list: Member[]; onClose: () => void }) {
  const [f, setF] = useState({ kind: "doctor" as keyof typeof KIND, lastName: "", firstName: "", middleName: "", role: "", email: "" });
  const [made, setMade] = useState<{ doctorId?: Id<"doctors">; staffId?: Id<"staff"> } | null>(null);
  const saveDoctor = useMutation(api.doctors.save);
  const saveStaff = useMutation(api.staff.save);
  const { busy, run } = useAction();
  const bind = (k: "lastName" | "firstName" | "middleName" | "role" | "email") => ({
    value: f[k],
    onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }),
  });
  if (made) {
    const s = list.find((x) => (made.staffId ? x._id === made.staffId : x.doctorId === made.doctorId));
    return (
      <Drawer title="Приглашение готово" onClose={onClose}>
        {s ? <Share s={s} /> : <Loading rows={2} />}
      </Drawer>
    );
  }
  const doctor = f.kind === "doctor";
  return (
    <Drawer
      title="Пригласить"
      sub="Вы получите ссылку, которую можно отправить в любом мессенджере"
      onClose={onClose}
      footer={
        <Btn type="submit" form="invite" disabled={busy}>
          Создать приглашение
        </Btn>
      }
    >
      <form
        id="invite"
        className="grid gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const { kind: _, role, ...person } = f;
          if (doctor) {
            const doctorId = await run(() => saveDoctor({ ...person, specialization: role, active: true }));
            if (doctorId) setMade({ doctorId });
          } else {
            const name = [f.lastName, f.firstName, f.middleName].map((x) => x.trim()).filter(Boolean).join(" ");
            const staffId = await run(() => saveStaff({ name, role, email: f.email }));
            if (staffId) setMade({ staffId });
          }
        }}
      >
        <Segmented label="Кого пригласить" options={KIND} value={f.kind} onChange={(kind) => setF({ ...f, kind, role: "" })} />
        <Field label="Фамилия">
          <Input required autoComplete="off" placeholder="Например, Ахметова" {...bind("lastName")} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Имя">
            <Input required autoComplete="off" placeholder="Например, Айгерим" {...bind("firstName")} />
          </Field>
          <Field label="Отчество (при наличии)">
            <Input autoComplete="off" placeholder="Например, Сериковна" {...bind("middleName")} />
          </Field>
        </div>
        <Field label={doctor ? "Специализация" : "Должность"}>
          <Input required autoComplete="off" placeholder={doctor ? "Например, терапевт" : "Например, администратор"} {...bind("role")} />
        </Field>
        <Field label="Электронная почта (необязательно)">
          <Input type="email" autoComplete="off" placeholder="name@mail.kz" {...bind("email")} />
        </Field>
        {doctor && <Note>Врач сразу появится в расписании с графиком пн–пт, 09:00–18:00. График и услуги можно изменить в его карточке.</Note>}
      </form>
    </Drawer>
  );
}

function Share({ s }: { s: Member }) {
  return (
    <div className="grid gap-3">
      <Field label={`Ссылка для входа: ${s.name}`} hint="Человек откроет её на своём устройстве и начнёт работать под своим именем">
        <Input readOnly value={inviteLink(s._id)} onFocus={(e) => e.target.select()} />
      </Field>
      <Btn icon={Link2} className="justify-self-end" onClick={() => copyLink(s._id)}>
        Скопировать ссылку
      </Btn>
    </div>
  );
}

function Edit({ s, onClose }: { s: Member; onClose: () => void }) {
  const save = useMutation(api.staff.save);
  const auto = useAutosave(
    { name: s.name, role: s.role, email: s.email ?? "" },
    (f) => save({ id: s._id, ...f }),
    (f) => (!f.name.trim() ? "Укажите имя" : !f.role.trim() ? "Укажите должность" : ""),
  );
  const { draft: f, set } = auto;
  return (
    <Drawer title="Сотрудник" onClose={onClose} auto={auto}>
      <Field label="Фамилия и имя">
        <Input placeholder="Например, Ахметова Айгерим" value={f.name} onChange={(e) => set({ name: e.target.value }, "pause")} />
      </Field>
      <Field label="Должность">
        <Input placeholder="Например, администратор" value={f.role} onChange={(e) => set({ role: e.target.value }, "pause")} />
      </Field>
      <Field label="Электронная почта (необязательно)">
        <Input type="email" placeholder="name@mail.kz" value={f.email} onChange={(e) => set({ email: e.target.value }, "pause")} />
      </Field>
      <Share s={s} />
    </Drawer>
  );
}
