import { useConvex } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useSyncExternalStore } from "react";
import { api } from "../../convex/_generated/api";
import { useQuery } from "./hooks";

/**
 * Реестр пациентов в памяти вкладки. Вся таблица читается один раз, дальше сервер присылает только изменённых:
 * иначе каждая оплата и каждая буква в поиске заново читали бы всю базу.
 */
type Page = FunctionReturnType<typeof api.patients.list>;
export type PatientRow = Page["rows"][number];

/** Сколько изменений копим, прежде чем сдвинуть отметку: сдвиг стоит запроса, а без него растёт каждый следующий ответ. */
const MAX_TAIL = 30;

let rows: PatientRow[] | undefined;
let cursor = 0n;
let failed: unknown;
let loading = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function merge(page: Page) {
  if (!page.rows.length) return;
  // Место в списке сохраняется, новые встают в конец.
  const all = new Map(rows!.map((p) => [p._id, p]));
  for (const p of page.rows) all.set(p._id, p);
  rows = [...all.values()];
  if (page.rows.length > MAX_TAIL) cursor = page.cursor;
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Все пациенты вместе с архивом, от старых карточек к новым. undefined — ещё грузятся или не нужны (on === false). */
export function usePatients(on = true) {
  const convex = useConvex();
  const all = useSyncExternalStore(subscribe, () => rows);
  const error = useSyncExternalStore(subscribe, () => failed);
  const fresh = useQuery(api.patients.changed, on && all ? { after: cursor } : "skip");
  useEffect(() => {
    if (!on || rows || loading) return;
    loading = true;
    convex
      .query(api.patients.list, {})
      .then(
        (page) => {
          rows = page.rows;
          cursor = page.cursor;
        },
        (e) => {
          failed = e;
        },
      )
      .finally(() => {
        loading = false;
        emit();
      });
  }, [on, convex]);
  useEffect(() => {
    if (fresh) merge(fresh);
  }, [fresh]);
  // Как и у обычного запроса, ошибку покажет Boundary раздела.
  if (on && error && !all) throw error;
  return on ? all : undefined;
}
