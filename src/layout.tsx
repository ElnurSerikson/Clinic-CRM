import { CalendarDays, ChartColumn, CircleUser, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Settings, Stethoscope, Tags, UsersRound, WalletCards, X, type LucideIcon } from "lucide-react";
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import { useMedia, useStaff } from "./lib/hooks";
import { HeadSlot } from "./ui/toolbar";
import { Avatar, Btn, Empty, IconBtn, Loading, cx } from "./ui/ui";

const NAV = [
  ["/schedule", "Расписание", CalendarDays],
  ["/patients", "Пациенты", UsersRound],
  ["/doctors", "Врачи", CircleUser],
  ["/services", "Услуги", Tags],
  ["/finance", "Финансы", WalletCards],
  ["/analytics", "Аналитика", ChartColumn],
  ["/settings", "Настройки", Settings],
] as const;

const RAIL_KEY = "crm.rail";

/**
 * Сайдбар зависит от ширины экрана:
 * - компьютер (от 1280px) — открыт или свёрнут в рельсу, выбор запоминается;
 * - планшет (768–1279px) — всегда рельса, раскрывается поверх контента и не сжимает его;
 * - телефон — шапка с кнопкой меню и заголовком раздела (его ставит PageHead), сайдбар выезжает слева.
 * Кнопка сворачивания всегда в верхней строке, иконки и аватар при сворачивании не сдвигаются.
 */
export function Layout() {
  const { pathname } = useLocation();
  const { signedOut } = useStaff();
  const phone = !useMedia("(min-width: 768px)");
  const wide = useMedia("(min-width: 1280px)");
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(RAIL_KEY) === "1");
  const [menu, setMenu] = useState(false);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const burger = useRef<HTMLButtonElement>(null);
  const toggler = useRef<HTMLButtonElement>(null);

  // Меню поверх контента не переживает переход, выход и смену размера экрана.
  useEffect(() => setMenu(false), [pathname, phone, wide, signedOut]);
  const over = menu && !wide;
  useEffect(() => {
    if (!over) return;
    const root = document.documentElement;
    const opener = burger.current;
    root.style.overflow = "hidden";
    toggler.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    addEventListener("keydown", onKey);
    return () => {
      root.style.overflow = "";
      removeEventListener("keydown", onKey);
      opener?.focus({ preventScroll: true });
    };
  }, [over]);

  if (signedOut) return <SignIn />;
  const rail = wide ? collapsed : !phone && !menu;
  const toggle = () => {
    if (!wide) return setMenu(!menu);
    localStorage.setItem(RAIL_KEY, collapsed ? "0" : "1");
    setCollapsed(!collapsed);
  };
  const label = rail ? "Развернуть меню" : phone ? "Закрыть меню" : "Свернуть меню";
  const CloseIcon = phone ? X : PanelLeftClose;
  return (
    <div
      className={cx(
        "min-h-dvh transition-[grid-template-columns] duration-200 ease-kit md:grid md:grid-cols-[64px_minmax(0,1fr)] md:gap-5 md:p-5",
        !collapsed && "xl:grid-cols-[240px_minmax(0,1fr)]",
      )}
    >
      {phone && (
        <header inert={over} className="sticky top-0 z-[31] flex items-center gap-2.5 bg-app px-3 pt-[max(12px,env(safe-area-inset-top))] pb-2">
          <button
            ref={burger}
            type="button"
            aria-label="Открыть меню"
            aria-expanded={menu}
            onClick={() => setMenu(true)}
            className="grid size-11 flex-none place-items-center rounded-full bg-white"
          >
            <Menu className="size-5" />
          </button>
          <div ref={setSlot} className="flex min-w-0 flex-1 items-center gap-2.5" />
        </header>
      )}
      <aside
        inert={phone && !menu}
        className={cx(
          "z-40 flex flex-col rounded-card bg-white p-3 duration-200 ease-kit",
          phone
            ? "fixed top-3 bottom-3 left-3 w-[min(300px,calc(100vw-24px))] transition-transform"
            : "sticky top-5 h-[calc(100dvh-40px)] self-start transition-[width]",
          phone && !menu && "-translate-x-[calc(100%+24px)]",
          !phone && (wide ? "w-full" : menu ? "w-60" : "w-16"),
          over && "shadow-win",
        )}
      >
        <div className="relative mb-4 flex h-10 flex-none justify-end">
          <div aria-hidden={rail} className="pointer-events-none absolute inset-y-0 left-0.5 flex items-center gap-2.5">
            {/* В рельсе знак рисует сама кнопка, здесь остаётся только его место. */}
            {rail ? <span className="size-9" /> : <Mark />}
            <Wordmark className={cx("transition-opacity", rail && "opacity-0")} />
          </div>
          <div className="group relative">
            <button
              ref={toggler}
              type="button"
              aria-label={label}
              title={rail ? undefined : label}
              aria-expanded={!rail}
              onClick={toggle}
              className="group/swap relative grid size-10 place-items-center rounded-full transition hover:bg-navy-t"
            >
              {rail ? (
                <Swap icon={PanelLeftOpen}>
                  <Mark />
                </Swap>
              ) : (
                <CloseIcon className="size-[18px]" />
              )}
            </button>
            {rail && <Tip>{label}</Tip>}
          </div>
        </div>
        {/* На низком экране (телефон боком) разделы прокручиваются, профиль остаётся на виду. */}
        <nav
          aria-label="Разделы"
          className="no-bar grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-1 [@media(max-height:480px)]:overflow-y-auto"
        >
          {NAV.map(([to, name, Icon]) => (
            <div key={to} className="group relative">
              <NavLink
                to={to}
                onClick={() => setMenu(false)}
                className={({ isActive }) =>
                  cx(
                    "flex h-10 items-center gap-3 overflow-hidden rounded-full px-[11px] whitespace-nowrap transition max-md:h-11",
                    isActive ? "bg-navy text-white" : "hover:bg-navy-t",
                  )
                }
              >
                <Icon className="size-[18px] flex-none" />
                <span className={cx("transition-opacity", rail && "opacity-0")}>{name}</span>
              </NavLink>
              {rail && <Tip>{name}</Tip>}
            </div>
          ))}
        </nav>
        <Profile rail={rail} onExpand={toggle} className="mt-3 flex-none pl-0.5" />
      </aside>
      {/* Колонка на flex, а не grid: в grid закреплённый хедер не выходит за свою строку. */}
      <main inert={over} className="flex min-w-0 flex-col gap-4 p-3 pt-1 pb-[max(12px,env(safe-area-inset-bottom))] md:p-0">
        <Boundary key={pathname}>
          <HeadSlot value={slot}>
            <Outlet />
          </HeadSlot>
        </Boundary>
      </main>
      {!wide && (
        <div
          aria-hidden
          onClick={() => setMenu(false)}
          className={cx(
            "fixed inset-0 z-[35] bg-[rgb(26_42_66/.38)] transition-opacity duration-200",
            !over && "pointer-events-none opacity-0",
          )}
        />
      )}
    </div>
  );
}

const Wordmark = ({ className }: { className?: string }) => (
  <span className={cx("text-[22px] font-light tracking-[-.045em]", className)}>
    Med<b className="font-extrabold">CRM</b>
  </span>
);

/** Знак CRM. Тот же рисунок — в public/favicon.svg. */
const Mark = () => (
  <span className="grid size-9 flex-none place-items-center rounded-xl bg-navy-t">
    <Stethoscope className="size-5" strokeWidth={1.5} />
  </span>
);

/** Подпись справа от иконки рельсы: по наведению, а с клавиатуры — пока мышь не над рельсой, чтобы не было двух сразу. */
const Tip = ({ children }: { children: ReactNode }) => (
  <span
    aria-hidden
    className="pointer-events-none absolute top-1/2 left-full ml-3 hidden -translate-y-1/2 rounded-xl bg-navy-t px-3 py-1.5 text-[13px] whitespace-nowrap text-navy shadow-pop md:group-hover:block md:[aside:not(:hover)_.group:has(:focus-visible)_&]:block"
  >
    {children}
  </span>
);

/** Содержимое кнопки рельсы: в покое видна картинка, по наведению и с клавиатуры — иконка действия. */
const Swap = ({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) => (
  <>
    <span className="transition-opacity group-hover/swap:opacity-0 group-focus-visible/swap:opacity-0">{children}</span>
    <Icon className="absolute size-[18px] opacity-0 transition-opacity group-hover/swap:opacity-100 group-focus-visible/swap:opacity-100" />
  </>
);

function Profile({ rail, onExpand, className }: { rail: boolean; onExpand: () => void; className: string }) {
  const { current, signOut } = useStaff();
  const hover = useMedia("(hover: hover)");
  if (!current) return null;
  const avatar = <Avatar name={current.name} src={current.photo} size="size-9 text-xs" />;
  if (rail)
    return (
      <div className={cx("group relative self-start", className)}>
        {/* На сенсорном экране наведения нет: чтобы не выйти случайным касанием, аватар разворачивает меню. */}
        <button
          type="button"
          aria-label={hover ? `Выйти: ${current.name}` : `Развернуть меню: ${current.name}`}
          onClick={hover ? signOut : onExpand}
          className="group/swap relative grid size-9 place-items-center rounded-full transition hover:bg-navy-t"
        >
          <Swap icon={LogOut}>{avatar}</Swap>
        </button>
        <Tip>Выйти · {current.name}</Tip>
      </div>
    );
  return (
    <div className={cx("flex items-center gap-2", className)}>
      {avatar}
      <div className="min-w-0 flex-1 leading-tight">
        <b className="block truncate text-[13px] font-medium" title={current.name}>
          {current.name}
        </b>
        <span className="mt-0.5 block truncate text-xs text-mut" title={current.email}>
          {current.email ?? "Почта не указана"}
        </span>
      </div>
      <IconBtn icon={LogOut} label="Выйти" className="size-8 max-md:size-11" onClick={signOut} />
    </div>
  );
}

/** Экран после выхода. Пароля нет: вход в CRM пока свободный. */
function SignIn() {
  const { list, select } = useStaff();
  return (
    <main className="grid min-h-dvh place-items-center p-3 md:p-5">
      <div className="w-full max-w-[420px] rounded-card bg-white p-5">
        <h1 className="text-2xl">Кто работает?</h1>
        <p className="mt-1 mb-4 text-mut">Оплаты и возвраты будут оформляться от имени этого сотрудника.</p>
        {!list ? (
          <Loading rows={6} />
        ) : (
          <ul className="grid gap-1">
            {list.map((s) => (
              <li key={s._id}>
                <button
                  type="button"
                  onClick={() => select(s._id)}
                  className="group flex w-full items-center gap-3 rounded-in px-3 py-2 text-left transition hover:bg-navy-t"
                >
                  <Avatar name={s.name} src={s.photo} />
                  <span className="min-w-0">
                    <b className="block truncate font-medium">{s.name}</b>
                    <span className="block truncate text-[12.5px] text-mut">{s.role}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="rounded-card bg-white">
        <Empty title="Раздел не загрузился" text="Проверьте соединение и обновите страницу.">
          <Btn onClick={() => location.reload()}>Обновить</Btn>
        </Empty>
      </div>
    );
  }
}
