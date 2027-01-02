import { useMutation, useQuery as useConvexQuery, type OptionalRestArgsOrSkip } from "convex/react";
import type { FunctionReference } from "convex/server";
import { ConvexError, convexToJson } from "convex/values";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { clinicNow } from "../../convex/lib/schedule";
import { toast } from "../ui/toast";

/** Через сколько свёрнутая вкладка перестаёт слушать сервер. */
const AWAY_MS = 60_000;
let away = false;
const onAway = new Set<() => void>();
if (typeof document !== "undefined") {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const set = (v: boolean) => {
    if (away === v) return;
    away = v;
    onAway.forEach((l) => l());
  };
  document.addEventListener("visibilitychange", () => {
    clearTimeout(timer);
    if (document.hidden) timer = setTimeout(() => set(true), AWAY_MS);
    else set(false);
  });
}

/**
 * Запрос с подпиской. Брать его отсюда, а не из convex/react: в свёрнутой вкладке подписка снимается,
 * иначе CRM, открытая весь день, тратит вызовы на экран, которого никто не видит.
 * На экране остаются прежние данные, при возвращении они обновляются без мигания.
 */
export function useQuery<Q extends FunctionReference<"query">>(query: Q, ...[args]: OptionalRestArgsOrSkip<Q>): Q["_returnType"] | undefined {
  const paused = useSyncExternalStore(
    (cb) => {
      onAway.add(cb);
      return () => onAway.delete(cb);
    },
    () => away,
  );
  const last = useRef<{ key: string; value: Q["_returnType"] } | null>(null);
  const call = useConvexQuery as (q: Q, a: unknown) => Q["_returnType"] | undefined;
  const value = call(query, paused ? "skip" : (args ?? {}));
  if (args === "skip") return undefined;
  const key = JSON.stringify(convexToJson(args ?? {}));
  if (value !== undefined) last.current = { key, value };
  return value !== undefined ? value : last.current?.key === key ? last.current.value : undefined;
}

/** Текущие дата и минута клиники; step — округление, чтобы не дёргать запросы каждую минуту. */
export function useNow(step = 1) {
  const read = () => {
    const n = clinicNow(Date.now());
    return `${n.date} ${Math.floor(n.minute / step) * step}`;
  };
  const [key, set] = useState(read);
  useEffect(() => {
    const t = setInterval(() => set(read()), 15_000);
    return () => clearInterval(t);
  });
  const [date, minute] = key.split(" ");
  return { date, minute: Number(minute) };
}

/** Карточка слева, вкладки справа. То же условие, что у варианта side в index.css. */
export const SIDE = "(min-width: 768px) and (min-height: 600px), (min-width: 1280px)";
/** Строкам визитов, платежей и пациентов хватает места на таблицу. Уже — карточки, как на телефоне. */
export const ROWS = "(min-width: 1024px)";

export function useMedia(q: string) {
  return useSyncExternalStore(
    (cb) => {
      const m = matchMedia(q);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => matchMedia(q).matches,
  );
}

/** Выполняет действие, показывает понятную ошибку сервера и состояние отправки. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  async function run<T>(fn: () => Promise<T>, done?: string): Promise<T | undefined> {
    setBusy(true);
    try {
      const r = await fn();
      if (done) toast(done);
      return r;
    } catch (e) {
      toast(
        e instanceof ConvexError ? String(e.data) : "Не удалось выполнить. Попробуйте ещё раз",
        "bad",
      );
      if (!(e instanceof ConvexError)) console.error(e);
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  return { busy, run };
}

/** Последнее загруженное значение: список не мигает при смене параметров запроса. */
export function useLast<T>(value: T | undefined) {
  const [last, set] = useState(value);
  if (value !== undefined && value !== last) set(value);
  return value ?? last;
}

const KEY = "crm.staff";
const OUT = "out";
const listeners = new Set<() => void>();

/**
 * Кто сейчас работает в системе. Вход пока свободный: выбор хранится на устройстве,
 * его задаёт ссылка-приглашение или экран «Кто работает?».
 */
export function useStaff() {
  const list = useQuery(api.staff.list);
  const saved = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => localStorage.getItem(KEY),
  );
  const signedOut = saved === OUT;
  const current = signedOut
    ? undefined
    : (list?.find((s) => s._id === saved) ?? list?.find((s) => s.role === "Администратор") ?? list?.[0]);
  const save = (value: string) => {
    localStorage.setItem(KEY, value);
    listeners.forEach((l) => l());
  };
  return {
    list,
    current,
    signedOut,
    select: (id: Id<"staff">) => save(id),
    signOut: () => save(OUT),
  };
}

export function useUpload() {
  const url = useMutation(api.files.uploadUrl);
  return async (file: Blob) => {
    if (file.size > 20 * 1024 * 1024) throw new ConvexError("Файл больше 20 МБ");
    const r = await fetch(await url(), {
      method: "POST",
      headers: { "Content-Type": file.type || "application/octet-stream" },
      body: file,
    });
    if (!r.ok) throw new ConvexError("Не удалось загрузить файл");
    return ((await r.json()) as { storageId: Id<"_storage"> }).storageId;
  };
}
