"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import dynamic from "next/dynamic";
import { CheckCircle2, FolderPlus, X } from "lucide-react";
import type { Capture, Entry } from "@/lib/library/model";
import "./capture.css";

const Editor = dynamic(() => import("./editor").then((m) => m.EntryEditor));
type Open = (draft: Capture, previous?: Entry) => void;
const CaptureContext = createContext<Open | null>(null);
export function useCapture() {
  const show = useContext(CaptureContext);
  if (!show) throw new Error("缺少资料编辑器");
  return show;
}

export function CaptureProvider({ children }: { children: ReactNode }) {
  const [editing, edit] = useState<{ draft: Capture; previous?: Entry }>();
  const [saved, notify] = useState<Entry>();
  const show = useCallback<Open>((draft, previous) => {
    notify(undefined);
    edit({ draft, previous });
  }, []);
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => notify(undefined), 6000);
    return () => clearTimeout(timer);
  }, [saved]);
  return (
    <CaptureContext.Provider value={show}>
      {children}
      {editing && (
        <Editor
          {...editing}
          close={() => edit(undefined)}
          saved={(row) => {
            notify(row);
            edit(undefined);
          }}
        />
      )}
      {saved && (
        <div className="library-toast" role="status">
          <CheckCircle2 size={17} />
          <span>已存入「{saved.project}」</span>
          <a
            className="em-link"
            onClick={() => notify(undefined)}
            href={"/library#" + saved.id}
          >
            查看资料
          </a>
          <button
            type="button"
            className="em-icon-btn"
            aria-label="关闭保存提示"
            onClick={() => notify(undefined)}
          >
            <X />
          </button>
        </div>
      )}
    </CaptureContext.Provider>
  );
}

export function CaptureButton({
  draft,
  label,
  icon = false,
  className,
}: {
  draft: Capture;
  label: string;
  icon?: boolean;
  className?: string;
}) {
  const open = useCapture();
  return (
    <button
      type="button"
      className={className ?? (icon ? "em-icon-btn" : "em-btn em-small")}
      aria-label={label}
      title={label}
      onClick={() => open(draft)}
    >
      <FolderPlus size={15} />
      {!icon && "存入资料库"}
    </button>
  );
}
