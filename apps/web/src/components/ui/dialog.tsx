"use client";
import { useLayoutEffect, useRef, type ReactNode } from "react";

// 原生模态对话框隔离焦点和背景。首尾显式循环，避免不同移动浏览器退回工具栏。
export function Dialog({
  children,
  onClose,
  titleId,
  id,
  className = "",
}: {
  children: ReactNode;
  onClose: () => void;
  titleId: string;
  id: string;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const prev = document.activeElement;
    const scroll = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = "hidden";
    const primary = dialog.querySelector<HTMLElement>("[data-initial-focus]");
    primary?.focus();
    return () => {
      dialog.close();
      document.body.style.overflow = scroll;
      if (prev instanceof HTMLElement && prev.isConnected)
        prev.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      id={id}
      aria-labelledby={titleId}
      className={"em-dialog " + className}
      onPointerDown={(event) => {
        const dlg = event.currentTarget;
        if (event.target !== dlg) return;
        const r = dlg.getBoundingClientRect();
        if (
          event.clientX < r.left ||
          event.clientX > r.right ||
          event.clientY < r.top ||
          event.clientY > r.bottom
        )
          onClose();
      }}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const focusable = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>(
            "a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex='0']",
          ),
        ).filter((e) => e.getClientRects().length && e.tabIndex >= 0);
        const first = focusable[0],
          last = focusable.at(-1);
        if (event.shiftKey && first === document.activeElement) {
          event.preventDefault();
          last?.focus();
        }
        if (!event.shiftKey && last === document.activeElement) {
          event.preventDefault();
          first?.focus();
        }
      }}
    >
      {children}
    </dialog>
  );
}
