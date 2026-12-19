"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Search,
  LocateFixed,
  ArrowRight,
  Globe2,
  MapPin,
  X,
  Loader2,
} from "lucide-react";
import {
  GeoCoordinateSchema,
  SOURCE_LABELS,
  type GeoSearchCandidate,
  type SourceReceipt,
} from "@omnikit/shared";
import { requestData, describeFailure } from "@/lib/client/api";
import { searchBuiltinGazetteer } from "@/lib/geo/atlas";
import { findRegions, matchRegion } from "@/lib/geo/regions";
import { keyFor, type Point } from "@/lib/geo/drawing";
import { useAppUI } from "@/components/providers/app-providers";

interface Props {
  place: Point;
  news: boolean;
  initialQuery?: string;
  select: (p: Point) => void;
  selectRegions: (codes: string[]) => void;
}
export function MapSearch({
  place,
  news,
  initialQuery,
  select,
  selectRegions,
}: Props) {
  const { ready } = useAppUI();
  const touched = useRef(false);
  const [query, setQuery] = useState(initialQuery ?? "");
  const [matches, setMatches] = useState<GeoSearchCandidate[]>([]);
  const [receipt, setReceipt] = useState<SourceReceipt>();
  const [working, setWorking] = useState(false);
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(-1);
  const [numbers, setNumbers] = useState(false);
  const [lat, setLat] = useState(String(place.latitude)),
    [lon, setLon] = useState(String(place.longitude));
  const [message, setMessage] = useState("");
  const active = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const key = keyFor(place);
  function reset(close = true) {
    active.current?.abort();
    setWorking(false);
    setMessage("");
    setMatches([]);
    setReceipt(undefined);
    setIndex(-1);
    if (close) {
      setOpen(false);
      setNumbers(false);
    }
  }
  useEffect(() => {
    reset();
    setLat(String(place.latitude));
    setLon(String(place.longitude));
  }, [key, news]);
  const regions = findRegions(query).slice(0, 6);
  const suggestions = matches.length
    ? []
    : searchBuiltinGazetteer(query).slice(0, 4);
  const list = matches.length ? matches : suggestions;
  function choose(target: number) {
    const region = regions[target],
      candidate = list[target - regions.length];
    if (!region && !candidate) return;
    reset();
    setQuery("");
    if (region) selectRegions([region.code]);
    if (candidate) select(candidate);
    input.current?.blur();
  }

  async function search(text: string) {
    reset(false);
    const q = text.trim();
    if (!q) return;
    const local = searchBuiltinGazetteer(q)[0];
    if (local?.source === "coordinate") {
      setQuery("");
      select(local);
      input.current?.blur();
      return;
    }
    const parts = q
      .split(/[、,，;；]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const hits = parts.map(matchRegion);
    if (hits.length && hits.every(Boolean)) {
      setQuery("");
      setOpen(false);
      selectRegions([...new Set(hits.map((r) => r!.code))]);
      input.current?.blur();
      return;
    }
    if (hits.length > 1 && hits.some(Boolean)) {
      setOpen(true);
      setMessage("有未识别的国家名称，请逐个添加。");
      return;
    }
    if (/^[\d+\-.,，\s]+$/.test(q) && !searchBuiltinGazetteer(q).length) {
      setOpen(true);
      setMessage("请按纬度、经度顺序输入。纬度范围 ±90°，经度范围 ±180°。");
      return;
    }
    setWorking(true);
    setOpen(true);
    const ctrl = new AbortController();
    active.current = ctrl;
    try {
      const found = await requestData<{
        items: GeoSearchCandidate[];
        receipt: SourceReceipt;
      }>("/api/geo/search?q=" + encodeURIComponent(q), { signal: ctrl.signal });
      if (ctrl.signal.aborted) return;
      setMatches(found.items);
      setReceipt(found.receipt);
      const first = found.items[0];
      if (first) {
        if (
          found.items.length === 1 ||
          first.source === "coordinate" ||
          first.name.split(" (")[0]!.toLowerCase() === q.toLowerCase()
        ) {
          select(first);
          setOpen(false);
          setQuery("");
          input.current?.blur();
        } else setOpen(true);
      } else setMessage("没有匹配的地点，可尝试全名或经纬度。");
    } catch (e) {
      if (ctrl.signal.aborted) return;
      const fallback = searchBuiltinGazetteer(q);
      if (fallback[0]) select(fallback[0]);
      setMatches(fallback);
      setMessage(fallback.length ? "仅显示本地工程节点。" : describeFailure(e));
    } finally {
      if (!ctrl.signal.aborted) setWorking(false);
    }
  }

  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (!wrap.current?.contains(event.target as Node)) reset();
    };
    document.addEventListener("pointerdown", close);
    const timer = initialQuery
      ? setTimeout(() => {
          if (!touched.current) void search(initialQuery);
        }, 120)
      : undefined;
    return () => {
      clearTimeout(timer);
      active.current?.abort();
      document.removeEventListener("pointerdown", close);
    };
    // 路由参数更改时由页面重新挂载此控件。
  }, []);

  function jump(e: FormEvent) {
    e.preventDefault();
    const parsed = GeoCoordinateSchema.safeParse({ lat, lon });
    if (!parsed.success) {
      setMessage("请输入十进制经纬度，纬度范围 ±90°，经度范围 ±180°。");
      return;
    }
    reset();
    setQuery("");
    select({ latitude: parsed.data.lat, longitude: parsed.data.lon });
  }
  const length = regions.length + list.length;
  const show = open && !!(length || working || message);
  return (
    <div
      className="map-search"
      ref={wrap}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          reset();
          input.current?.focus();
        }
      }}
    >
      <form
        className="glass"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (index >= 0 && show) choose(index);
          else void search(query);
        }}
      >
        <Search size={18} />
        <input
          type="search"
          autoComplete="off"
          ref={input}
          disabled={!ready}
          id="geo-search-input"
          aria-busy={!ready}
          aria-label="地点与国家"
          placeholder={
            news ? "输入国家，多个用逗号分隔" : "搜索国家、城市或经纬度"
          }
          value={query}
          role="combobox"
          aria-autocomplete="list"
          aria-controls="geo-results"
          aria-expanded={show}
          aria-activedescendant={
            show && index >= 0 ? "geo-option-" + index : undefined
          }
          maxLength={140}
          onChange={(e) => {
            touched.current = true;
            reset(false);
            setQuery(e.target.value);
            setNumbers(false);
            setOpen(true);
          }}
          onFocus={() => {
            setOpen(true);
            setNumbers(false);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (length && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
              e.preventDefault();
              setOpen(true);
              const next =
                e.key === "ArrowDown"
                  ? (index + 1) % length
                  : index <= 0
                    ? length - 1
                    : index - 1;
              setIndex(next);
              document
                .getElementById("geo-option-" + next)
                ?.scrollIntoView({ block: "nearest" });
            }
          }}
        />
        {query && (
          <button
            type="button"
            aria-label="清除搜索"
            className="em-icon-btn"
            onClick={() => {
              reset();
              setQuery("");
              input.current?.focus();
            }}
          >
            <X />
          </button>
        )}
        <button
          type="button"
          className="em-icon-btn"
          aria-label="输入经纬度"
          title="输入经纬度"
          aria-expanded={numbers}
          onClick={() => {
            reset();
            setNumbers(!numbers);
          }}
        >
          <LocateFixed />
        </button>
        <button
          id="geo-search-btn"
          className="em-btn em-primary"
          disabled={!query.trim() || working}
          aria-label="定位检索"
        >
          {working ? <Loader2 className="animate-spin" /> : <ArrowRight />}
        </button>
      </form>
      {show && (
        <div className="geo-result-list em-panel">
          <div id="geo-results" role="listbox" aria-label="地图搜索结果">
            {regions.map((region, i) => (
              <button
                role="option"
                aria-selected={index === i}
                key={region.code}
                id={"geo-option-" + i}
                onClick={() => choose(i)}
              >
                <Globe2 />
                <span>
                  <strong>{region.name}</strong>
                  <small>{region.english}</small>
                </span>
                <span className="em-tag blue">国家简报</span>
              </button>
            ))}
            {list.map((row, n) => {
              const i = n + regions.length;
              return (
                <button
                  key={row.id}
                  role="option"
                  aria-selected={index === i}
                  id={"geo-option-" + i}
                  onClick={() => choose(i)}
                >
                  <MapPin />
                  <span>
                    <strong>{row.name}</strong>
                    <small>{row.displayName}</small>
                  </span>
                  <span className="em-tag">
                    {
                      {
                        openstreetmap: "OSM",
                        builtin_gazetteer: "工程节点",
                        coordinate: "坐标",
                        natural_earth: "地名索引",
                      }[row.source]
                    }
                  </span>
                </button>
              );
            })}
          </div>
          {receipt && (
            <small>
              {receipt.source} · {SOURCE_LABELS[receipt.state]}
            </small>
          )}
          {(message || working) && (
            <p role="status">{working ? "正在检索地点…" : message}</p>
          )}
        </div>
      )}
      {numbers && (
        <form onSubmit={jump} className="geo-numbers em-panel">
          <label className="em-label">
            纬度
            <input
              className="em-control"
              id="geo-lat-input"
              value={lat}
              onChange={(e) => setLat(e.target.value)}
            />
          </label>
          <label className="em-label">
            经度
            <input
              className="em-control"
              id="geo-lon-input"
              value={lon}
              onChange={(e) => setLon(e.target.value)}
            />
          </label>
          <button id="geo-coord-go-btn" className="em-btn em-primary">
            直达
          </button>
          {message && <p role="alert">{message}</p>}
        </form>
      )}
    </div>
  );
}
