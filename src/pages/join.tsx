import { useMutation } from "convex/react";
import { useNavigate, useParams } from "react-router";
import { api } from "../../convex/_generated/api";
import { useAction, useQuery, useStaff } from "../lib/hooks";
import { Avatar, Btn, Empty, Loading } from "../ui/ui";

/** Страница приглашения: запоминает на этом устройстве, кто работает, и открывает CRM. */
export function JoinPage() {
  const { id = "" } = useParams();
  const s = useQuery(api.staff.invite, { id });
  const join = useMutation(api.staff.join);
  const { select } = useStaff();
  const { busy, run } = useAction();
  const navigate = useNavigate();
  return (
    <main className="grid min-h-dvh place-items-center p-3 md:p-5">
      <div className="w-full max-w-[420px] rounded-card bg-white p-5">
        {s === undefined ? (
          <Loading rows={3} />
        ) : s === null ? (
          <Empty title="Приглашение не найдено" text="Проверьте ссылку или попросите прислать её ещё раз." />
        ) : (
          <div className="grid justify-items-center gap-1 py-4 text-center">
            <Avatar name={s.name} src={s.photo} size="size-16 text-xl" />
            <h1 className="mt-3 text-2xl">{s.name}</h1>
            <p className="text-mut">{s.role}</p>
            <p className="mt-3 max-w-xs">Вас пригласили в MedCRM: расписание, пациенты и финансы клиники.</p>
            <Btn
              className="mt-4"
              disabled={busy}
              onClick={async () => {
                if ((await run(() => join({ id: s._id }))) === undefined) return;
                select(s._id);
                navigate("/schedule", { replace: true });
              }}
            >
              Начать работу
            </Btn>
          </div>
        )}
      </div>
    </main>
  );
}
