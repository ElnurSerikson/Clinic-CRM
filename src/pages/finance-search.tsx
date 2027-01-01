import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { plain } from "../../convex/lib/text";
import { dateShort, money, phone } from "../lib/format";
import { SearchField } from "../ui/search-field";

export type Found = { _id: Id<"patients">; name: string };
export type FoundService = { _id: Id<"services">; name: string; price?: number };
type Props<T> = { value: T | null; onChange: (x: T | null) => void; optional?: boolean };

const usePatients = (text: string | null) => useQuery(api.patients.find, text === null ? "skip" : { text });

/** Пациент из всей базы. База большая, поэтому ищет по Enter. */
export const PatientSearch = ({ value, onChange, optional }: Props<Found>) => (
  <SearchField<FunctionReturnType<typeof api.patients.find>[number]>
    optional={optional}
    value={value}
    onChange={(p) => onChange(p && { _id: p._id, name: p.name })}
    useRows={usePatients}
    note={(p) => [dateShort(p.birthDate), phone(p.phone)].filter(Boolean).join(" · ")}
    placeholder="ФИО, телефон или ИИН"
    empty="Пациент не найден"
    find="Найти пациента"
    hint="Выберите пациента из списка"
    clear="Убрать пациента"
  />
);

/** Справочник короткий и уже загружен: подходящее видно сразу при вводе. Архивные и выключенные услуги не продают. */
function useServices(text: string | null) {
  const all = useQuery(api.services.list);
  if (text === null) return undefined;
  const words = plain(text).split(/\s+/);
  return all
    ?.filter((s) => s.active && !s.archived && words.every((w) => plain(`${s.name} ${s.category}`).includes(w)))
    .sort((a, b) => a.name.localeCompare(b.name, "ru"));
}

export const ServiceSearch = ({ value, onChange }: Props<FoundService>) => (
  <SearchField<FunctionReturnType<typeof api.services.list>[number]>
    live
    value={value}
    onChange={(s) => onChange(s && { _id: s._id, name: s.name, price: s.price })}
    useRows={useServices}
    note={(s) => `${money(s.price)} · ${s.category}`}
    placeholder="Название услуги"
    empty="Услуга не найдена"
    find="Найти услугу"
    hint="Выберите услугу из списка"
    clear="Убрать услугу"
  />
);
