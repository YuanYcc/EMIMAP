export {};
declare global {
  interface Window {
    emimapDesktop?: {
      readonly version: string;
      openJimi(): Promise<{ ok: boolean; message?: string }>;
      readHardware(): Promise<{
        ok: boolean;
        info?: Record<string, string>;
        nativeFields?: string[];
        compatibility?: boolean;
        message?: string;
      }>;
      connection(): Promise<{ url: string; online: boolean; news: boolean }>;
      setConnection(
        url: string,
        news?: boolean,
      ): Promise<{ ok: boolean; message: string }>;
      requestRanking(
        url: string,
        action: "challenge" | "publish" | "list",
        payload?: import("@/lib/bench/protocol").Submission,
      ): Promise<{ ok: boolean; status: number; body?: unknown }>;
    };
  }
}
