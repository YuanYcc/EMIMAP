"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  CheckSquare2,
  Eye,
  EyeOff,
  FileText,
  LibraryBig,
  Orbit,
  NotebookPen,
} from "lucide-react";
import { useCapture } from "@/components/library/capture";
import {
  recentLibrary,
  watchLibrary,
  type Recent,
} from "@/lib/library/database";
import {
  dayKey,
  dueLabel,
  orderTasks,
  readTasks,
  taskKey,
  taskLink,
} from "@/lib/console/tasks";
import type { Task } from "@/lib/console/model";
import "./continue-work.css";

const hideKey = "emimap.home.hideLocal";
type Work = {
  recent?: Recent;
  first?: Task;
  open: number;
  due: number;
  today: string;
};
function currentWork(): Work {
  const today = dayKey();
  const tasks = readTasks()
    .filter((r) => r.status !== "done")
    .sort(orderTasks);
  const due = tasks.filter((r) => r.due && r.due <= today);
  return {
    today,
    open: tasks.length,
    due: due.length,
    first: due[0] ?? tasks[0],
  };
}

// 这里只访问本机数据。折叠时也不读取资料标题，以便演示或共享屏幕。
export function ContinueWork() {
  const open = useCapture();
  const [work, setWork] = useState<Work>();
  const [hidden, hide] = useState<boolean>();
  useEffect(() => {
    try {
      hide(localStorage.getItem(hideKey) === "1");
    } catch {
      hide(false);
    }
    function other(event: StorageEvent) {
      if (!event.key || event.key === hideKey) {
        setWork(undefined);
        hide(event.newValue === "1");
      }
    }
    window.addEventListener("storage", other);
    return () => window.removeEventListener("storage", other);
  }, []);
  useEffect(() => {
    if (hidden !== false) return;
    let revision = 0;
    let today = dayKey();
    function read() {
      const ticket = ++revision;
      const next = currentWork();
      today = next.today;
      recentLibrary(1).then(
        ([recent]) => {
          if (ticket === revision) setWork({ ...next, recent });
        },
        () => {
          if (ticket === revision) setWork(next);
        },
      );
    }
    function onStorage(event: StorageEvent) {
      if (!event.key || event.key === taskKey) read();
    }
    read();
    const stop = watchLibrary(read);
    window.addEventListener("storage", onStorage);
    const timer = window.setInterval(() => {
      if (!document.hidden && today !== dayKey()) read();
    }, 60000);
    return () => {
      revision++;
      stop();
      window.clearInterval(timer);
      window.removeEventListener("storage", onStorage);
    };
  }, [hidden]);
  function toggle() {
    try {
      localStorage.setItem(hideKey, hidden ? "0" : "1");
    } catch {
      /* 无持久化权限时，仅本页生效。 */
    }
    hide(!hidden);
    setWork(undefined);
  }
  const recent = !hidden ? work?.recent : undefined;
  const task = !hidden ? work?.first : undefined;
  const title = hidden ? "显示本机资料和任务标题" : "隐藏本机资料和任务标题";
  return (
    <section className="work-resume em-panel" aria-label="本机工作">
      <Link className="work-library" href="/library" prefetch={false}>
        <LibraryBig size={20} />
        <span>项目资料库</span>
        <ArrowUpRight size={14} />
      </Link>
      {recent && (
        <Link
          className="work-current"
          href={"/library#" + recent.id}
          prefetch={false}
          title={recent.project + " · " + recent.title}
        >
          <FileText size={16} />
          <span>
            <small>最近 · {recent.project}</small>
            <b dir="auto">{recent.title}</b>
          </span>
        </Link>
      )}
      {!recent && (
        <div className="work-intro">
          {hidden ? "本机标题已隐藏" : "按项目归档地点、简报和测试记录"}
        </div>
      )}
      <Link
        href={task ? taskLink(task) : "/console"}
        prefetch={false}
        className="work-current work-task"
        title={task ? task.project + " · " + task.title : undefined}
      >
        <CheckSquare2 size={17} />
        <span>
          {task && work ? (
            <>
              <small data-urgent={work.due > 0}>
                {work.open} 项待办 ·{" "}
                {dueLabel(task, work.today) || task.project}
              </small>
              <b dir="auto">{task.title}</b>
            </>
          ) : (
            <b>项目任务</b>
          )}
        </span>
      </Link>
      <Link
        href="/console?tab=orbit"
        className="work-current work-orbit"
        prefetch={false}
      >
        <Orbit size={17} />
        <b>OrbitRun 额度</b>
      </Link>
      <button
        className="em-btn em-soft"
        onClick={() => open({ title: "", source: { kind: "note" } })}
      >
        <NotebookPen />
        新建笔记
      </button>
      <button
        className="em-icon-btn"
        onClick={toggle}
        title={title}
        aria-label={title}
        aria-pressed={hidden}
        disabled={hidden === undefined}
      >
        {hidden ? <EyeOff /> : <Eye />}
      </button>
    </section>
  );
}
