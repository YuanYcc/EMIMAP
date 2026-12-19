"use client";

import { useState } from "react";
import { CaptureButton } from "@/components/library/capture";
import {
  ArrowUp,
  ArrowUpRight,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  ArrowDownWideNarrow,
  Link2,
  Search,
  X,
} from "lucide-react";
import type { CountryBrief } from "@omnikit/shared";
import { BriefTranslation } from "./brief-translation";
import { BriefDates } from "./brief-dates";
import { periods, visibleArticles, type Period } from "@/lib/news/reading";
import { regionByCode } from "@/lib/geo/regions";
import { SourceReceipts } from "@/components/ui/source-receipts";

const authorization = {
  server: "授权模型",
  user: "个人模型",
  desktop: "本机模型",
};
const decision = {
  single: "重点报道",
  related: "共同国际议题",
  independent: "合并选读",
  unverified: "跨国选读",
};
const regionName = (code: string) => regionByCode.get(code)?.name ?? code;
export const attributionLicense =
  "https://creativecommons.org/licenses/by-sa/4.0/deed.zh-hans";

export type ReadBrief = (target: "feed" | "top") => void;

// 筛选、展开都只改变当前阅读视图。保留原始名次和引文，也不会再次调用模型或搜索服务。
export function BriefFeed({
  brief,
  read,
  extendRange,
}: {
  brief: CountryBrief;
  read: ReadBrief;
  extendRange: () => void;
}) {
  const [translations, showTranslations] = useState<Map<string, string>>(
    new Map(),
  );
  const [topic, setTopic] = useState("");
  const [region, setRegion] = useState("");
  const [search, setSearch] = useState("");
  const [latest, sortByDate] = useState(false);
  const [period, setPeriod] = useState<Period>();
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const { articles, situation, ai, regions } = brief;
  const topics = Array.from(new Set(articles.map((a) => a.topic)));
  const receipts = brief.receipts.some((r) => r.state !== "unavailable");
  const visible = visibleArticles(
    articles,
    { topic, region, search, latest, period },
    translations,
  );
  const allOpen =
    visible.length > 0 && visible.every(({ a }) => expanded.has(a.id));
  function clearFilters() {
    setTopic("");
    setRegion("");
    setPeriod(undefined);
    setSearch("");
  }
  function toggle(ids: string[], open: boolean) {
    setExpanded((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (open) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }
  function filter(code: string) {
    setRegion((previous) => (previous === code ? "" : code));
    setTopic("");
    read("feed");
  }
  return (
    <div id="country-brief">
      <section
        className="inspector-block news-overview"
        data-relation={situation.kind}
      >
        <div className="em-section-title">
          <h3>{decision[situation.kind]}</h3>
          <span className={"em-tag " + (ai.used ? "good" : "")}>
            {ai.used ? authorization[ai.via!] || "AI 筛选" : "规则排序"}
          </span>
        </div>
        <p>
          {ai.assessed && <strong>AI 关联判断 · </strong>}
          {situation.summary}
        </p>
        <BriefDates
          buckets={periods(articles)}
          active={period}
          choose={(p) => {
            setPeriod(p);
            read("feed");
          }}
        />
        {regions.length > 1 && articles.length > 0 && (
          <div
            className="news-coverage"
            role="group"
            aria-label="按涉及国家过滤，一条报道可涉及多个国家"
          >
            {regions.map((code) => {
              const count = articles.filter((a) =>
                a.regions.includes(code),
              ).length;
              const name = regionName(code);
              return (
                <button
                  key={code}
                  title={name + " · " + count + " 条报道，可同时涉及多个国家"}
                  aria-label={"筛选" + name + " · " + count + " 条"}
                  aria-pressed={region === code}
                  disabled={!count}
                  onClick={() => filter(code)}
                >
                  <span>{name}</span>
                  <b>{count}</b>
                  <i style={{ width: (count / articles.length) * 100 + "%" }} />
                </button>
              );
            })}
          </div>
        )}
        {regions.length > 1 &&
          articles.some(
            (a) =>
              a.regions.filter((code) => regions.includes(code)).length > 1,
          ) && (
            <p className="em-note">跨国报道计入各相关国家，列表只显示一次。</p>
          )}
        <p className="em-note">
          {ai.note}
          {ai.used && ai.model ? " · " + ai.model : ""}
        </p>
        <SourceReceipts items={brief.receipts} />
      </section>
      <section className="inspector-block news-feed" id="geo-news-feed">
        <div className="news-filter">
          <div className="em-section-title">
            <h3 tabIndex={-1} aria-live="polite">
              {topic || region || search.trim() || period
                ? "显示 " + visible.length + " / " + articles.length + " 条"
                : "入选 " + articles.length + " 条"}
            </h3>
            <div className="inline-actions">
              {topics.length > 1 && (
                <select
                  aria-label="筛选新闻分类"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                >
                  <option value="">全部主题</option>
                  {topics.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              )}
              {visible.length > 0 && (
                <button
                  className="em-icon-btn"
                  onClick={() =>
                    toggle(
                      visible.map(({ a }) => a.id),
                      !allOpen,
                    )
                  }
                  title={allOpen ? "收起全部" : "展开全部"}
                  aria-label={allOpen ? "收起全部报道" : "展开全部报道"}
                >
                  {allOpen ? <ChevronsDownUp /> : <ChevronsUpDown />}
                </button>
              )}
              <button
                className="em-icon-btn"
                aria-label="回到简报选区"
                title="回到选区"
                onClick={() => read("top")}
              >
                <ArrowUp />
              </button>
            </div>
          </div>
          {region && (
            <button
              className="em-tag blue"
              onClick={() => setRegion("")}
              aria-label={"取消筛选" + regionName(region)}
            >
              {regionName(region)}
              <X size={13} />
            </button>
          )}
          {period && (
            <button
              className="em-tag blue"
              onClick={() => setPeriod(undefined)}
              aria-label={"取消日期筛选 " + period.caption}
            >
              {period.caption}
              <X size={13} />
            </button>
          )}
        </div>
        {articles.length > 1 && (
          <div className="brief-find">
            <label>
              <Search size={15} />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                maxLength={120}
                aria-label="在入选报道中搜索"
                placeholder="搜标题、译文或来源"
              />
            </label>
            <button
              className="em-btn em-small"
              aria-pressed={latest}
              aria-label="按日期从新到旧排列"
              onClick={() => sortByDate(!latest)}
              title={latest ? "恢复原始名次" : "按日期从新到旧排列"}
            >
              <ArrowDownWideNarrow />
              {latest ? "最新优先" : "按日期"}
            </button>
          </div>
        )}
        {latest && (
          <p className="em-note">按事件或发布时间排列，序号为原始名次。</p>
        )}
        <BriefTranslation
          articles={articles}
          date={brief.generatedAt}
          total={brief.candidates}
          show={showTranslations}
        />
        {articles.length < 10 && (
          <p className="em-note">
            {!receipts
              ? "新闻索引暂未就绪，可稍后重试。"
              : "可核对的候选不足十条。"}
            {brief.range < 90 && (
              <button className="em-link" onClick={extendRange}>
                扩大到 90 天
              </button>
            )}
          </p>
        )}
        {articles.length > 0 && !visible.length && (
          <p className="em-note" role="status">
            没有符合当前条件的入选报道。{" "}
            <button className="em-link" onClick={clearFilters}>
              清除全部筛选
            </button>
          </p>
        )}
        <ol>
          {visible.map(({ a, i }) => {
            const translated = translations.get(a.id);
            const joint = situation.evidenceIds.includes(a.id);
            const open = expanded.has(a.id);
            const selected = regions.filter((code) => a.regions.includes(code));
            return (
              <li
                key={a.id}
                value={i + 1}
                data-news-id={a.id}
                data-leading={i < 3}
                data-joint={joint}
              >
                <b aria-hidden="true">{String(i + 1).padStart(2, "0")}</b>
                <article>
                  <div className="news-line">
                    {joint && (
                      <span className="em-tag blue">
                        <Link2 size={12} />
                        共同议题
                      </span>
                    )}
                    <span>{a.topic}</span>
                    <time dateTime={a.date}>
                      {a.date.slice(0, 10)}{" "}
                      {a.dateType === "event" ? "事件" : "发布"}
                    </time>
                  </div>
                  <h4>
                    <button
                      aria-expanded={open}
                      aria-controls={"news-detail-" + a.id}
                      onClick={() => toggle([a.id], !open)}
                    >
                      <span dir="auto">{a.title}</span>
                      <ChevronDown aria-hidden size={15} />
                    </button>
                  </h4>
                  {translated && (
                    <p className="news-bilingual">
                      <small className="news-translated">AI 译</small>
                      {translated}
                    </p>
                  )}
                  <div className="news-line news-byline">
                    <CaptureButton
                      icon
                      label={"将报道存入资料库 " + a.title}
                      draft={{
                        title: a.title,
                        source: { kind: "article", item: a },
                      }}
                    />
                    <a
                      href={a.url}
                      title={a.publisher + " · 阅读原报道"}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {a.publisher}
                      <ArrowUpRight size={13} />
                    </a>
                    {a.creditUrl && (
                      <a href={a.creditUrl} target="_blank" rel="noreferrer">
                        {a.source}
                      </a>
                    )}
                    {regions.length > 1 && (
                      <span>{selected.map(regionName).join("、")}</span>
                    )}
                  </div>
                  <div
                    id={"news-detail-" + a.id}
                    hidden={!open}
                    className="news-detail"
                  >
                    <p className="news-why">
                      <strong>
                        {a.pickedBy === "model" ? "AI 选读" : "规则选读"}
                      </strong>
                      {a.reason}
                    </p>
                    {a.author && <p className="news-line">{a.author}</p>}
                    {!!a.related?.length && (
                      <div className="news-related">
                        <span>相关报道</span>
                        {a.related.map((url) => (
                          <a
                            key={url}
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {new URL(url).hostname} ↗
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              </li>
            );
          })}
        </ol>
        <p className="muted">
          结果限于可用来源。事件摘自 Wikipedia
          贡献者的时事索引，文字经节选与整理，适用{" "}
          <a
            className="em-link"
            href={attributionLicense}
            target="_blank"
            rel="noreferrer"
          >
            CC BY-SA 4.0
          </a>
          。请核对原报道。
        </p>
      </section>
    </div>
  );
}
