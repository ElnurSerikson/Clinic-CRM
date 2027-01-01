import type { ConvexError } from "convex/values";
import type { Doc } from "../../convex/_generated/dataModel";
import { cleanPerson } from "../../convex/lib/model";
import { phone, SEX } from "../lib/format";
import { DateInput } from "../ui/date-picker";
import { Options, Select } from "../ui/select";
import { Field, Input } from "../ui/ui";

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
  phone: p.phone ? phone(p.phone) : "",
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

type Part = { value: PersonForm; onChange: (f: PersonForm) => void };
const bind = ({ value: f, onChange }: Part, k: keyof PersonForm) => ({
  value: f[k],
  onChange: (e: { target: { value: string } }) => onChange({ ...f, [k]: e.target.value }),
});

export const NameFields = ({ wide, ...p }: Part & { wide?: string }) => (
  <>
    <Field label="Фамилия" className={wide}>
      <Input required autoComplete="off" placeholder="Например, Ахметова" {...bind(p, "lastName")} />
    </Field>
    <Field label="Имя">
      <Input required autoComplete="off" placeholder="Например, Айгерим" {...bind(p, "firstName")} />
    </Field>
    <Field label="Отчество (при наличии)">
      <Input autoComplete="off" placeholder="Например, Сериковна" {...bind(p, "middleName")} />
    </Field>
  </>
);

export const BirthField = (p: Part) => (
  <Field label="Дата рождения">
    <DateInput value={p.value.birthDate} onChange={(birthDate) => p.onChange({ ...p.value, birthDate })} />
  </Field>
);

export const SexField = (p: Part) => (
  <Field label="Пол">
    <Select {...bind(p, "sex")}>
      <option value="">Не указан</option>
      <Options of={SEX} />
    </Select>
  </Field>
);

export const IinField = (p: Part) => (
  <Field label="ИИН">
    <Input
      inputMode="numeric"
      maxLength={12}
      placeholder="12 цифр"
      autoComplete="off"
      value={p.value.iin}
      onChange={(e) => p.onChange({ ...p.value, iin: e.target.value.replace(/\D/g, "") })}
    />
  </Field>
);

export const ContactFields = ({
  phoneRequired,
  email = true,
  wide,
  ...p
}: Part & { phoneRequired?: boolean; email?: boolean; wide?: string }) => (
  <>
    <Field label="Телефон">
      <Input type="tel" required={phoneRequired} placeholder="+7 700 000 00 00" autoComplete="off" {...bind(p, "phone")} />
    </Field>
    {email && (
      <Field label="Электронная почта" className={wide}>
        <Input type="email" autoComplete="off" placeholder="name@mail.kz" {...bind(p, "email")} />
      </Field>
    )}
  </>
);

/** Все поля подряд, для форм создания: сначала личные данные, потом контакты. */
export const PersonFields = ({
  phoneRequired,
  email = false,
  wide,
  ...p
}: Part & {
  phoneRequired?: boolean;
  email?: boolean;
  /** Класс длинных полей (фамилия, почта), когда форма в две колонки. Сетку задаёт тот, кто ставит поля. */
  wide?: string;
}) => (
  <>
    <NameFields {...p} wide={wide} />
    <BirthField {...p} />
    <SexField {...p} />
    <IinField {...p} />
    <ContactFields {...p} phoneRequired={phoneRequired} email={email} wide={wide} />
  </>
);
