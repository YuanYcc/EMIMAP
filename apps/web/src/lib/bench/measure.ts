import { osFamily, type BenchmarkEnvironment, type Metric } from "./protocol";
import { cleanHardware, type Hardware } from "./hardware";

export const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
export const number = new Intl.NumberFormat("zh-CN", {
  maximumFractionDigits: 1,
});
type Measured = { value: number; durationMs: number; proof?: number };

export function getEnvironment(): {
  env: BenchmarkEnvironment;
  hardware: Hardware;
} {
  const ua = navigator.userAgent;
  const os = osFamily(ua);
  const browser = /EMIMAPAndroid\//.test(ua)
    ? "Android WebView"
    : /Electron\//.test(ua)
      ? "EMIMAP 桌面端"
      : /EdgA?\//.test(ua)
        ? "Edge"
        : /Firefox|FxiOS/.test(ua)
          ? "Firefox"
          : /CriOS/.test(ua)
            ? "Chrome iOS"
            : /Chrome\//.test(ua)
              ? "Chromium"
              : /Safari\//.test(ua)
                ? "Safari"
                : "未识别";
  const cores = navigator.hardwareConcurrency || 0;
  const memory = (navigator as Navigator & { deviceMemory?: number })
    .deviceMemory;
  const canvas = document.createElement("canvas");
  let renderer = "",
    webgl = "未开放";
  try {
    const gl = canvas.getContext("webgl2");
    if (gl && !gl.isContextLost()) {
      webgl = "WebGL 2";
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      const gpu = info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
      renderer = typeof gpu === "string" ? gpu.slice(0, 240) : "";
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
  } catch {
    /* 某些隐私模式会禁用 WebGL，保留其他字段。 */
  }
  return {
    env: { os, browser, cores, memory, renderer },
    hardware: cleanHardware({
      os,
      browser,
      reportedCores: cores ? String(cores) : "",
      reportedMemory: memory ? "约 " + memory + " GiB" : "",
      renderer,
      webgl,
      viewport:
        screen.width > 0 && screen.height > 0
          ? screen.width +
            " × " +
            screen.height +
            " CSS px · " +
            number.format(devicePixelRatio) +
            "×"
          : "",
    }),
  };
}

type Hints = {
  platformVersion?: string;
  platform?: string;
  model?: string;
  architecture?: string;
  bitness?: string;
};
export async function deviceDetails(): Promise<Hardware> {
  const agent = (
    navigator as Navigator & {
      userAgentData?: {
        getHighEntropyValues: (fields: string[]) => Promise<Hints>;
      };
    }
  ).userAgentData;
  const [hints, storage] = await Promise.all([
    agent
      ?.getHighEntropyValues([
        "platformVersion",
        "model",
        "architecture",
        "bitness",
      ])
      .catch(() => undefined),
    navigator.storage?.estimate?.().catch(() => undefined),
  ]);
  const arch = [
    hints?.architecture,
    hints?.bitness ? hints.bitness + " 位" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const platform = hints?.platform;
  const version = hints?.platformVersion;
  // Windows UA-CH 平台版本是 API 契约版本，不能当作 Windows 版本展示。
  const os =
    platform && version && version !== "0.0.0" && platform !== "Windows"
      ? platform + " " + version
      : undefined;
  return cleanHardware({
    os,
    arch,
    device: hints?.model,
    quota: storage?.quota
      ? number.format(storage.quota / 1024 ** 3) + " GiB（站点上限）"
      : "",
  });
}

export function sampleFrames(signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    let start = 0,
      last = 0,
      frame = 0;
    const timings: number[] = [];
    const finish = () => {
      window.cancelAnimationFrame(frame);
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      finish();
      reject(new Error("采样已停止"));
    };
    const timeout = window.setTimeout(() => {
      finish();
      reject(new Error("采样不足，请保持页面在前台再试。"));
    }, 5500);
    if (signal.aborted) {
      abort();
      return;
    }
    signal.addEventListener("abort", abort, { once: true });
    function tick(now: number) {
      if (document.hidden) return abort();
      if (!start) start = now;
      if (last > 0 && now > last) timings.push(now - last);
      last = now;
      if (now - start < 1800 || timings.length < 12) {
        frame = requestAnimationFrame(tick);
        return;
      }
      const median = timings.sort((a, b) => a - b)[
        Math.floor(timings.length / 2)
      ];
      finish();
      if (!median) return reject(new Error("采样无效，请重试。"));
      resolve("约 " + number.format(1000 / median) + " 帧/秒");
    }
    frame = requestAnimationFrame(tick);
  });
}

function runWorker(
  metric: Exclude<Metric, "cpuMulti">,
  seed: number,
  signal: AbortSignal,
) {
  return new Promise<Measured>((resolve, reject) => {
    if (signal.aborted) return reject(new Error("测试已停止"));
    if (!window.Worker) return reject(new Error("当前环境不支持后台工作线程"));
    const worker = new Worker("/bench/worker.mjs", { type: "module" });
    const id = newId();
    const finish = () => {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      worker.terminate();
    };
    function stop(reason: string) {
      finish();
      if (metric === "storage" && navigator.storage?.getDirectory) {
        // 如果取消发生在 OPFS 持有写锁时，工作线程的 finally 可能没有机会运行。
        void navigator.storage
          .getDirectory()
          .then(async (root) => {
            const file = "omnikit-benchmark-" + id;
            for (const delay of [0, 150, 800]) {
              if (delay) await new Promise((done) => setTimeout(done, delay));
              try {
                await root.removeEntry(file);
                return;
              } catch (e) {
                if (e instanceof DOMException && e.name === "NotFoundError")
                  return;
              }
            }
          })
          .catch(() => {});
      }
      reject(new Error(reason));
    }
    const abort = () => stop("测试已停止");
    const timeout = window.setTimeout(
      () => stop("测试超时，请减少后台负载后重试"),
      30000,
    );
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = ({ data }) => {
      finish();
      if (
        data?.ok &&
        Number.isFinite(data.value) &&
        data.value > 0 &&
        Number.isFinite(data.durationMs) &&
        data.durationMs > 0
      )
        resolve(data);
      else reject(new Error(data?.message || "有效计时不足，请重试"));
    };
    worker.onerror = () => stop("浏览器无法加载测试程序");
    worker.postMessage({ metric, seed, id });
  });
}

export async function measure(
  metric: Metric,
  seed: number,
  signal: AbortSignal,
): Promise<Measured> {
  if (metric !== "cpuMulti") return runWorker(metric, seed, signal);
  const count = Math.min(4, Math.max(1, navigator.hardwareConcurrency || 1));
  const local = new AbortController();
  const stop = () => local.abort();
  if (signal.aborted) stop();
  signal.addEventListener("abort", stop, { once: true });
  try {
    const start = performance.now();
    const results = await Promise.all(
      Array.from({ length: count }, (_, i) =>
        runWorker("cpu", seed ^ i, local.signal),
      ),
    );
    const durationMs = performance.now() - start;
    const value =
      results.reduce((sum, r) => sum + r.value * r.durationMs, 0) / durationMs;
    if (!Number.isFinite(value) || value <= 0)
      throw new Error("并行计时精度不足");
    return { value, durationMs };
  } finally {
    signal.removeEventListener("abort", stop);
    local.abort();
  }
}
