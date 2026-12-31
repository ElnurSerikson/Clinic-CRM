import { useQuery } from "convex/react";
import { CalendarPlus, ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { api } from "../../convex/_generated/api";
import { addDays, isDate } from "../../convex/lib/schedule";
import { useLast, useNow } from "../lib/hooks";
import { DateChip } from "../ui/date-picker";
import { PageHead } from "../ui/toolbar";
import { Avatar, Btn, Card, Empty, IconBtn, Loading } from "../ui/ui";
import { AppointmentDrawer, type Target } from "./appointment-drawer";
import { CalendarGrid } from "./calendar-grid";

export function SchedulePage() {
  const now = useNow();
  const [params, setParams] = useSearchParams();
  const raw = params.get("date") ?? "";
  const date = isDate(raw) ? raw : now.date;
  const go = (d: string) => isDate(d) && setParams(d === now.date ? {} : { date: d }, { replace: true });
  const [target, open] = useState<Target | null>(null);
  const days = useLast(useQuery(api.appointments.day, { date }));
  // Списки для новой записи загружаем заранее, чтобы дровер открывался сразу с формой.
  useQuery(api.appointments.options);

  // Сегодня предлагаем ближайшие полчаса, а не прошедшее утро. В другие дни и поздно вечером — 09:00.
  const next = Math.ceil(now.minute / 30) * 30;
  const soon = date === now.date && next > 540 && next < 1200 ? next : undefined;

  return (
    <>
      <PageHead
        title="Расписание"
        bar={
          <>
            {/* Ширина под самую длинную дату: стрелки не сдвигаются при листании дней. */}
            <DateChip value={date} onChange={go} className="min-w-0 max-md:flex-[1_1_calc(100%-96px)] md:w-[288px]" />
            <IconBtn icon={ChevronLeft} label="Предыдущий день" onClick={() => go(addDays(date, -1))} />
            <IconBtn icon={ChevronRight} label="Следующий день" onClick={() => go(addDays(date, 1))} />
            {[
              ["Сегодня", now.date],
              ["Завтра", addDays(now.date, 1)],
            ].map(([label, d]) => (
              <Btn key={label} variant={d === date ? "sec" : "white"} aria-pressed={d === date} className="max-md:flex-1 md:h-10" onClick={() => go(d)}>
                {label}
              </Btn>
            ))}
          </>
        }
      >
        <Btn icon={CalendarPlus} onClick={() => open({ date, start: soon })}>
          Новая запись
        </Btn>
      </PageHead>
      <Card className="p-0 md:p-0">
        {!days ? (
          <div className="p-5">
            <Loading rows={8} />
          </div>
        ) : days.length ? (
          <CalendarGrid
            slider="врач"
            columns={days.map((d) => ({
              key: d._id,
              work: d.work,
              appointments: d.appointments,
              head: (
                <div className="flex items-center gap-2.5">
                  <Avatar name={d.name} src={d.photo} size="size-9 text-xs" />
                  <div className="min-w-0">
                    <b className="block truncate font-medium">{d.name}</b>
                    <span className="block truncate text-[12.5px] text-mut">{d.specialization}</span>
                  </div>
                </div>
              ),
            }))}
            nowMinute={date === now.date ? now.minute : undefined}
            onSlot={(doctorId, start) => open({ date, doctorId, start })}
            onOpen={(id) => open({ id })}
          />
        ) : (
          <Empty title="Нет активных врачей" text="Добавьте врача в разделе «Врачи», чтобы вести расписание." />
        )}
      </Card>
      {target && <AppointmentDrawer target={target} onClose={() => open(null)} />}
    </>
  );
}
