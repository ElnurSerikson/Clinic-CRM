import { useQuery } from "convex/react";
import { FileHeart, Search, UserPlus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { dateShort, phone, plural, SEX } from "../lib/format";
import { useLast } from "../lib/hooks";
import { Avatar, Btn, Info, Input } from "../ui/ui";
import { PatientCreate } from "./patient-create";

/** Блок «Пациент» дровера: поиск → регистрация → выбранный пациент. */
export function PatientBlock({
  value,
  onChange,
  locked,
}: {
  value: Id<"patients"> | null;
  onChange: (id: Id<"patients"> | null) => void;
  locked?: boolean;
}) {
  const [mode, setMode] = useState<"search" | "create">("search");
  const [text, setText] = useState("");
  const chosen = useQuery(api.patients.getBrief, value ? { id: value } : "skip");
  const results = useLast(useQuery(api.patients.search, value ? "skip" : { text }));

  if (value)
    return (
      <div className="grid gap-3 rounded-in bg-navy-t p-4">
        {chosen ? (
          <div className="grid animate-[shade-in_.25s_ease-out] gap-3">
            <div className="flex items-center gap-3">
              <Avatar name={chosen.name} src={chosen.photo} size="size-10 text-[13px] [&>*]:bg-white" />
              <div className="min-w-0 flex-1">
                <b className="font-medium">{chosen.name}</b>
                <p className="text-[12.5px] text-mut">
                  {chosen.visits ? plural(chosen.visits, "посещение", "посещения", "посещений") : "Посещений ещё не было"}
                </p>
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
              <Info label="Дата рождения">{dateShort(chosen.birthDate)}</Info>
              <Info label="Пол">{chosen.sex && SEX[chosen.sex]}</Info>
              <Info label="Телефон">{phone(chosen.phone)}</Info>
              <Info label="ИИН">{chosen.iin}</Info>
            </dl>
            <div className="flex flex-wrap gap-2">
              <Link
                to={`/patients/${value}`}
                target="_blank"
                className="inline-flex h-9 items-center gap-2 rounded-full bg-white px-4 text-[13px] font-medium hover:bg-soft"
              >
                <FileHeart className="size-[17px]" />
                Медкарта
              </Link>
              {!locked && (
                <Btn sm variant="white" onClick={() => onChange(null)}>
                  Выбрать другого
                </Btn>
              )}
            </div>
          </div>
        ) : (
          // Высота как у заполненной карточки, чтобы поля ниже не прыгали.
          <div className="h-[189px]" />
        )}
      </div>
    );

  if (mode === "create")
    return (
      <div className="rounded-in p-4 shadow-[inset_0_0_0_1px_var(--color-line-2)]">
        <h3 className="mb-3 text-[15px]">Новый пациент</h3>
        <PatientCreate
          onDone={(id) => {
            setMode("search");
            onChange(id);
          }}
          onCancel={() => setMode("search")}
        />
      </div>
    );

  const typed = text.trim() !== "";
  return (
    <div className="grid gap-2">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2" />
        <Input
          aria-label="Поиск пациента"
          placeholder="ФИО, телефон или ИИН"
          className="pl-11"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </div>
      {typed && results?.map((p) => (
        <button
          key={p._id}
          type="button"
          onClick={() => onChange(p._id)}
          className="group flex items-center gap-3 rounded-in bg-soft px-3 py-2 text-left hover:bg-navy-t"
        >
          <Avatar name={p.name} src={p.photo} />
          <span className="min-w-0">
            <b className="block font-medium">{p.name}</b>
            <span className="num block text-[12.5px] text-mut">
              {dateShort(p.birthDate)} · {phone(p.phone)} · ИИН {p.iin ?? "—"}
            </span>
          </span>
        </button>
      ))}
      {typed && results?.length === 0 && <p className="px-1 text-mut">Пациент не найден</p>}
      <Btn sm variant="soft" icon={UserPlus} className="justify-self-start" onClick={() => setMode("create")}>
        Создать нового пациента
      </Btn>
    </div>
  );
}
