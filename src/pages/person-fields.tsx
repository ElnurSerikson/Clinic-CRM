import type { ConvexError } from "convex/values";
import type { Doc } from "../../convex/_generated/dataModel";
import { cleanPerson } from "../../convex/lib/model";
import { SEX } from "../lib/format";
import { DateInput } from "../ui/date-picker";
import { Options, Select } from "../ui/select";
import { cx, Field, Input } from "../ui/ui";

export type PersonForm = {
  lastName: string;
  firstName: string;
  middleName: string;
  phone: string;
  birthDate: string;
  sex: "" | "m" | "f";
  iin: string;
  email: string;
};
export const emptyPerson: PersonForm = {
  lastName: "",
  firstName: "",
  middleName: "",
  phone: "",
  birthDate: "",
  sex: "",
  iin: "",
  email: "",
};
export const toForm = (p: Doc<"patients"> | Doc<"doctors">): PersonForm => ({
  lastName: p.lastName,
  firstName: p.firstName,
  middleName: p.middleName ?? "",
  phone: p.phone ?? "",
  birthDate: p.birthDate ?? "",
  sex: p.sex ?? "",
  iin: p.iin ?? "",
  email: p.email ?? "",
});
export const fromForm = (f: PersonForm) => ({ ...f, sex: f.sex || undefined });

/** Почему анкету нельзя сохранить. Правила те же, что на сервере. */
export function checkPerson(f: PersonForm, phoneRequired = false) {
  if (phoneRequired && !f.phone.trim()) return "Укажите телефон";
  if (f.email.trim() && !/^\S+@\S+\.\S+$/.test(f.email.trim())) return "Проверьте электронную почту";
  try {
    cleanPerson(f);
    return "";
  } catch (e) {
    return String((e as ConvexError<string>).data);
  }
}

/** Сначала личные данные, потом контакты. */
export function PersonFields({
  value: f,
  onChange,
  phoneRequired,
  email,
  pairs,
}: {
  value: PersonForm;
  onChange: (f: PersonForm) => void;
  phoneRequired?: boolean;
  email?: boolean;
  /** Короткие поля по два в ряд, на телефоне друг под другом: только в длинной форме врача. У пациента каждое поле с новой строки. */
  pairs?: boolean;
}) {
  const bind = (k: keyof PersonForm) => ({
    value: f[k],
    onChange: (e: { target: { value: string } }) => onChange({ ...f, [k]: e.target.value }),
  });
  return (
    <>
      <Field label="Фамилия">
        <Input required autoComplete="off" placeholder="Например, Ахметова" {...bind("lastName")} />
      </Field>
      <div className={cx("grid gap-3", pairs && "sm:grid-cols-2")}>
        <Field label="Имя">
          <Input required autoComplete="off" placeholder="Например, Айгерим" {...bind("firstName")} />
        </Field>
        <Field label="Отчество (при наличии)">
          <Input autoComplete="off" placeholder="Например, Сериковна" {...bind("middleName")} />
        </Field>
        <Field label="Дата рождения">
          <DateInput value={f.birthDate} onChange={(birthDate) => onChange({ ...f, birthDate })} />
        </Field>
        <Field label="Пол">
          <Select {...bind("sex")}>
            <option value="">Не указан</option>
            <Options of={SEX} />
          </Select>
        </Field>
        <Field label="ИИН">
          <Input
            inputMode="numeric"
            maxLength={12}
            placeholder="12 цифр из документа"
            autoComplete="off"
            value={f.iin}
            onChange={(e) => onChange({ ...f, iin: e.target.value.replace(/\D/g, "") })}
          />
        </Field>
        <Field label="Телефон">
          <Input type="tel" required={phoneRequired} placeholder="+7 700 000 00 00" autoComplete="off" {...bind("phone")} />
        </Field>
      </div>
      {email && (
        <Field label="Электронная почта">
          <Input type="email" autoComplete="off" placeholder="name@mail.kz" {...bind("email")} />
        </Field>
      )}
    </>
  );
}
