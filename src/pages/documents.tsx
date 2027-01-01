import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { Plus } from "lucide-react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { clinicNow } from "../../convex/lib/schedule";
import { dateShort } from "../lib/format";
import { useAction, useUpload } from "../lib/hooks";
import { Drawer } from "../ui/overlay";
import { Options, Select } from "../ui/select";
import { toast } from "../ui/toast";
import { Btn, Card, Empty, Field, FileInput, Input, Loading, NoteRow } from "../ui/ui";

/** Вид документа. name — готовое название; без него название берём из имени файла. */
type Kinds<K extends string> = Record<K, { label: string; hint: string; name?: string }>;

const PATIENT: Kinds<"analysis" | "exam" | "image" | "other"> = {
  analysis: { label: "Анализ", hint: "Например, общий анализ крови" },
  exam: { label: "Обследование", hint: "Например, УЗИ почек" },
  image: { label: "Снимок", hint: "Например, рентген кисти" },
  other: { label: "Другое", hint: "Например, выписка из стационара" },
};
const DOCTOR: Kinds<"identity" | "diploma" | "certificate" | "other"> = {
  identity: { label: "Удостоверение личности", hint: "Например, удостоверение личности", name: "Удостоверение личности" },
  diploma: { label: "Диплом", hint: "Например, диплом о высшем образовании", name: "Диплом" },
  certificate: { label: "Сертификат", hint: "Например, сертификат по УЗИ", name: "Сертификат" },
  other: { label: "Другое", hint: "Например, трудовой договор" },
};

export function PatientDocuments({ id }: { id: Id<"patients"> }) {
  const rows = useQuery(api.documents.ofPatient, { patientId: id });
  const add = useMutation(api.documents.addToPatient);
  return <Documents kinds={PATIENT} rows={rows} onAdd={(x) => add({ patientId: id, ...x })} />;
}

export function DoctorDocuments({ id }: { id: Id<"doctors"> }) {
  const rows = useQuery(api.documents.ofDoctor, { doctorId: id });
  const add = useMutation(api.documents.addToDoctor);
  return <Documents kinds={DOCTOR} rows={rows} onAdd={(x) => add({ doctorId: id, ...x })} />;
}

type DocId = Id<"documents"> | Id<"doctorDocuments">;
type OnAdd<K> = (x: { kind: K; name: string; storageId: Id<"_storage"> }) => Promise<unknown>;

function Documents<K extends string>({
  kinds,
  rows,
  onAdd,
}: {
  kinds: Kinds<K>;
  rows?: { _id: DocId; _creationTime: number; name: string; kind: K; url: string | null }[];
  onAdd: OnAdd<K>;
}) {
  const [adding, setAdding] = useState(false);
  const remove = useMutation(api.documents.remove);
  const restore = useMutation(api.documents.restore);
  const { busy, run } = useAction();
  const drop = (id: DocId) =>
    run(async () => {
      await remove({ id });
      toast("Документ удалён", "ok", { label: "Отменить", onClick: () => void run(() => restore({ id })) });
    });
  return (
    <>
      <Card title="Документы" action={<Btn sm icon={Plus} className="max-sm:px-3" onClick={() => setAdding(true)}>Добавить</Btn>}>
        {!rows ? (
          <Loading rows={2} />
        ) : rows.length ? (
          <ul className="grid gap-2">
            {rows.map((x) => (
              <NoteRow key={x._id} title={x.name} href={x.url ?? undefined} removeLabel={`Удалить документ: ${x.name}`} disabled={busy} onRemove={() => drop(x._id)}>
                {x.name !== kinds[x.kind].label && `${kinds[x.kind].label} · `}
                {dateShort(clinicNow(x._creationTime).date)}
              </NoteRow>
            ))}
          </ul>
        ) : (
          <Empty title="Документов нет" />
        )}
      </Card>
      {adding && <DocumentForm kinds={kinds} onAdd={onAdd} onClose={() => setAdding(false)} />}
    </>
  );
}

const baseName = (file: File | null) => file?.name.replace(/\.[^.]+$/, "") ?? "";

function DocumentForm<K extends string>({ kinds, onAdd, onClose }: { kinds: Kinds<K>; onAdd: OnAdd<K>; onClose: () => void }) {
  const list = Object.keys(kinds) as K[];
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState<K>(list[0]);
  const named = (k: K, f: File | null) => kinds[k].name ?? baseName(f);
  const [name, setName] = useState(named(kind, file));
  const upload = useUpload();
  const { busy, run } = useAction();
  // Название, которое не правили руками, меняется вместе с видом и файлом.
  const change = (k: K, f: File | null) => {
    if (!name.trim() || name === named(kind, file)) setName(named(k, f));
    setKind(k);
    setFile(f);
  };
  return (
    <Drawer
      title="Новый документ"
      onClose={onClose}
      footer={
        <Btn type="submit" form="document" disabled={busy}>
          Добавить
        </Btn>
      }
    >
      <form
        id="document"
        className="grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await run(async () => {
            // До загрузки файла: иначе он останется в хранилище без документа.
            if (!name.trim()) throw new ConvexError("Укажите название документа");
            await onAdd({ kind, name, storageId: await upload(file!) });
            return true;
          });
          if (ok) onClose();
        }}
      >
        <Field label="Файл" hint="До 20 МБ">
          <FileInput required onChange={(e) => change(kind, e.target.files?.[0] ?? null)} />
        </Field>
        <Field label="Вид">
          <Select value={kind} onChange={(e) => change(e.target.value as K, file)}>
            <Options of={Object.fromEntries(list.map((k) => [k, kinds[k].label]))} />
          </Select>
        </Field>
        <Field label="Название">
          <Input required placeholder={kinds[kind].hint} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      </form>
    </Drawer>
  );
}
