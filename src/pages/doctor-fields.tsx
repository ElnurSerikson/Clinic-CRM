import type { ReactNode } from "react";
import type { Doc } from "../../convex/_generated/dataModel";
import { DateInput } from "../ui/date-picker";
import { Field, Input } from "../ui/ui";
import { checkPerson, emptyPerson, fromForm, toForm } from "./person-fields";

export const toDoctor = (d?: Doc<"doctors">) => ({
  person: d ? toForm(d) : emptyPerson,
  specialization: d?.specialization ?? "",
  practiceSince: d?.practiceSince?.toString() ?? "",
  hiredAt: d?.hiredAt ?? "",
  active: d?.active ?? true,
});
export type DoctorDraft = ReturnType<typeof toDoctor>;

export const fromDoctor = (f: DoctorDraft) => ({
  ...fromForm(f.person),
  specialization: f.specialization,
  practiceSince: f.practiceSince ? Number(f.practiceSince) : undefined,
  hiredAt: f.hiredAt,
  active: f.active,
});

/** Почему врача нельзя сохранить. Правила те же, что на сервере. */
export function checkDoctor(f: DoctorDraft) {
  const year = Number(f.practiceSince);
  return (
    checkPerson(f.person) ||
    (!f.specialization.trim() ? "Укажите специализацию" : "") ||
    (f.practiceSince && !(year > 1940 && year <= new Date().getFullYear()) ? "Проверьте год начала практики" : "")
  );
}

/** Рабочие поля врача: в форме нового врача и в его карточке. */
export function DoctorFields({
  value: f,
  set,
  wide,
  children,
  hint,
}: {
  value: DoctorDraft;
  set: (p: Partial<DoctorDraft>, when?: "pause") => void;
  wide?: string;
  /** Поле после специализации. */
  children?: ReactNode;
  hint?: string;
}) {
  return (
    <>
      <Field label="Специализация" className={wide}>
        <Input required placeholder="Например, терапевт" value={f.specialization} onChange={(e) => set({ specialization: e.target.value }, "pause")} />
      </Field>
      {children}
      <Field label="Год начала практики" hint={hint}>
        <Input
          inputMode="numeric"
          maxLength={4}
          placeholder="Например, 2012"
          value={f.practiceSince}
          onChange={(e) => set({ practiceSince: e.target.value.replace(/\D/g, "") }, "pause")}
        />
      </Field>
      <Field label="Дата трудоустройства">
        <DateInput value={f.hiredAt} onChange={(hiredAt) => set({ hiredAt }, "pause")} />
      </Field>
    </>
  );
}
