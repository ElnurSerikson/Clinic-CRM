import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";
import { dateShort, plural, time } from "../lib/format";
import { Dialog } from "../ui/overlay";
import { Btn } from "../ui/ui";

export type Booking = FunctionReturnType<typeof api.doctors.upcoming>[number];

/** Почему переспрашиваем, когда выключают врача с записями. */
export const leavingText = (n: number) =>
  `${plural(n, "ожидаемая запись", "ожидаемые записи", "ожидаемых записей")}. Если выключить врача, они пропадут из общего расписания, но не отменятся. Перенести или отменить их можно на странице врача, в «Пациентах».`;

/** Предупреждение о будущих записях врача, которые затронет изменение: список и выбор «оставить» или «всё равно». */
export function BookingsDialog({
  title,
  text,
  list,
  back,
  confirm,
  busy,
  onConfirm,
  onClose,
}: {
  title: string;
  text: string;
  list: Booking[];
  back: string;
  confirm: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={
        <>
          <Btn variant="soft" onClick={onClose}>
            {back}
          </Btn>
          <Btn disabled={busy} onClick={onConfirm}>
            {confirm}
          </Btn>
        </>
      }
    >
      <p>{text}</p>
      <ul className="grid max-h-60 gap-1.5 overflow-y-auto">
        {list.map((c) => (
          <li key={c._id} className="flex justify-between gap-3 rounded-xl bg-soft px-3 py-2">
            <span>{c.patient}</span>
            <span className="num flex-none text-mut">
              {dateShort(c.date)}, {time(c.start)}
            </span>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
