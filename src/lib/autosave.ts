import { ConvexError } from "convex/values";
import { useEffect, useRef, useState } from "react";
import { toast } from "../ui/toast";

/** Когда сохранять: сразу (списки, переключатели), после паузы (текст) или при уходе из поля (деньги). */
type When = "now" | "pause" | "blur";
export type SaveState = { status: "idle" | "saving" | "saved" | "error"; error: string };
export type Autosave = SaveState & { flush: () => Promise<boolean>; reset: () => void };

const trim = (_: string, v: unknown) => (typeof v === "string" ? v.trim() : v);
const same = (a: unknown, b: unknown) => JSON.stringify(a, trim) === JSON.stringify(b, trim);

/**
 * Форма без кнопки «Сохранить». Правка уходит на сервер сама; что не успело — при закрытии дровера.
 *
 * - save === null — новая запись: форма просто хранит черновик, создаёт её кнопка.
 * - check — почему сохранять нельзя, или пустая строка. С ошибкой черновик остаётся, на сервер не уходит.
 * - Отказ сервера показывает дровер; правку можно исправить или вернуть как было (reset).
 */
export function useAutosave<T extends object>(value: T, save: ((v: T) => Promise<unknown>) | null, check?: (v: T) => string) {
  const [draft, setDraft] = useState(value);
  const [state, setState] = useState<SaveState>({ status: "idle", error: "" });
  const r = useRef({
    draft: value,
    saved: value,
    dirty: false,
    error: "",
    /** Черновик, который сервер уже отклонил: повторять его без правок нет смысла. */
    refused: null as T | null,
    timer: undefined as ReturnType<typeof setTimeout> | undefined,
    queue: Promise.resolve(true),
    save,
    check,
  }).current;
  r.save = save;
  r.check = check;

  const show = (status: SaveState["status"], error = "") => {
    r.error = error;
    setState((s) => (s.status === status && s.error === error ? s : { status, error }));
  };

  const step = async (quiet: boolean) => {
    if (!r.save || !r.dirty) return true;
    const next = r.draft;
    if (same(next, r.saved)) {
      r.dirty = false;
      show("idle");
      return true;
    }
    const problem = r.check?.(next);
    if (problem) {
      // Пока человек ещё печатает, не ругаемся: скажем, когда он уйдёт из поля.
      if (!quiet) show("error", problem);
      return false;
    }
    if (r.refused === next) return false;
    show("saving");
    try {
      await r.save(next);
      r.saved = next;
      r.dirty = !same(r.draft, next);
      show("saved");
      return true;
    } catch (e) {
      if (e instanceof ConvexError) r.refused = next;
      else console.error(e);
      show("error", e instanceof ConvexError ? String(e.data) : "Нет связи с сервером. Попробуйте ещё раз");
      return false;
    }
  };
  // Сохранения идут строго по очереди: старое не перезапишет новое.
  const run = (quiet = false) => {
    clearTimeout(r.timer);
    return (r.queue = r.queue.then(() => step(quiet)));
  };

  const set = (p: Partial<T>, when: When = "now") => {
    r.draft = { ...r.draft, ...p };
    r.dirty = true;
    setDraft(r.draft);
    if (!r.save) return;
    clearTimeout(r.timer);
    if (when === "now") run();
    else if (when === "pause") r.timer = setTimeout(() => run(true), 800);
  };
  const reset = () => {
    clearTimeout(r.timer);
    r.draft = r.saved;
    r.dirty = false;
    setDraft(r.saved);
    show("idle");
  };

  // Данные изменились на сервере: берём их, если здесь ничего не правят.
  const key = JSON.stringify(value);
  useEffect(() => {
    r.saved = value;
    if (r.dirty || same(r.draft, value)) return;
    r.draft = value;
    setDraft(value);
  }, [key]);

  useEffect(() => {
    if (state.status !== "saved") return;
    const t = setTimeout(() => show("idle"), 2500);
    return () => clearTimeout(t);
  }, [state]);

  useEffect(() => {
    const hide = () => document.hidden && void run(true);
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      if (r.save && r.dirty) run().then((ok) => ok || toast(`Последняя правка не сохранена. ${r.error}`, "bad"));
    };
  }, []);

  return { ...state, draft, set, reset, flush: () => run() };
}
