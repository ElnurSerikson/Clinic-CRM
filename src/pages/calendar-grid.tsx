import { ChevronLeft, ChevronRight } from "lucide-react";
import { useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Id } from "../../convex/_generated/dataModel";
import { subtract, type Interval } from "../../convex/lib/schedule";
import { STATUS, time, VISIT_TYPE } from "../lib/format";
import { cx, IconBtn } from "../ui/ui";

type Appt = {
  _id: Id<"appointments">;
  start: number;
  duration: number;
  status: keyof typeof STATUS;
  visitType: keyof typeof VISIT_TYPE;
  patient: string;
  service: string;
};
type Column<K extends string> = { key: K; head: ReactNode; work: Interval[]; appointments: Appt[] };

const COLOR = {
  booked: "bg-navy-3 text-navy",
  visited: "bg-navy-l text-navy",
  // Неявка отличается не только тоном: имя зачёркнуто.
  noshow: "bg-navy-t text-navy-2 line-through",
};

/** Свободное время режем по получасовой сетке: каждый кусок — кнопка создания записи. */
function slots(c: Column<string>) {
  const busy = c.appointments.map((a) => ({ start: a.start, end: a.start + a.duration }));
  return subtract(c.work, busy).flatMap((w) => {
    const out: Interval[] = [];
    for (let s = w.start; s < w.end; ) {
      const e = Math.min(w.end, (Math.floor(s / 30) + 1) * 30);
      if (e - s >= 5) out.push({ start: s, end: e });
      s = e;
    }
    return out;
  });
}

/** Сколько колонок видно сразу: на телефоне одна, при 1080 — четыре, шире — от пяти и дальше по месту. */
function fitting(width: number) {
  if (width < 560) return 1;
  if (width < 768) return 2;
  if (width < 900) return 3;
  if (width <= 1080) return 4;
  return Math.max(5, Math.floor((width - 400) / 190));
}
const onResize = (cb: () => void) => {
  addEventListener("resize", cb);
  return () => removeEventListener("resize", cb);
};

/**
 * Листание по одной колонке: кнопками или пальцем. Доводку до края колонки делает браузер (scroll-snap).
 * last — номер крайнего положения: сколько колонок не поместилось.
 */
function useSlider(last: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  // Пока идёт прокрутка от кнопки, номер уже новый: быстрые нажатия подряд листают дальше, а не на то же место.
  const byButton = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const step = () => (ref.current!.scrollWidth - ref.current!.clientWidth) / Math.max(1, last);
  const sync = () => setIndex(Math.round(ref.current!.scrollLeft / (step() || 1)));
  const onScroll = () => {
    if (!byButton.current) sync();
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      byButton.current = false;
      if (ref.current) sync();
    }, 150);
  };
  const go = (i: number) => {
    byButton.current = true;
    setIndex(i);
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    ref.current!.scrollTo({ left: i * step(), behavior: calm ? "auto" : "smooth" });
  };
  return { ref, index: Math.min(index, last), onScroll, go };
}

/**
 * Сетка записей по колонкам. Весь день с 08:00 до 20:00 вписан в высоту экрана,
 * в ячейке только имя пациента: время, услуга и статус — в подсказке и в самой записи.
 */
export function CalendarGrid<K extends string>({
  columns,
  colMin = 168,
  className = "[--around:186px] md:[--around:156px]",
  slider,
  nowMinute,
  onSlot,
  onOpen,
}: {
  columns: Column<K>[];
  /** Наименьшая ширина колонки: если все не помещаются, сетка листается вбок. */
  colMin?: number;
  /** Задаёт --around: сколько высоты экрана занято над сеткой и под ней, на телефоне и на экранах шире. */
  className?: string;
  /** Показывать столько целых колонок, сколько помещается, и листать их по одной. Значение — кого листаем: «врач». */
  slider?: string;
  nowMinute?: number;
  onSlot: (key: K, start: number) => void;
  onOpen: (id: Id<"appointments">) => void;
}) {
  const edges = columns.flatMap((c) => [
    ...c.work.flatMap((w) => [w.start, w.end]),
    ...c.appointments.flatMap((a) => [a.start, a.start + a.duration]),
  ]);
  const from = Math.floor(Math.min(480, ...edges) / 60) * 60;
  const to = Math.ceil(Math.max(1200, ...edges) / 60) * 60;
  const hours = Array.from({ length: (to - from) / 60 }, (_, i) => from + i * 60);
  const size = (min: number) => `${(min / (to - from)) * 100}%`;
  const box = (i: Interval) => ({ top: size(i.start - from), height: size(i.end - i.start) });
  // 75px — шапка колонок и нижний отступ. Час не ниже 34px: на совсем низком экране сетка прокручивается.
  const height = `max(${hours.length * 34}px, calc(100dvh - var(--around) - 75px))`;
  const fit = useSyncExternalStore(onResize, () => fitting(innerWidth));
  const slide = !!slider;
  const last = Math.max(0, columns.length - fit);
  const single = slide && fit === 1;
  const { ref, index, onScroll, go } = useSlider(last);
  const gap = single ? 12 : 8;
  // Над часами стоят кнопки листания; когда одна колонка, они справа от имени, и часам хватает узкой полосы.
  const side = single ? 48 : slide ? (last ? 92 : 68) : 60;
  // Ширина колонки зависит от экрана, а не от числа врачей: если их мало, справа остаётся пустое место.
  // Поле справа равно зазору: соседняя колонка начинается ровно за краем и не выглядывает.
  const cols = {
    columnGap: gap,
    gridTemplateColumns: slide
      ? `${side}px repeat(${columns.length}, calc((100cqw - ${side + gap * (fit + 1)}px) / ${fit}))`
      : `${side}px repeat(${columns.length}, minmax(${colMin}px, 1fr))`,
  };
  // Одну колонку листаем строго по одной; когда их несколько, сильный взмах может пролистать дальше.
  const snap = slide && (single ? "snap-start snap-always" : "snap-start");
  const grid = (
    <div
      ref={ref}
      onScroll={slide ? onScroll : undefined}
      className={cx(
        "max-h-[calc(100dvh-var(--around))] min-h-96 overflow-auto rounded-card",
        slide && "no-bar @container snap-x snap-mandatory overscroll-x-contain",
        className,
      )}
      style={slide ? { scrollPaddingLeft: side + gap } : undefined}
    >
      <div className="min-w-fit px-3 pb-3" style={slide ? { paddingLeft: 0, paddingRight: gap } : undefined}>
        <div className="sticky top-0 z-20 grid bg-white pt-3 pb-2" style={cols}>
          <span className="num sticky left-0 z-10 grid place-items-center bg-white text-xs text-mut shadow-[-2px_0_0_#fff]">
            {single && last > 0 && `${index + 1}/${columns.length}`}
          </span>
          {columns.map((c) => (
            <div key={c.key} className={cx("min-w-0 px-1", snap, single && last > 0 && "pr-24")}>
              {c.head}
            </div>
          ))}
        </div>
        <div className="relative grid" style={{ ...cols, height }}>
          {/* Тень перекрывает край карточки: иначе при дробном масштабе по нему просвечивают уехавшие колонки. */}
          <div className="num sticky left-0 z-10 bg-white text-xs text-mut shadow-[-2px_0_0_#fff]">
            {[...hours, to].map((h) => (
              <span key={h} className="absolute right-2 -translate-y-1/2 first:translate-y-0" style={{ top: size(h - from) }}>
                {time(h)}
              </span>
            ))}
          </div>
          {columns.map((c) => (
            <div key={c.key} className={cx("relative overflow-hidden hatch", snap)}>
              {c.work.map((w) => (
                <div key={w.start} className="absolute inset-x-0 bg-white" style={box(w)} />
              ))}
              {hours.map((h) => (
                <i key={h} className="absolute inset-x-0 h-px bg-line" style={{ top: size(h - from) }} />
              ))}
              {slots(c).map((s) => (
                <button
                  key={s.start}
                  type="button"
                  aria-label={`Записать на ${time(s.start)}`}
                  onClick={() => onSlot(c.key, s.start)}
                  className="absolute inset-x-0.5 rounded-lg text-xs leading-none text-transparent transition hover:bg-navy-t hover:text-navy focus-visible:bg-navy-t focus-visible:text-navy focus-visible:-outline-offset-2"
                  style={box(s)}
                >
                  + {time(s.start)}
                </button>
              ))}
              {c.appointments.map((a) => {
                const about = [a.patient, `${time(a.start)}–${time(a.start + a.duration)}`, a.service, `${VISIT_TYPE[a.visitType]} · ${STATUS[a.status]}`];
                return (
                  <button
                    key={a._id}
                    type="button"
                    onClick={() => onOpen(a._id)}
                    title={about.join("\n")}
                    aria-label={about.join(", ")}
                    className={cx(
                      "absolute inset-x-0.5 flex items-center overflow-hidden rounded-lg px-2.5 text-left leading-none transition hover:brightness-[.97] focus-visible:-outline-offset-2",
                      a.duration < 30 ? "text-[11px]" : "text-[12.5px]",
                      COLOR[a.status],
                    )}
                    style={{ top: size(a.start - from), marginTop: 1, height: `calc(${size(a.duration)} - 2px)` }}
                  >
                    <b className="truncate py-px font-medium">{a.patient}</b>
                  </button>
                );
              })}
              {nowMinute !== undefined && nowMinute >= from && nowMinute <= to && (
                <i className="pointer-events-none absolute inset-x-0 h-0.5 bg-navy" style={{ top: size(nowMinute - from) }} />
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
  if (!slide) return grid;
  const btn = single ? "bg-soft" : "size-9 bg-soft";
  return (
    <div className="relative">
      {grid}
      {last > 0 && (
        <div className={cx("absolute top-3 z-30 flex", single ? "right-3 gap-1.5" : "left-3 gap-1")}>
          <IconBtn icon={ChevronLeft} label={`Предыдущий ${slider}`} className={btn} disabled={index === 0} onClick={() => go(index - 1)} />
          <IconBtn icon={ChevronRight} label={`Следующий ${slider}`} className={btn} disabled={index === last} onClick={() => go(index + 1)} />
        </div>
      )}
    </div>
  );
}
