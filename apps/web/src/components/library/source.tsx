"use client";

import Link from "next/link";
import { useState } from "react";
import {
  canCompareNative,
  nativeCaption,
  nativeRows,
  type NativeSample,
} from "@/lib/bench/native";
import {
  ArrowUpRight,
  ChevronRight,
  ExternalLink,
  FileSearch,
  Globe2,
  Map,
  MapPin,
  Route,
} from "lucide-react";
import { dateUTC } from "@/lib/client/api";
import { degrees } from "@/lib/geo/drawing";
import { routeModeLabels } from "@/lib/geo/route";
import type { Article, Brief, Entry } from "@/lib/library/model";
import {
  changesSince,
  priorBrief,
  regionNames,
  routeReading,
} from "@/lib/library/report";
import { metricLabels } from "@/lib/bench/labels";

function ArticleDetails({ item, added }: { item: Article; added?: boolean }) {
  return (
    <article className="library-article">
      <div className="library-meta">
        {added && <span className="em-tag good">新入选</span>}
        <span>{item.topic}</span>
        <time>
          {item.date.slice(0, 10)} {item.dateType === "event" ? "事件" : "发布"}
        </time>
      </div>
      <a
        className="library-headline"
        href={item.url}
        target="_blank"
        rel="noopener noreferrer"
        dir="auto"
      >
        {item.title} <ArrowUpRight size={15} />
      </a>
      <p className="em-note">
        {item.publisher} · {item.author && item.author + " · "}
        {item.creditUrl ? (
          <a
            href={item.creditUrl}
            className="em-link"
            target="_blank"
            rel="noopener noreferrer"
          >
            {item.source} <ExternalLink size={12} />
          </a>
        ) : (
          item.source
        )}
      </p>
      <p className="library-why">
        {regionNames(item.regions)} ·{" "}
        {item.pickedBy === "model" ? "AI 选读" : "规则选读"} · {item.reason}
      </p>
    </article>
  );
}
function BriefDetails({ brief, previous }: { brief: Brief; previous?: Brief }) {
  const diff = previous && changesSince(previous.articles, brief.articles);
  return (
    <>
      <div className="library-callout">
        <strong>
          <Globe2 size={16} /> {regionNames(brief.regions)} · {brief.range} 天
        </strong>
        <p>{brief.summary}</p>
        <span>
          {dateUTC(brief.generatedAt)} ·{" "}
          {brief.selection === "model" ? "AI 参与" : "规则排序"} · 从{" "}
          {brief.candidates} 条候选中入选 {brief.articles.length} 条
        </span>
        <Link
          className="em-link"
          href={
            "/map?countries=" +
            brief.regions.join(",") +
            "&range=" +
            brief.range +
            "&public=1"
          }
        >
          重新查看公开简报 <ChevronRight size={14} />
        </Link>
      </div>
      {diff && previous ? (
        <div className="library-diff">
          <h3>
            <FileSearch size={16} />
            对比 {dateUTC(previous.generatedAt, true)} 的选读
          </h3>
          <p>
            新入选 {diff.added.length} · 仍在列 {diff.retained} · 本次未入选{" "}
            {diff.dropped.length}
          </p>
          {diff.dropped.length > 0 && (
            <details>
              <summary>查看本次未入选的报道</summary>
              {diff.dropped.map((a) => (
                <ArticleDetails key={a.url} item={a} />
              ))}
            </details>
          )}
          <small>
            仅比较两次选读的原文链接。来源覆盖、时间窗和筛选方式均可能影响结果。
          </small>
        </div>
      ) : (
        <p className="em-note">
          下次把相同选区和天数的简报存入此项目，可对比入选报道的变化。
        </p>
      )}
      {brief.articles.map((a) => (
        <ArticleDetails key={a.url} item={a} added={diff?.added.includes(a)} />
      ))}
    </>
  );
}

function NativeDetails({
  entry,
  sample,
  items,
}: {
  entry: Entry;
  sample: NativeSample;
  items: Entry[];
}) {
  const [selected, select] = useState("");
  const peers = items
    .flatMap((row) =>
      row.id !== entry.id &&
      row.project === entry.project &&
      row.source.kind === "native" &&
      canCompareNative(sample, row.source.sample)
        ? [{ id: row.id, title: row.title, sample: row.source.sample }]
        : [],
    )
    .sort((a, b) => b.sample.at - a.sample.at);
  const reference = peers.find((row) => row.id === selected)?.sample;
  return (
    <>
      <div className="library-callout">
        <strong>{nativeCaption(sample)}</strong>
        {peers.length > 0 ? (
          <label className="em-label">
            同项目参照
            <select
              className="em-control"
              value={reference ? selected : ""}
              onChange={(e) => select(e.target.value)}
            >
              <option value="">仅看本次</option>
              {peers.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.title} · {nativeCaption(row.sample)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p>在此项目中再导入一份同套件、同运行环境的读数，即可选择参照。</p>
        )}
        {reference && <span>参照 · {nativeCaption(reference)}</span>}
        <span>
          来自本机导入文件，未经站点验证。请自行确认设备、运行环境、温度和负载适合比较。未完成和跳过的项都显示为无读数。
        </span>
      </div>
      <ul className="library-scores library-native" aria-live="polite">
        {nativeRows(sample, reference).map((row) => (
          <li key={row.key}>
            <div>
              {row.label}
              {row.previous && <small>参照 {row.previous}</small>}
            </div>
            <b>
              {row.value}
              {row.delta && <small>{row.delta}</small>}
            </b>
          </li>
        ))}
      </ul>
      <p className="library-why">
        {sample.suite === "Android-1"
          ? "离屏图形为 256 × 256，临时文件写入为 8 MiB。"
          : "临时文件为 32 MiB，读取可能命中系统缓存。"}{" "}
        原生读数与浏览器测试独立，不参与榜单。
      </p>
    </>
  );
}

export function EntrySource({
  entry,
  items,
}: {
  entry: Entry;
  items: Entry[];
}) {
  const source = entry.source;
  switch (source.kind) {
    case "note":
      return null;
    case "resource":
      return (
        <>
          <div className="library-callout">
            <strong>{source.name}</strong>
            <span>{source.publisher}</span>
            <p>{source.summary}</p>
            <a
              href={source.url}
              className="em-link"
              target="_blank"
              rel="noopener noreferrer"
            >
              打开 {new URL(source.url).hostname} <ExternalLink size={14} />
            </a>
          </div>
          <dl className="library-facts">
            {source.version && (
              <>
                <dt>版本或更新</dt>
                <dd>{source.version}</dd>
              </>
            )}
            {source.license && (
              <>
                <dt>许可或价格</dt>
                <dd>{source.license}</dd>
              </>
            )}
            {source.basis && (
              <>
                <dt>收录依据</dt>
                <dd>{source.basis}</dd>
              </>
            )}
          </dl>
        </>
      );
    case "brief":
    case "article":
      return (
        <>
          {source.kind === "brief" ? (
            <BriefDetails brief={source} previous={priorBrief(items, entry)} />
          ) : (
            <ArticleDetails item={source.item} />
          )}
          <p className="library-why">
            时事索引节选及整理来自 Wikipedia 贡献者，适用{" "}
            <a
              className="em-link"
              href="https://creativecommons.org/licenses/by-sa/4.0/"
              target="_blank"
              rel="noreferrer"
            >
              CC BY-SA 4.0
            </a>
            。其余报道归各自发布者。
          </p>
        </>
      );
    case "place":
    case "route": {
      const route = source.kind === "route";
      const points = route ? source.points : [source.point];
      const reading = route ? routeReading(source) : undefined;
      return (
        <>
          <div className="library-callout">
            <strong>
              {route ? <Route size={17} /> : <MapPin size={17} />}
              {route
                ? routeModeLabels[source.mode] +
                  " · " +
                  points.length +
                  " 个地点"
                : source.point.name}
            </strong>
            {reading?.overview && <p>{reading.overview}</p>}
            <Link className="em-link" href={"/map#library=" + entry.id}>
              <Map size={15} />
              {route ? "在地图恢复测距" : "在地图查看地点"}{" "}
              <ChevronRight size={14} />
            </Link>
          </div>
          <ol className="library-route">
            {points.map((p, i) => (
              <li key={i}>
                <b>{i + 1}</b>
                <div>
                  <strong>{p.name}</strong>
                  <small>{p.country}</small>
                  <code>{degrees(p)}</code>
                </div>
              </li>
            ))}
          </ol>
          {reading && reading.lines.length > 0 && (
            <details className="library-legs">
              <summary>各段距离和初始方位角</summary>
              {reading.lines.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </details>
          )}
          <p className="em-note">
            WGS84 ·
            纬度、经度。名称来自保存时的记录。恢复到地图后可重新测距或导出
            GeoJSON。
          </p>
        </>
      );
    }
    case "native":
      return (
        <NativeDetails
          key={entry.id}
          entry={entry}
          sample={source.sample}
          items={items}
        />
      );
    case "benchmark":
      return (
        <>
          <div className="library-callout">
            <strong>浏览器测试 · {source.results.length} 条</strong>
            <p>
              仅记录项目、读数、耗时和测试时间。不同设备、负载和并发环境的读数不能直接比较。
            </p>
          </div>
          <ol className="library-scores">
            {source.results.map((r, i) => {
              const suite = metricLabels[r.metric];
              return (
                <li key={i}>
                  <div>
                    {suite.label}
                    <small>
                      {dateUTC(r.at, true)} · {r.durationMs.toFixed(1)} ms
                    </small>
                  </div>
                  <b>
                    {r.value.toLocaleString("zh-CN", {
                      maximumFractionDigits: 2,
                    })}{" "}
                    {suite.unit}
                  </b>
                </li>
              );
            })}
          </ol>
        </>
      );
  }
}
