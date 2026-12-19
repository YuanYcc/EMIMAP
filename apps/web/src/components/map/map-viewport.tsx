"use client";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  Map as GeoMap,
  GeoJSONSource,
  FilterSpecification,
} from "maplibre-gl";
import {
  Crosshair,
  Globe2,
  Layers3,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  RotateCcw,
  Ruler,
  X,
} from "lucide-react";
import type { ReverseGeocodeResult, SavedPlaceItem } from "@omnikit/shared";
import {
  buildEmbeddedMapStyle,
  mapWorldBounds,
  mapMinZoom,
  mapMaxZoom,
  streetZoom,
} from "@/lib/geo/map-style";
import {
  type Point,
  type ComparePlace,
  cleanPoint,
  clamp,
  viewRect,
  zoomView,
  WORLD,
  distanceTraces,
} from "@/lib/geo/drawing";
import { useAppUI } from "@/components/providers/app-providers";
import { CountryHover } from "./country-hover";
import { AtlasLabels } from "./atlas-labels";
import { SvgAtlas } from "./svg-atlas";
import { useRouteDrawing } from "./route-tools";
import type { RouteMode } from "@/lib/geo/route";
import type { DistanceUnit } from "@/lib/geo/route-metrics";
import { frameRoute, routeBounds } from "@/lib/geo/route-view";

interface Props {
  place: ReverseGeocodeResult;
  saved: SavedPlaceItem[];
  compare: ComparePlace[];
  routeMode?: RouteMode;
  unit: DistanceUnit;
  fitRevision?: number;
  onMeasure?: (next: ComparePlace[]) => void;
  news: boolean;
  countries: string[];
  focus?: Point;
  onSelect: (point: Point, fly: boolean, code?: string) => void;
  onRegion: (code: string) => void;
  children: ReactNode;
}
// 初次加载或切换主题均从离线图层开始，随后按用户选择恢复街道图。
function localStyle(dark: boolean) {
  const style = buildEmbeddedMapStyle(dark);
  const streets = style.layers.find((layer) => layer.id === "osm-streets");
  if (streets?.type === "raster") streets.layout = { visibility: "none" };
  return style;
}
const worldPadding = { top: 72, left: 16, right: 16, bottom: 42 };
const mapCenter = (point: Point): [number, number] => [
  point.longitude,
  clamp(point.latitude, -85.05, 85.05),
];
const reduceMotion = () =>
  window.matchMedia("(prefers-reduced-motion:reduce)").matches;
const checks = [
  ["labels", "国家与地区名"],
  ["hubs", "工程节点"],
  ["grid", "经纬网"],
  ["raster", "在线街道图"],
] as const;

export function MapViewport({
  place,
  saved,
  compare,
  routeMode = "base",
  unit,
  fitRevision = 0,
  onMeasure,
  countries,
  news,
  focus,
  onSelect,
  onRegion,
  children,
}: Props) {
  const { theme } = useAppUI();
  const root = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLButtonElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const [webgl, setMap] = useState<GeoMap | null>(null);
  const [preferSvg, setPreferSvg] = useState(false);
  const map = preferSvg ? null : webgl;
  const [styleEpoch, setStyleEpoch] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [streetError, setStreetError] = useState(false);
  const [view, setView] = useState(WORLD);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const ratio = size.width && size.height ? size.width / size.height : 1.6;
  const moved = useRef(false);
  const adjustView = useCallback((next: typeof WORLD) => {
    moved.current = true;
    setView(next);
  }, []);
  const [expanded, setExpanded] = useState(false);
  const [options, setOptions] = useState(false);
  const [layers, setLayers] = useState({
    labels: true,
    hubs: true,
    grid: true,
    raster: false,
  });
  const [fallback, setFallback] = useState(false);
  const lastDark = useRef(false);
  const drawing = useRouteDrawing(
    compare,
    routeMode,
    unit,
    onMeasure,
    onSelect,
  );
  const select = news ? onSelect : drawing.select;
  const selection = useRef(select);
  useEffect(() => {
    selection.current = select;
  }, [select]);
  const { toggle: toggleDrawing } = drawing;
  useEffect(() => {
    toggleDrawing(false);
  }, [news, fitRevision, toggleDrawing]);
  const rect = useMemo(() => viewRect(view, ratio), [view, ratio]);
  const lines = useMemo(
    () => (news ? [] : distanceTraces(compare, routeMode)),
    [compare, routeMode, news],
  );

  const bounds = useMemo(() => routeBounds(compare, lines), [compare, lines]);
  useEffect(() => {
    let cancelled = false,
      instance: GeoMap | undefined,
      expired: ReturnType<typeof setTimeout> | undefined;
    const fail = () => {
      if (cancelled) return;
      if (expired) clearTimeout(expired);
      if (instance) {
        const old = instance;
        instance = undefined;
        const center = old.getCenter();
        if (old.loaded())
          setView({
            cx: 180 + center.lng,
            cy: 90 - center.lat,
            scale: clamp(2 ** (old.getZoom() - 1), 1, 24),
          });
        old.remove();
      }
      setMap(null);
      setFallback(true);
    };
    async function mount() {
      const el = container.current;
      if (!el) return;
      if (!window.WebGL2RenderingContext) return fail();
      try {
        const lib = await import("maplibre-gl");
        if (cancelled || !el.isConnected) return;
        lib.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
        lastDark.current = document.documentElement.classList.contains("dark");
        const current = new lib.Map({
          container: el,
          style: localStyle(lastDark.current),
          bounds: mapWorldBounds,
          fitBoundsOptions: { padding: worldPadding },
          minZoom: mapMinZoom,
          maxZoom: mapMaxZoom,
          attributionControl: false,
          dragRotate: false,
          touchPitch: false,
          renderWorldCopies: false,
          pitchWithRotate: false,
          maxPitch: 0,
          locale: {
            "Map.Title": "交互地图",
            "Map.Description": "方向键平移，加减键缩放，回车选择中心点",
          },
        });
        instance = current;
        current.touchZoomRotate.disableRotation();
        const available = () => !cancelled && instance === current;
        expired = setTimeout(() => {
          if (available()) fail();
        }, 16000);
        current.once("load", () => {
          if (!available()) return;
          clearTimeout(expired);
          current.resize();
          setZoom(current.getZoom());
          setMap(current);
        });
        current.on("style.load", () => {
          if (available()) setStyleEpoch((n) => n + 1);
        });
        current.on("zoomend", () => {
          if (available()) setZoom(current.getZoom());
        });
        current.on("movestart", (event) => {
          if (
            event.originalEvent &&
            !["resize", "orientationchange"].includes(event.originalEvent.type)
          )
            moved.current = true;
        });
        current.on("webglcontextlost", () => {
          if (available()) fail();
        });
        current.on("error", (event) => {
          if (!available()) return;
          const source = "sourceId" in event ? event.sourceId : undefined;
          if (
            source === "streets" ||
            String(event.error?.message).includes("tile.openstreetmap.org")
          ) {
            setStreetError(true);
          } else if (
            source === "landmass" ||
            /webgl/i.test(String(event.error?.message))
          )
            fail();
        });
        current.on("click", (e) => {
          const target = e.originalEvent.target;
          if (
            !available() ||
            (target instanceof Element && target.closest(".atlas-dot")) ||
            !current.getLayer("landmass-fill")
          )
            return;
          const feature = current.queryRenderedFeatures(e.point, {
            layers: ["landmass-fill"],
          })[0];
          selection.current(
            cleanPoint(e.lngLat.lat, e.lngLat.lng),
            false,
            feature?.properties?.code,
          );
        });
        const canvas = current.getCanvas();
        canvas.addEventListener("keydown", (e) => {
          if (e.key === "Enter" && !e.repeat) {
            // 入图留白会移动地理中心，回车应命中可见准星。
            const c = current.unproject([
              canvas.clientWidth / 2,
              canvas.clientHeight / 2,
            ]);
            selection.current(cleanPoint(c.lat, c.lng), false);
          }
        });
        current.addControl(
          new lib.ScaleControl({ maxWidth: 100, unit: "metric" }),
          "bottom-left",
        );
      } catch {
        fail();
      }
    }
    void mount();
    return () => {
      cancelled = true;
      clearTimeout(expired);
      instance?.remove();
    };
  }, []);

  useEffect(() => {
    const el = root.current!;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const width = el.clientWidth,
          height = el.clientHeight;
        setSize((old) =>
          old.width === width && old.height === height
            ? old
            : { width, height },
        );
        if (width && height) map?.resize();
      });
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [map]);
  useEffect(() => {
    const dark = theme === "dark";
    if (!map || lastDark.current === dark) return;
    lastDark.current = dark;
    map.setStyle(localStyle(dark), { diff: false });
  }, [map, theme]);

  useEffect(() => {
    if (!map || !map.getLayer("region-fill")) return;
    const selected: FilterSpecification = [
      "in",
      ["get", "code"],
      ["literal", news ? countries : []],
    ];
    map.setFilter("region-fill", selected);
    map.setFilter("region-line", selected);
    map.setLayoutProperty(
      "graticule-lines",
      "visibility",
      layers.grid ? "visible" : "none",
    );
    map.setLayoutProperty(
      "hub-points",
      "visibility",
      layers.hubs && !news ? "visible" : "none",
    );
    map.setLayoutProperty(
      "osm-streets",
      "visibility",
      layers.raster && !streetError && !news ? "visible" : "none",
    );
    map.getSource<GeoJSONSource>("paths")?.setData({
      type: "FeatureCollection",
      features: lines.map((coords) => ({
        type: "Feature",
        geometry: { type: "LineString", coordinates: coords },
        properties: {},
      })),
    });
  }, [map, styleEpoch, news, countries, layers, lines, streetError]);

  const locate = useCallback(
    (p: Point) => {
      moved.current = true;
      if (map)
        map.setPadding({ top: 0, left: 0, right: 0, bottom: 0 }).flyTo({
          center: mapCenter(p),
          zoom: Math.max(map.getZoom(), 3.6),
          duration: reduceMotion() ? 0 : 580,
        });
      else
        setView((v) => ({
          cx: p.longitude + 180,
          cy: 90 - p.latitude,
          scale: Math.max(v.scale, 3.4),
        }));
    },
    [map],
  );
  const disableStreets = useCallback(() => {
    if (map?.getLayer("osm-streets"))
      map.setLayoutProperty("osm-streets", "visibility", "none");
    setLayers((old) => (old.raster ? { ...old, raster: false } : old));
  }, [map]);

  // 入图后横竖屏切换仍需完整显示。手动平移或缩放后保留用户视角。
  const camera = useRef<{
    revision: number;
    focus?: Point;
    engine: GeoMap | null;
    framed: boolean;
    size?: typeof size;
  }>({ revision: 0, engine: null, framed: false });
  useEffect(() => {
    const last = camera.current;
    const requested = fitRevision !== last.revision;
    const selected = focus !== last.focus;
    const switched = map !== last.engine;
    const framed = !news && (requested || (!selected && last.framed));
    const resized = size !== last.size && !moved.current;
    const { width, height } = size;
    if (framed && bounds && (requested || switched || resized)) {
      disableStreets();
      moved.current = false;
      if (!width || !height) return;
      const { view, padding } = frameRoute(bounds, width, height);
      if (map) {
        map.setRenderWorldCopies(!!view.wrap);
        const target = map.cameraForBounds(
          [
            [bounds.west, clamp(bounds.south, -85.05, 85.05)],
            [bounds.east, clamp(bounds.north, -85.05, 85.05)],
          ],
          {
            padding,
            absolutePadding: true,
            maxZoom: compare.length === 1 ? 5 : 16,
          },
        );
        if (target?.zoom !== undefined) {
          // MapLibre 默认会强行放大单个世界以填满宽屏，导致南北两端被裁掉。
          // 给高而窄的行程增加横向留白，把世界限制在可用高度内。
          const zoom = Math.max(-2, target.zoom);
          const worldWidth = 512 * 2 ** zoom;
          const extra = view.wrap
            ? 0
            : Math.max(
                0,
                Math.ceil(
                  (width - padding.left - padding.right - worldWidth) / 2,
                ),
              );
          map.setMinZoom(Math.min(zoom, mapMinZoom));
          map.setPadding({
            ...padding,
            left: padding.left + extra,
            right: padding.right + extra,
          });
          map.jumpTo({ center: target.center, zoom });
        }
      } else setView(view);
    } else if (!news && !framed && focus && (selected || switched))
      locate(focus);
    camera.current = {
      revision: fitRevision,
      engine: map,
      focus,
      framed,
      size,
    };
  }, [
    map,
    bounds,
    fitRevision,
    locate,
    focus,
    news,
    disableStreets,
    compare.length,
    size,
  ]);
  function zoomStep(delta: number) {
    moved.current = true;
    if (map)
      map.zoomTo(clamp(map.getZoom() + delta, map.getMinZoom(), mapMaxZoom), {
        duration: reduceMotion() ? 0 : 200,
      });
    else setView((v) => zoomView(v, ratio, delta > 0 ? 1.45 : 1 / 1.45));
  }
  const reset = useCallback(() => {
    camera.current.framed = false;
    setView(WORLD);
    map
      ?.setPadding({ top: 0, left: 0, right: 0, bottom: 0 })
      .setMinZoom(mapMinZoom)
      .setRenderWorldCopies(false);
    map?.fitBounds(mapWorldBounds, {
      padding: worldPadding,
      duration: reduceMotion() ? 0 : 450,
    });
  }, [map]);
  const lastNews = useRef(news);
  useEffect(() => {
    if (news && !lastNews.current) reset();
    lastNews.current = news;
  }, [news, reset]);
  function streets() {
    if (!map || news) return;
    moved.current = true;
    setStreetError(false);
    setLayers((old) => ({ ...old, raster: true }));
    map.setPadding({ top: 0, left: 0, right: 0, bottom: 0 }).flyTo({
      center: mapCenter(place),
      zoom: 14,
      duration: reduceMotion() ? 0 : 520,
    });
  }
  useEffect(() => {
    if (!expanded && !options && !drawing.active) return;
    const escape = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        !(e.target instanceof Element && e.target.closest("dialog"))
      ) {
        if (options) setOptions(false);
        else if (drawing.active) {
          toggleDrawing(false);
          if (e.target instanceof Node && root.current?.contains(e.target))
            ruler.current?.focus();
        } else setExpanded(false);
      }
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [expanded, options, drawing.active, toggleDrawing]);

  const streetVisible = map && zoom >= streetZoom && !news && layers.raster;
  const status = !map
    ? fallback || preferSvg
      ? "离线底图 · SVG"
      : "离线底图 · 正在初始化"
    : streetVisible
      ? streetError
        ? "街道图加载失败 · 已保留本地底图"
        : "街道图层已启用"
      : news
        ? "点选国家 · 可多选"
        : "离线底图 · 可选点";
  const markers = (
    <AtlasLabels
      {...{
        map,
        place,
        rect,
        countries,
        news,
        compare,
        saved,
        onSelect: select,
        onRegion,
      }}
      numbered={drawing.active || drawing.marked || fitRevision > 0}
      drawing={drawing.active}
      labels={layers.labels && !drawing.active}
      showStreets={!!map && !news && layers.raster && !streetError}
      hubs={layers.hubs}
    />
  );
  return (
    <div className={"geo-stage" + (expanded ? " expanded" : "")}>
      <div
        id="geo-map-canvas"
        ref={root}
        className={drawing.className}
        data-render-engine={map ? "maplibre_webgl" : "svg_atlas"}
      >
        <div
          ref={container}
          className="geo-webgl"
          aria-hidden={!map}
          style={{ visibility: map ? "visible" : "hidden" }}
        />
        {map ? (
          markers
        ) : (
          <SvgAtlas
            ratio={ratio}
            view={view}
            setView={adjustView}
            grid={layers.grid}
            countries={countries}
            traces={lines}
            news={news}
            select={(point, code) => select(point, false, code)}
          >
            {markers}
          </SvgAtlas>
        )}
        <CountryHover
          map={map}
          active={news}
          codes={countries}
          epoch={styleEpoch}
        />
        {children}
        {!news && drawing.controls}
        <div className="geo-map-ops">
          <div className="glass">
            <button
              type="button"
              aria-label="图层"
              title="图层"
              aria-expanded={options}
              onClick={() => setOptions(!options)}
            >
              <Layers3 />
            </button>
            <button
              type="button"
              aria-label={expanded ? "退出全屏" : "全屏地图"}
              title={expanded ? "退出全屏" : "全屏地图"}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? <Minimize2 /> : <Maximize2 />}
            </button>
          </div>
          {options && (
            <div className="geo-layer-menu glass">
              <div>
                地图图层
                <button aria-label="关闭图层" onClick={() => setOptions(false)}>
                  <X />
                </button>
              </div>
              {checks.map(([key, title]) => (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={
                      layers[key] &&
                      !(news && ["hubs", "raster"].includes(key)) &&
                      !(drawing.active && ["labels", "raster"].includes(key))
                    }
                    disabled={
                      (news && ["hubs", "raster"].includes(key)) ||
                      (key === "raster" && !map) ||
                      (drawing.active && ["labels", "raster"].includes(key))
                    }
                    onChange={() => {
                      if (key === "raster") {
                        moved.current = true;
                        setStreetError(false);
                      }
                      setLayers((v) => ({ ...v, [key]: !v[key] }));
                    }}
                  />
                  {title}
                </label>
              ))}
              <label>
                <input
                  type="checkbox"
                  checked={preferSvg || fallback}
                  disabled={!webgl}
                  onChange={(e) => {
                    if (e.target.checked) disableStreets();
                    setPreferSvg(e.target.checked);
                  }}
                />
                使用 SVG 底图
              </label>
              <small>
                {drawing.active
                  ? "连点时暂时隐藏国家名，关闭在线街道图。"
                  : "启用在线街道图并放大时会请求 OpenStreetMap 图块。"}
              </small>
            </div>
          )}
          <div className="glass">
            <button
              type="button"
              aria-label="放大地图"
              title="放大"
              onClick={() => zoomStep(1)}
            >
              <Plus />
            </button>
            <button
              type="button"
              aria-label="缩小地图"
              title="缩小"
              onClick={() => zoomStep(-1)}
            >
              <Minus />
            </button>
            <button
              type="button"
              aria-label="全球视角"
              title="全球视角"
              onClick={reset}
            >
              <Globe2 />
            </button>
            {!news && (
              <button
                type="button"
                aria-label="回到选点"
                title="回到选点"
                onClick={() => locate(place)}
              >
                <Crosshair />
              </button>
            )}
            {!news && onMeasure && (
              <button
                type="button"
                ref={ruler}
                aria-label="连点测距"
                title="连点测距"
                aria-pressed={drawing.active}
                onClick={(e) => {
                  if (!drawing.active) {
                    disableStreets();
                    if (e.detail === 0)
                      requestAnimationFrame(() => {
                        const surface =
                          map?.getCanvas() ??
                          root.current?.querySelector<SVGSVGElement>(
                            "#geo-svg-atlas",
                          );
                        surface?.focus();
                      });
                  }
                  toggleDrawing(!drawing.active);
                }}
              >
                <Ruler />
              </button>
            )}
            {!news && (
              <button
                type="button"
                aria-label="街道视角"
                title="街道视角"
                disabled={!map || drawing.active}
                onClick={streets}
              >
                <MapIcon />
              </button>
            )}
          </div>
        </div>
        <div className="geo-status">
          <span data-map-status>
            {map &&
            !news &&
            bounds &&
            (bounds.north > 85.05 || bounds.south < -85.05) ? (
              <button
                type="button"
                title="墨卡托投影无法呈现完整高纬度，改用 SVG 查看"
                onClick={() => {
                  disableStreets();
                  setPreferSvg(true);
                }}
              >
                高纬点 · 切至 SVG
              </button>
            ) : (
              status
            )}
            {streetVisible && streetError && (
              <button aria-label="重试街道图" onClick={streets}>
                <RotateCcw size={13} />
              </button>
            )}
          </span>
          <span>
            <a
              href="https://www.naturalearthdata.com/"
              target="_blank"
              rel="noreferrer"
            >
              Natural Earth
            </a>{" "}
            ·{" "}
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noreferrer"
            >
              © OpenStreetMap
            </a>
          </span>
        </div>
      </div>
    </div>
  );
}
