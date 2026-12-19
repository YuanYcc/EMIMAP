import { useState } from "react";
import { ArrowUpRight, Columns2, NotebookPen, X } from "lucide-react";
import {
  DISCOVER_CATEGORY_LABELS,
  SOURCE_LABELS,
  type DiscoveredResourceItem as Resource,
} from "@omnikit/shared";
import { useCapture } from "@/components/library/capture";
import { Dialog } from "@/components/ui/dialog";
import { dateUTC } from "@/lib/client/api";
import { portableLink } from "@/lib/client/portable-link";
import styles from "./compare.module.css";

export const limit = 4;
const short = (value: string, max: number) => {
  const clean = value.replace(/[\p{Cc}\p{Bidi_Control}]/gu, " ").trim();
  if (clean.length <= max) return clean;
  return clean.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, "") + "…";
};
const fields: [string, (item: Resource) => string][] = [
  ["类型", (r) => DISCOVER_CATEGORY_LABELS[r.category]],
  [
    "发布来源",
    (r) =>
      r.domain + " · " + (r.isOfficial ? "第一方目录或商店" : "需核对发布方"),
  ],
  ["许可或价格", (r) => r.licenseOrPricing],
  ["版本或更新", (r) => r.versionOrUpdatedAt],
  ["平台", (r) => r.platforms.join(" / ") || "来源未注明"],
  [
    "来源记录",
    (r) =>
      r.receipt
        ? [
            r.receipt.source,
            SOURCE_LABELS[r.receipt.state],
            r.receipt.fetchedAt ? dateUTC(r.receipt.fetchedAt) : "",
          ]
            .filter(Boolean)
            .join(" · ")
        : r.sourceSite,
  ],
  ["摘要", (r) => r.summary],
  ["核对依据", (r) => r.credibilityBasis],
  ["使用提示", (r) => r.cautionNotes],
];

function note(items: Resource[]) {
  return [
    "资源对比 · " + dateUTC(new Date().toISOString(), true),
    "按检索时的资料记录。使用前请核对实际发行版本、价格和授权条款。",
    ...items.flatMap((r, i) => [
      "",
      i + 1 + ". " + short(r.name, 130),
      portableLink(r.url) && r.url.length <= 320
        ? r.url
        : short(r.domain, 100) + "（仅记录域名）",
      ...fields
        .slice(0, 6)
        .map(([label, read]) => label + " · " + short(read(r), 120)),
    ]),
  ].join("\n");
}

export function CompareResources({
  items,
  remove,
  clear,
}: {
  items: Resource[];
  remove: (r: Resource) => void;
  clear: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [different, selectDifferent] = useState(false);
  const capture = useCapture();
  const rows = fields.map(([label, read]) => ({
    label,
    values: items.map(read),
  }));
  const visible = different
    ? rows.filter((row) => new Set(row.values).size > 1)
    : rows;
  function save() {
    const title =
      "资源对比 · " + items.map((r) => short(r.name, 26)).join(" / ");
    setOpen(false);
    capture({ title, note: note(items), source: { kind: "note" } });
  }
  return (
    <section className={"em-panel " + styles.bar} aria-label="已选资源">
      <div className={styles.tools}>
        <strong role="status">
          <Columns2 size={16} /> 已选 {items.length} / {limit}
        </strong>
        <span className="em-note">可继续检索，离开页面后清空。</span>
        <button className="em-link" onClick={clear}>
          清空对比
        </button>
        <button
          className="em-btn em-small em-primary"
          disabled={items.length < 2}
          onClick={() => {
            selectDifferent(false);
            setOpen(true);
          }}
        >
          查看对比
        </button>
      </div>
      <ol className={styles.picks}>
        {items.map((r, i) => (
          <li key={r.url}>
            <b>{i + 1}</b>
            <span title={r.name}>{r.name}</span>
            <button
              className="em-icon-btn"
              aria-label={"移除已选 " + r.name}
              onClick={() => remove(r)}
            >
              <X />
            </button>
          </li>
        ))}
      </ol>
      {open && (
        <Dialog
          id="discover-compare"
          titleId="discover-compare-title"
          className={styles.dialog}
          onClose={() => setOpen(false)}
        >
          <header className={styles.head}>
            <h2 id="discover-compare-title">资源对比</h2>
            <label>
              <input
                type="checkbox"
                checked={different}
                onChange={(e) => selectDifferent(e.target.checked)}
              />
              只看差异
            </label>
            <button
              data-initial-focus
              className="em-icon-btn"
              aria-label="关闭资源对比"
              onClick={() => setOpen(false)}
            >
              <X />
            </button>
          </header>
          <div
            className={styles.scroll}
            role="region"
            aria-label="各项资源对比，可横向滚动"
            tabIndex={0}
          >
            <table aria-label="资源字段对比" data-columns={items.length}>
              <thead>
                <tr>
                  <th scope="col">资源</th>
                  {items.map((r, i) => (
                    <th scope="col" key={r.url}>
                      <a
                        href={r.url}
                        rel="noopener noreferrer"
                        target="_blank"
                        title={r.name + " · " + r.domain}
                      >
                        {i + 1}. {short(r.name, 58)} <ArrowUpRight size={14} />
                      </a>
                      <small>{short(r.domain, 60)}</small>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    {row.values.map((value, i) => (
                      <td key={i}>
                        <span aria-hidden="true" className={styles.rank}>
                          {i + 1}
                        </span>
                        <span dir="auto">{value}</span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {!visible.length && <p className="em-note">以上字段完全相同。</p>}
          </div>
          <footer className={styles.footer}>
            <p className="em-note">
              只对比来源提供的字段。笔记保留全部已选资源的链接、版本、许可、平台及来源记录，不含检索词或模型建议。
            </p>
            <button className="em-btn em-primary" onClick={save}>
              <NotebookPen />
              存为笔记
            </button>
          </footer>
        </Dialog>
      )}
    </section>
  );
}
