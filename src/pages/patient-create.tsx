import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { dateShort, phone } from "../lib/format";
import { useAction } from "../lib/hooks";
import { Actions, Btn, Note } from "../ui/ui";
import { emptyPerson, fromForm, PersonFields } from "./person-fields";

type Result = FunctionReturnType<typeof api.patients.create>;

/** Регистрация пациента с проверкой совпадений. Одна форма для расписания и реестра. */
export function PatientCreate({
  onDone,
  onCancel,
  email,
}: {
  onDone: (id: Id<"patients">) => void;
  onCancel: () => void;
  email?: boolean;
}) {
  const [form, set] = useState(emptyPerson);
  const [found, setFound] = useState<Result | null>(null);
  const create = useMutation(api.patients.create);
  const { busy, run } = useAction();
  const submit = async (force: boolean) => {
    const r = await run(() => create({ ...fromForm(form), force }));
    if (!r) return;
    if (r.id) onDone(r.id);
    else setFound(r);
  };
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();
        submit(false);
      }}
    >
      <PersonFields
        value={form}
        phoneRequired
        email={email}
        onChange={(f) => {
          set(f);
          setFound(null);
        }}
      />
      {found && (
        <Note tone="info">
          <p>
            {found.reason === "iin"
              ? "Пациент с таким ИИН уже есть. Выберите его карточку:"
              : "Этот телефон уже указан у другого пациента. Возможно, это он или член семьи:"}
          </p>
          <div className="mt-2 grid gap-1.5">
            {found.matches.map((m) => (
              <button
                key={m._id}
                type="button"
                onClick={() => onDone(m._id)}
                className="rounded-xl bg-white px-3 py-2 text-left hover:bg-navy-t"
              >
                <b className="block font-medium">{m.name}</b>
                <span className="text-[12.5px] text-mut">
                  {dateShort(m.birthDate)} · {phone(m.phone)}
                </span>
              </button>
            ))}
          </div>
          {found.reason === "phone" && (
            <Actions className="mt-2">
              <Btn sm disabled={busy} onClick={() => submit(true)}>
                Это другой человек, добавить
              </Btn>
            </Actions>
          )}
        </Note>
      )}
      <Actions className="pt-1">
        <Btn variant="soft" onClick={onCancel}>
          Отмена
        </Btn>
        <Btn type="submit" disabled={busy}>
          Добавить пациента
        </Btn>
      </Actions>
    </form>
  );
}
