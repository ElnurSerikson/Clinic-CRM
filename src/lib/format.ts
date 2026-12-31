import { clinicNow, isDate } from "../../convex/lib/schedule";

const nf = new Intl.NumberFormat("ru-RU");
export const num = (n: number) => nf.format(n);
export const money = (n: number) => `${n < 0 ? "−" : ""}${nf.format(Math.abs(n))} ₸`;

const utc = (o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("ru-RU", { timeZone: "UTC", ...o });
const full = utc({ day: "numeric", month: "long", year: "numeric" });
const short = utc({ day: "numeric", month: "short", year: "numeric" });
const dayHead = utc({ weekday: "long", day: "numeric", month: "long" });
const dayTiny = utc({ weekday: "short", day: "numeric", month: "short" });
const monthName = utc({ month: "short" });
const monthFull = utc({ month: "long", year: "numeric" });
const parse = (d: string) => new Date((d.length === 7 ? d + "-01" : d) + "T00:00:00Z");
const tidy = (s: string) => s.replace(/\s?г\.$/, "");

export const dateLong = (d?: string) => (d ? tidy(full.format(parse(d))) : "—");
export const dateShort = (d?: string) => (d ? tidy(short.format(parse(d))) : "—");
export const dateHead = (d: string) => cap(dayHead.format(parse(d)));
export const dateTiny = (d: string) => cap(dayTiny.format(parse(d)));
export const month = (d: string) => cap(monthName.format(parse(d)).replace(".", ""));
export const monthYear = (d: string) => cap(tidy(monthFull.format(parse(d))));
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const time = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** Время новой записи на сегодня: ближайшие полчаса, а рано утром и поздно вечером — обычные 09:00. */
export const soonest = (minute: number) => {
  const next = Math.ceil(minute / 30) * 30;
  return next > 540 && next < 1200 ? next : undefined;
};
export const parseTime = (s: string) => {
  const [h, m] = s.split(":").map(Number);
  return h * 60 + m;
};
/** Время из поля ввода: минуты от начала дня с шагом 5 или null. */
export const readTime = (s: string) => (/^([01]?\d|2[0-3]):[0-5][05]$/.test(s) ? parseTime(s) : null);
/** Ставит двоеточие, пока время набирают; prev — что было в поле до нажатия. */
export function maskTime(s: string, prev: string) {
  const t = s.replace(/[^\d:]/g, "");
  const [h, ...rest] = t.includes(":") ? t.split(":") : [t.slice(0, 2), t.slice(2)];
  const m = rest.join("").slice(0, 2);
  if (t.includes(":") || m) return `${h.slice(0, 2)}:${m}`;
  if (prev.startsWith(s)) return h; // стирают с конца
  return h.length === 2 ? `${h}:` : /^[3-9]$/.test(h) ? `0${h}:` : h;
}
export const dateTime = (ts: number) => {
  const n = clinicNow(ts);
  return `${dateShort(n.date)}, ${time(n.minute)}`;
};

export function duration(min: number) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return [h && `${h} ч`, m && `${m} мин`].filter(Boolean).join(" ");
}

export function plural(n: number, one: string, few: string, many: string) {
  const a = n % 100;
  const b = n % 10;
  const word =
    a > 10 && a < 20 ? many : b === 1 ? one : b > 1 && b < 5 ? few : many;
  return `${num(n)} ${word}`;
}
export const years = (n: number) => plural(n, "год", "года", "лет");

export function age(birth: string | undefined, today: string) {
  if (!birth) return undefined;
  const y = Number(today.slice(0, 4)) - Number(birth.slice(0, 4));
  return today.slice(5) < birth.slice(5) ? y - 1 : y;
}

export function phone(p?: string) {
  if (!p) return "—";
  const d = p.replace(/\D/g, "").replace(/^8(?=\d{10}$)/, "7");
  const m = d.match(/^7(\d{3})(\d{3})(\d{2})(\d{2})$/);
  return m ? `+7 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : p;
}

export const VISIT_TYPE = {
  primary: "Первичный приём",
  repeat: "Повторный приём",
  procedure: "Процедура",
  surgery: "Операция",
} as const;
export const STATUS = { booked: "Записан", visited: "Посетил", noshow: "Не явился" } as const;
export const METHOD = { cash: "Наличные", card: "Карта", qr: "QR" } as const;
export const OUT_METHOD = { ...METHOD, transfer: "Перевод" } as const;
export const SEX = { m: "Мужской", f: "Женский" } as const;
export const EXCEPTION = {
  vacation: "Отпуск",
  sick: "Больничный",
  dayoff: "Выходной",
  custom: "Другие часы",
} as const;

/** YYYY-MM-DD → ДД.ММ.ГГГГ для поля ввода. */
export const dateText = (d: string) => d.split("-").reverse().join(".");
/** ДД.ММ.ГГГГ → YYYY-MM-DD; пустая строка, если дата не дописана или такой нет. */
export function parseDate(s: string) {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s);
  if (!m) return "";
  const iso = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return isDate(iso) && iso >= "1900" ? iso : "";
}
/** Расставляет точки, пока дату набирают подряд; при правке в середине и стирании ничего не добавляет. */
export function maskDate(next: string, prev: string, atEnd: boolean) {
  const s = next.trim();
  if (isDate(s)) return dateText(s);
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 2)}.${s.slice(2, 4)}.${s.slice(4)}`;
  let out = s.replace(/[/,\- ]/g, ".").replace(/[^\d.]/g, "").replace(/\.{2,}/g, ".").replace(/^\./, "");
  if (atEnd && next.length > prev.length)
    out = out
      .replace(/^(\d{2})(\d)/, "$1.$2")
      .replace(/^(\d{1,2}\.\d{2})(\d)/, "$1.$2")
      .replace(/^(\d{2}|\d{1,2}\.\d{2})$/, "$1.");
  return out.slice(0, 10);
}
