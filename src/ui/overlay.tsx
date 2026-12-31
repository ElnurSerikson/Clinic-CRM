import { X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Autosave } from "../lib/autosave";
import { Actions, IconBtn, cx } from "./ui";

/**
 * Закрытый дровер React убирает сразу, поэтому уезжает вправо уже отцепленный от страницы элемент.
 * Так анимация есть при любом закрытии: крестик, Esc, клик мимо, успешное создание, — а страница под ним сразу доступна.
 */
function slideOut(el: HTMLDialogElement, scroll: number) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const shade = document.createElement("div");
  shade.className = "drawer-shade";
  el.querySelectorAll("dialog, [popover]").forEach((x) => x.remove());
  el.classList.add("drawer-out");
  for (const x of [shade, el]) {
    x.inert = true;
    document.body.append(x);
  }
  const body = el.querySelector("[data-scroll]");
  if (body) body.scrollTop = scroll;
  setTimeout(() => {
    shade.remove();
    el.remove();
  }, 340);
}

/**
 * Окно дровера на нативном <dialog>: фокус, Escape и слой поверх страницы даёт браузер.
 * Отдельно от содержимого, чтобы загрузка сменялась формой внутри того же окна, без повторного появления.
 */
export function DrawerFrame({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [from] = useState(() => document.activeElement as HTMLElement | null);
  useLayoutEffect(() => {
    const el = ref.current!;
    if (!el.open) el.showModal();
    return () => {
      const scroll = el.querySelector("[data-scroll]")?.scrollTop ?? 0;
      // В режиме разработки React вызывает очистку и без удаления: тогда элемент остаётся на странице.
      queueMicrotask(() => {
        if (el.isConnected) return;
        slideOut(el, scroll);
        // Окно убирает React, поэтому браузер сам не вернёт фокус на кнопку, которая его открыла.
        if (document.activeElement === document.body) from?.focus({ preventScroll: true });
      });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={label}
      onCancel={(e) => {
        if (e.target !== ref.current) return;
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => e.target === ref.current && !ref.current.querySelector("[data-filled]") && onClose()}
      className="drawer fixed top-3 right-3 bottom-3 left-auto m-0 h-auto max-h-none w-[min(500px,calc(100vw-24px))] max-w-none overflow-hidden rounded-[32px] bg-white text-tx shadow-win outline-none"
    >
      {children}
    </dialog>
  );
}

type DrawerProps = {
  title: string;
  sub?: ReactNode;
  onClose: () => void;
  auto?: Autosave;
  filled?: boolean;
  footer?: ReactNode;
  children: ReactNode;
};

/**
 * Закрывается сразу, без вопросов: правки сохраняются сами (auto), их состояние видно в шапке.
 * filled — заполняется новая запись: случайное нажатие мимо дровера её не закроет.
 */
export const Drawer = (p: DrawerProps) => (
  <DrawerFrame label={p.title} onClose={p.onClose}>
    <DrawerBody {...p} />
  </DrawerFrame>
);

export function DrawerBody({ title, sub, onClose, auto, filled, footer, children }: DrawerProps) {
  return (
    <div data-filled={filled || undefined} className="flex h-full flex-col">
      <header className="flex items-start gap-3 px-6 pt-5 pb-3">
        <div className="min-w-0 flex-1 pt-1.5">
          <h2 className="text-xl">{title}</h2>
          {sub && <div className="mt-1 text-[13px] text-mut">{sub}</div>}
        </div>
        {auto && (
          <span role="status" className="pt-2.5 text-[13px] text-mut">
            {auto.status === "saving" ? "Сохраняем…" : auto.status === "saved" ? "Сохранено" : ""}
          </span>
        )}
        <IconBtn icon={X} label="Закрыть" onClick={onClose} className="bg-soft" />
      </header>
      {auto?.status === "error" && (
        <div role="alert" className="mx-6 mb-3 flex items-center gap-3 rounded-in bg-red-t px-4 py-2.5 text-[13.5px] text-red-h">
          <span className="min-w-0 flex-1">Не сохранено. {auto.error}</span>
          <button type="button" onClick={auto.reset} className="flex-none font-medium underline underline-offset-4">
            Вернуть как было
          </button>
        </div>
      )}
      <div data-scroll onBlur={auto?.flush} className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-6 pt-1 pb-5">
        {children}
      </div>
      {footer && (
        <footer className="border-t border-line px-6 py-4">
          <Actions>{footer}</Actions>
        </footer>
      )}
    </div>
  );
}

export function Dialog({
  title,
  onClose,
  footer,
  children,
}: {
  title: string;
  onClose: () => void;
  footer?: ReactNode;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    if (!el.open) el.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
      onMouseDown={(e) => {
        e.stopPropagation();
        if (e.target === ref.current) onClose();
      }}
      className="m-auto max-h-[calc(100dvh-32px)] w-[min(460px,calc(100vw-32px))] rounded-[28px] bg-white p-0 text-tx shadow-win open:animate-[pop-in_.22s_var(--ease-kit)]"
    >
      <div className="grid gap-4 p-6">
        <div className="flex items-start gap-3">
          <h2 className="flex-1 pt-1.5 text-xl">{title}</h2>
          <IconBtn icon={X} label="Закрыть" onClick={onClose} className="bg-soft" />
        </div>
        {children}
        {footer && <Actions>{footer}</Actions>}
      </div>
    </dialog>
  );
}

/** Панель фильтров или сортировки: всплывает у кнопки, на телефоне открывается дровером. */
export function Popover({
  open,
  onClose,
  title,
  mobile,
  footer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  mobile: boolean;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open || mobile) return;
    const down = (e: MouseEvent) => {
      if (!ref.current?.parentElement?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  });
  if (!open) return null;
  if (mobile)
    return (
      <Drawer title={title} onClose={onClose} footer={footer}>
        {children}
      </Drawer>
    );
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={title}
      className={cx(
        "absolute top-[calc(100%+8px)] right-0 z-30 grid max-h-[calc(100dvh-148px)] w-80 gap-3 overflow-y-auto rounded-card bg-white p-4 shadow-win",
        "animate-[pop-in_.16s_var(--ease-kit)]",
      )}
    >
      {children}
      {footer && <Actions className="pt-1">{footer}</Actions>}
    </div>
  );
}
