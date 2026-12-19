import { tasksSchema, type Task } from "./model";

export const taskKey = "emimap.tasks.v1";
export function readTasks(): Task[] {
  try {
    return tasksSchema.parse(JSON.parse(localStorage.getItem(taskKey) ?? "[]"));
  } catch {
    return [];
  }
}

// 到期日是用户设备上的日历日期。不能截取 UTC，否则午夜附近会提前或延后一天。
export function dayKey(date = new Date()) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    date.getFullYear() +
    "-" +
    pad(date.getMonth() + 1) +
    "-" +
    pad(date.getDate())
  );
}
export function dueLabel(row: Task, today: string) {
  if (!row.due) return "";
  if (row.status === "done") return "截止 " + row.due;
  if (row.due < today) return "已逾期 · " + row.due;
  return row.due === today ? "今天到期" : row.due + " 到期";
}
export function orderTasks(a: Task, b: Task) {
  return (
    Number(b.pinned) - Number(a.pinned) ||
    (a.due ?? "9999-12-31").localeCompare(b.due ?? "9999-12-31") ||
    b.priority - a.priority ||
    b.updatedAt.localeCompare(a.updatedAt)
  );
}
export function newTask(
  project: string,
  status: Task["status"] = "todo",
): Task {
  return {
    id: Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) =>
      n.toString(16).padStart(8, "0"),
    ).join(""),
    project,
    status,
    title: "",
    note: "",
    type: "development",
    priority: 3,
    pinned: false,
    updatedAt: new Date().toISOString(),
  };
}

// 旧版导入任务可能使用 UUID 或其他不透明编号。仅把本机生成的固定长度编号放在地址片段中。
export function taskLink(task: Task) {
  return /^[a-f0-9]{32}$/.test(task.id)
    ? "/console#task=" + task.id
    : "/console";
}
