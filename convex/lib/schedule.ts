/**
 * Чистая логика времени и рабочего графика. Используется и сервером, и интерфейсом.
 * Дата хранится строкой "YYYY-MM-DD", время — минутами от полуночи по времени клиники.
 */

/** Казахстан живёт в одном часовом поясе UTC+5. */
export const CLINIC_UTC_OFFSET_MIN = 300;
/** Минимальный промежуток, который считаем свободным окном. */
export const MIN_WINDOW = 30;

export type Interval = { start: number; end: number };
export type WorkDay = { day: number; start: number; end: number; breaks: Interval[] };
export type Exception = {
  dateFrom: string;
  dateTo: string;
  kind: "vacation" | "sick" | "dayoff" | "custom";
  start?: number;
  end?: number;
};

export function clinicNow(ts: number) {
  const d = new Date(ts + CLINIC_UTC_OFFSET_MIN * 60_000);
  return {
    date: d.toISOString().slice(0, 10),
    minute: d.getUTCHours() * 60 + d.getUTCMinutes(),
  };
}

/** Начало календарного дня клиники в миллисекундах UTC. */
export function dayStartTs(date: string) {
  return Date.parse(date + "T00:00:00Z") - CLINIC_UTC_OFFSET_MIN * 60_000;
}

export function addDays(date: string, n: number) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** То же число следующего месяца. Последний день месяца переходит в последний день. */
export function nextMonth(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  const days = (month: number) => new Date(Date.UTC(y, month, 0)).getUTCDate();
  const last = days(m + 1);
  return new Date(Date.UTC(y, m, d === days(m) ? last : Math.min(d, last))).toISOString().slice(0, 10);
}

export function isDate(s: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    !Number.isNaN(Date.parse(s + "T00:00:00Z")) &&
    addDays(s, 0) === s
  );
}

/** 1 — понедельник … 7 — воскресенье. */
export function weekday(date: string) {
  return new Date(date + "T00:00:00Z").getUTCDay() || 7;
}

export function subtract(base: Interval[], cut: Interval[]): Interval[] {
  let out = base;
  for (const c of cut) {
    out = out.flatMap((b) => {
      if (c.end <= b.start || c.start >= b.end) return [b];
      const parts: Interval[] = [];
      if (c.start > b.start) parts.push({ start: b.start, end: c.start });
      if (c.end < b.end) parts.push({ start: c.end, end: b.end });
      return parts;
    });
  }
  return out;
}

/** Рабочие интервалы врача на дату: график минус перерывы, с учётом исключений. */
export function workingIntervals(
  week: WorkDay[],
  exceptions: Exception[],
  date: string,
): Interval[] {
  const active = exceptions.filter((e) => e.dateFrom <= date && date <= e.dateTo);
  // Отсутствие важнее изменённых часов.
  if (active.some((e) => e.kind !== "custom")) return [];
  const day = week.find((d) => d.day === weekday(date));
  // Если изменённые часы пересекаются, действует последнее добавленное исключение.
  const custom = active.filter((e) => e.kind === "custom").at(-1);
  if (custom && custom.start !== undefined && custom.end !== undefined) {
    return subtract([{ start: custom.start, end: custom.end }], day?.breaks ?? []);
  }
  if (!day) return [];
  return subtract([{ start: day.start, end: day.end }], day.breaks);
}

export function fits(intervals: Interval[], slot: Interval) {
  return intervals.some((i) => i.start <= slot.start && slot.end <= i.end);
}

export function overlaps(a: Interval, b: Interval) {
  return a.start < b.end && b.start < a.end;
}

export function freeWindows(work: Interval[], busy: Interval[], from = 0): Interval[] {
  return subtract(work, [...busy, { start: 0, end: from }]).filter(
    (w) => w.end - w.start >= MIN_WINDOW,
  );
}

export function minutes(intervals: Interval[]) {
  return intervals.reduce((s, i) => s + i.end - i.start, 0);
}

/**
 * Момент операции, внесённой вручную: нужен для порядка в общей ленте, на экране только дата.
 * Время известно, если её внесли в тот же день.
 */
export function momentOf(r: { date: string; _creationTime: number }) {
  const start = dayStartTs(r.date);
  return r._creationTime >= start && r._creationTime < dayStartTs(addDays(r.date, 1)) ? r._creationTime : start;
}
