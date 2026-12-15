"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  CheckCircle2,
  Globe2,
  MapPin,
  X,
  ChevronDown,
  ChevronUp,
  Newspaper,
} from "lucide-react";
import {
  resolveClientAIRequestParams,
  type GeoAnalyzeResponse,
  type GeoQueryHistoryItem,
  type ReverseGeocodeResult,
  type SavedPlaceItem,
} from "@omnikit/shared";
import { requestData, describeFailure } from "@/lib/client/api";
import { atlasPlace } from "@/lib/geo/atlas";
import { regionByCode } from "@/lib/geo/regions";
import {
  keyFor,
  cleanPoint,
  type ComparePlace,
  type Point,
} from "@/lib/geo/drawing";
import { replayQuestion } from "@/lib/geo/reports";
import { useAppUI } from "@/components/providers/app-providers";
import { CountryPanel } from "./country-brief";
import { MapViewport } from "./map-viewport";
import { MapSearch } from "./map-search";
import { PlaceInspector, defaultQuery } from "./place-inspector";
import { PlaceNotebook, type NotebookTab } from "./place-notebook";
import "./map.css";

const QUICK_HUB_PRESETS = [
  { label: "上海", lat: 31.2304, lon: 121.4737 },
  { label: "深圳", lat: 22.5431, lon: 114.0579 },
  { label: "东京", lat: 35.6762, lon: 139.6503 },
  { label: "旧金山/硅谷", lat: 37.7749, lon: -122.4194 },
  { label: "伦敦", lat: 51.5074, lon: -0.1278 },
  { label: "新加坡", lat: 1.3521, lon: 103.8198 },
  { label: "法兰克福", lat: 50.1109, lon: 8.6821 },
  { label: "珠穆朗玛峰", lat: 27.9881, lon: 86.925 },
];
const SHORTCUTS = [
  "CN",
  "US",
  "JP",
  "GB",
  "DE",
  "FR",
  "BR",
  "IN",
  "AU",
  "KR",
  "RU",
  "CA",
];

interface WorkspaceProps {
  initialPlace: ReverseGeocodeResult;
  initialSavedPlaces: SavedPlaceItem[];
  initialHistory: GeoQueryHistoryItem[];
  initialQuery?: string;
  initialCountries: string[];
  initialNews: boolean;
  sameOrigin: boolean;
  storageError?: boolean;
}

export function MapWorkspace({
  initialPlace,
  initialSavedPlaces,
  initialHistory,
  initialQuery,
  initialCountries,
  initialNews,
  sameOrigin,
  storageError,
}: WorkspaceProps) {
  const { aiSettings } = useAppUI();
  const [selectedPlace, setSelectedPlace] = useState(initialPlace);
  const [focus, setFocus] = useState<Point>();
  const [savedPlaces, setSavedPlaces] = useState(initialSavedPlaces);
  const [historyList, setHistoryList] = useState(initialHistory);
  const [compareList, setCompareList] = useState<ComparePlace[]>([
    initialPlace,
  ]);
  const [loadingReverse, setLoadingReverse] = useState(false);
  const [savingPlace, setSavingPlace] = useState(false);
  const [notice, setNotice] = useState("");
  const [errorBanner, setErrorBanner] = useState("");
  const [question, setQuestion] = useState<string>(defaultQuery);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisResult, setAnalysisResult] =
    useState<GeoAnalyzeResponse | null>(null);
  const [historical, setHistorical] = useState(false);
  const [activeBottomTab, setActiveBottomTab] = useState<NotebookTab>("saved");
  const [countries, setCountries] = useState(initialCountries);
  const [news, setNews] = useState(initialNews);
  const [interactive, setInteractive] = useState(sameOrigin);
  const [extended, setExtended] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  const selectionRevision = useRef(0);
  const reverseRequest = useRef<AbortController | null>(null);
  const analysisRequest = useRef<AbortController | null>(null);
  const regionLookups = useRef(new Set<AbortController>());
  const historyRevision = useRef(0);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4200);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(
    () => () => {
      reverseRequest.current?.abort();
      analysisRequest.current?.abort();
      regionLookups.current.forEach((c) => c.abort());
    },
    [],
  );
  function showTab(type: NotebookTab) {
    setActiveBottomTab(type);
    requestAnimationFrame(() => {
      const panel = scroll.current,
        node = document.getElementById("geo-notebook");
      if (panel && node && panel.scrollHeight > panel.clientHeight)
        panel.scrollTop +=
          node.getBoundingClientRect().top -
          panel.getBoundingClientRect().top -
          8;
    });
  }
  function readBrief(target: "top" | "feed") {
    const feed = target === "feed";
    if (
      window.matchMedia(
        "(max-width: 1050px) and (min-height: 526px), (max-width: 659px)",
      ).matches
    )
      setExtended(feed);
    requestAnimationFrame(() => {
      const panel = scroll.current;
      const block = document.getElementById(
        feed ? "geo-news-feed" : "news-panel",
      );
      if (!panel || !block) return;
      panel.scrollTop = feed
        ? panel.scrollTop +
          block.getBoundingClientRect().top -
          panel.getBoundingClientRect().top
        : 0;
      block
        .querySelector<HTMLElement>(feed ? "h3" : "h2")
        ?.focus({ preventScroll: true });
    });
  }
  function switchMode(next: boolean) {
    setNews(next);
    setErrorBanner("");
    setNotice("");
    if (!next) regionLookups.current.forEach((c) => c.abort());
    if (scroll.current) scroll.current.scrollTop = 0;
  }
  const selectCoordinates = useCallback(
    async (point: Point, fly = true, refresh = false) => {
      const p = cleanPoint(point.latitude, point.longitude);
      const revision = ++selectionRevision.current;
      const cancel = new AbortController();
      reverseRequest.current?.abort();
      reverseRequest.current = cancel;
      analysisRequest.current?.abort();
      setAnalyzing(false);
      setHistorical(false);
      setAnalysisResult(null);
      if (!refresh || historical)
        setSelectedPlace(atlasPlace(p.latitude, p.longitude));
      if (fly) setFocus(p);
      setLoadingReverse(true);
      switchMode(false);
      try {
        const result = await requestData<ReverseGeocodeResult>(
          "/api/geo/reverse?lat=" +
            p.latitude +
            "&lon=" +
            p.longitude +
            (refresh ? "&refresh=1" : ""),
          { signal: cancel.signal },
        );
        if (revision !== selectionRevision.current) return;
        setSelectedPlace(result);
        if (refresh && result.receipt?.issue)
          setNotice("在线地址不可用，保留本地地理信息。");
      } catch {
        if (!cancel.signal.aborted)
          setNotice("地点服务暂时不可用，已保留原始选点和本地资料。");
      } finally {
        if (revision === selectionRevision.current) setLoadingReverse(false);
      }
    },
    [historical],
  );

  function changeCountries(next: string[], toggle = false) {
    const valid = next.filter((c) => regionByCode.has(c));
    if (!valid.length) {
      setNotice("没有识别到国家或地区，请在陆地上选点或输入名称。");
      return;
    }
    setInteractive(true);
    switchMode(true);
    setCountries((old) => {
      const merged = new Set(old);
      for (const code of valid) {
        if (toggle && news && merged.has(code)) merged.delete(code);
        else merged.add(code);
      }
      const list = Array.from(merged);
      if (list.join() === old.join() || list.length > 5) return old;
      return list;
    });
    const size = new Set([...countries, ...valid]).size;
    if (size > 5) setErrorBanner("最多选择 5 个国家或地区，移除一个后再添加。");
  }
  async function selectOnMap(point: Point, fly: boolean, code?: string) {
    if (!news) {
      void selectCoordinates(point, fly);
      return;
    }
    if (code) {
      changeCountries([code], true);
      return;
    }
    const pending = new AbortController();
    regionLookups.current.add(pending);
    try {
      const found = await requestData<ReverseGeocodeResult>(
        "/api/geo/reverse?local=1&lat=" +
          point.latitude +
          "&lon=" +
          point.longitude,
        { signal: pending.signal },
      );
      if (!pending.signal.aborted) changeCountries([found.countryCode], true);
    } catch (e) {
      if (!pending.signal.aborted) setErrorBanner(describeFailure(e));
    } finally {
      regionLookups.current.delete(pending);
    }
  }
  const alreadyCompared = compareList.some(
    (p) => keyFor(p) === keyFor(selectedPlace),
  );
  function addCompare() {
    if (!alreadyCompared) {
      if (compareList.length >= 4) {
        setErrorBanner("测距已满 4 个点，请先移除一个。");
        showTab("compare");
        return;
      }
      setCompareList((list) => [...list, selectedPlace]);
    }
    showTab("compare");
  }
  async function save(note: string) {
    const place = selectedPlace;
    const revision = selectionRevision.current;
    if (
      savedPlaces.some(
        (p) => keyFor(p) === keyFor(place) && (p.notes || "") === note.trim(),
      )
    ) {
      setNotice("该坐标与备注已在收藏中。");
      showTab("saved");
      return true;
    }
    setSavingPlace(true);
    setErrorBanner("");
    try {
      const created = await requestData<SavedPlaceItem>("/api/geo/places", {
        body: {
          name: place.name,
          latitude: place.latitude,
          longitude: place.longitude,
          country: place.country,
          adminArea: place.adminArea,
          notes: note.trim() || undefined,
          osmMetadata: {
            displayName: place.displayName.slice(0, 300),
            timezoneEstimate: place.timezoneEstimate,
            dataMode: place.dataMode,
          },
        },
      });
      setSavedPlaces((prev) => [created, ...prev]);
      if (revision === selectionRevision.current) {
        setNotice("已收藏 " + created.name);
        showTab("saved");
      }
      return true;
    } catch (e) {
      setErrorBanner(describeFailure(e));
      return false;
    } finally {
      setSavingPlace(false);
    }
  }
  async function analyze(e: FormEvent) {
    e.preventDefault();
    if (!question.trim() || analyzing) return;
    const revision = selectionRevision.current;
    const ctrl = new AbortController();
    analysisRequest.current = ctrl;
    setErrorBanner("");
    setAnalyzing(true);
    setAnalysisResult(null);
    try {
      const result = await requestData<GeoAnalyzeResponse>("/api/geo/analyze", {
        signal: ctrl.signal,
        timeout: 75000,
        body: {
          latitude: selectedPlace.latitude,
          longitude: selectedPlace.longitude,
          placeName: selectedPlace.name,
          question: question.trim(),
          ...resolveClientAIRequestParams(aiSettings),
        },
      });
      if (revision !== selectionRevision.current || ctrl.signal.aborted) return;
      setAnalysisResult(result);
      setHistorical(false);
      const version = ++historyRevision.current;
      try {
        const history = await requestData<{ items: GeoQueryHistoryItem[] }>(
          "/api/geo/history",
        );
        if (version === historyRevision.current) setHistoryList(history.items);
      } catch {
        setErrorBanner("分析已保存，历史列表更新失败。刷新后可查看记录。");
      }
    } catch (error) {
      if (!ctrl.signal.aborted) setErrorBanner(describeFailure(error));
    } finally {
      if (revision === selectionRevision.current) setAnalyzing(false);
    }
  }
  function replay(item: GeoQueryHistoryItem) {
    ++selectionRevision.current;
    reverseRequest.current?.abort();
    analysisRequest.current?.abort();
    setAnalyzing(false);
    setLoadingReverse(false);
    const record = replayQuestion(item);
    setSelectedPlace(record.place);
    setHistorical(true);
    setAnalysisResult(record);
    setQuestion(item.prompt);
    setFocus(record.place);
    switchMode(false);
  }
  return (
    <div className={"geo-workspace" + (extended ? " extended" : "")}>
      <h1 className="sr-only">全球地图与 AI 空间分析</h1>
      <div className="geo-body">
        <MapViewport
          place={selectedPlace}
          focus={focus}
          saved={savedPlaces}
          compare={compareList}
          countries={countries}
          news={news}
          onSelect={selectOnMap}
          onRegion={(code) => changeCountries([code], true)}
        >
          <MapSearch
            initialQuery={initialQuery}
            place={selectedPlace}
            news={news}
            select={selectCoordinates}
            selectRegions={changeCountries}
          />
          {news && !!countries.length && (
            <div className="geo-region-count glass">
              {countries.map((c) => regionByCode.get(c)?.name).join(" · ")}
            </div>
          )}
        </MapViewport>
        <div className="geo-strip">
          <span>
            <Globe2 size={15} />
            {news ? "常用国家" : "工程节点"}
          </span>
          <div>
            {news
              ? SHORTCUTS.map((c) => (
                  <button
                    key={c}
                    data-country-shortcut={c}
                    aria-pressed={countries.includes(c)}
                    onClick={() => changeCountries([c], true)}
                  >
                    {regionByCode.get(c)?.name}
                  </button>
                ))
              : QUICK_HUB_PRESETS.map((h) => (
                  <button
                    type="button"
                    key={h.label}
                    data-quick-hub={h.label}
                    aria-pressed={
                      keyFor(selectedPlace) ===
                      keyFor({ latitude: h.lat, longitude: h.lon })
                    }
                    onClick={() =>
                      void selectCoordinates({
                        latitude: h.lat,
                        longitude: h.lon,
                      })
                    }
                  >
                    {h.label}
                  </button>
                ))}
          </div>
        </div>
      </div>
      <aside className="geo-inspector" aria-label="地图信息面板">
        <div className="geo-inspector-head">
          <button
            id="geo-place-mode"
            aria-pressed={!news}
            onClick={() => switchMode(false)}
          >
            <MapPin />
            地点分析
          </button>
          <button
            id="geo-news-mode"
            aria-pressed={news}
            onClick={() => {
              setInteractive(true);
              switchMode(true);
            }}
          >
            <Newspaper />
            国家简报{!!countries.length && <span>{countries.length}</span>}
          </button>
          <button
            className="em-icon-btn geo-view-toggle"
            aria-label={extended ? "展开地图" : "展开信息面板"}
            onClick={() => setExtended(!extended)}
          >
            {extended ? <ChevronDown /> : <ChevronUp />}
          </button>
        </div>
        {(notice || errorBanner) && (
          <div
            className={errorBanner ? "em-alert" : "em-info"}
            role={errorBanner ? "alert" : "status"}
            id={errorBanner ? "geo-error-banner" : "geo-banner-notice"}
          >
            {!errorBanner && <CheckCircle2 size={15} />}
            {errorBanner || notice}
            <button
              aria-label="关闭提示"
              onClick={() => {
                setErrorBanner("");
                setNotice("");
              }}
            >
              <X size={14} />
            </button>
          </div>
        )}
        <div className="geo-inspector-scroll" ref={scroll}>
          {storageError && (
            <p className="em-alert">
              数据库暂不可用。可以继续浏览底图和地理信息，恢复后请刷新收藏和历史。
            </p>
          )}
          <CountryPanel
            read={readBrief}
            codes={countries}
            active={news}
            interactive={interactive}
            selectRegions={changeCountries}
            remove={(code) => {
              setInteractive(true);
              setErrorBanner("");
              setCountries((old) =>
                code ? old.filter((c) => c !== code) : [],
              );
            }}
          />
          <div hidden={news}>
            <PlaceInspector
              key={keyFor(selectedPlace)}
              place={selectedPlace}
              refreshing={loadingReverse}
              refresh={() => void selectCoordinates(selectedPlace, false, true)}
              select={selectCoordinates}
              region={(code) => changeCountries([code])}
              saving={savingPlace}
              save={save}
              added={alreadyCompared}
              add={addCompare}
              busy={analyzing}
              question={question}
              setQuestion={setQuestion}
              ask={analyze}
              answer={analysisResult}
              historical={historical}
            />
            <PlaceNotebook
              tab={activeBottomTab}
              onTab={setActiveBottomTab}
              place={selectedPlace}
              saved={savedPlaces}
              history={historyList}
              compare={compareList}
              answer={analysisResult}
              select={selectCoordinates}
              replay={replay}
              changeCompare={setCompareList}
              onRemoved={(tab, id) => {
                if (tab === "saved")
                  setSavedPlaces((old) => old.filter((p) => p.id !== id));
                else {
                  historyRevision.current++;
                  setHistoryList((old) => old.filter((r) => r.id !== id));
                  if (analysisResult?.historyId === id) {
                    setAnalysisResult(null);
                    setHistorical(false);
                    setQuestion(defaultQuery);
                  }
                }
                setNotice("已移除记录");
              }}
            />
          </div>
        </div>
      </aside>
    </div>
  );
}
