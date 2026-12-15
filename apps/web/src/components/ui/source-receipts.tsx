import {
  SOURCE_LABELS,
  SOURCE_ISSUES,
  type SourceReceipt,
} from "@omnikit/shared";
import { dateUTC } from "@/lib/client/api";
import { Database, ChevronDown } from "lucide-react";

export function SourceReceipts({
  items,
  title = "来源与更新时间",
}: {
  items?: SourceReceipt[];
  title?: string;
}) {
  if (!items?.length) return null;
  const warnings = items.filter(
    (s) => s.issue || ["stale", "unavailable"].includes(s.state),
  ).length;
  return (
    <details className="source-receipts">
      <summary>
        <Database size={14} />
        {title}
        <span className={"em-tag" + (warnings ? " warn" : "")}>
          {items.length} 项{warnings ? " · " + warnings + " 项受限" : ""}
        </span>
        <ChevronDown size={15} />
      </summary>
      <ul>
        {items.map((r, i) => (
          <li key={r.source + i}>
            <div>
              <strong>{r.source}</strong>
              <span
                className={
                  "em-tag" +
                  (r.state === "live"
                    ? " good"
                    : r.state === "stale"
                      ? " warn"
                      : "")
                }
              >
                {SOURCE_LABELS[r.state]}
              </span>
            </div>
            {r.fetchedAt && (
              <time
                dateTime={r.fetchedAt}
                title={
                  r.expiresAt ? "缓存期限至 " + dateUTC(r.expiresAt) : undefined
                }
              >
                获取于 {dateUTC(r.fetchedAt)}
              </time>
            )}
            {r.issue && <small>{SOURCE_ISSUES[r.issue]}</small>}
          </li>
        ))}
      </ul>
    </details>
  );
}
