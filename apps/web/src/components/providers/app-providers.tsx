"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ClientAISettingsSchema,
  type ClientAISettings,
  type ClientPlatform,
} from "@omnikit/shared";

import { persistSettings, readSettings } from "@/lib/client/settings";

export type ThemeMode = "light" | "dark";
export type LocalBridgeState = "web_only" | "checking" | "connected";

interface AppUIContextValue {
  platform: ClientPlatform;
  ready: boolean;
  theme: ThemeMode;
  toggleTheme: () => void;
  setTheme: (mode: ThemeMode) => void;
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  aiDrawerOpen: boolean;
  setAiDrawerOpen: (open: boolean) => void;
  restoreAiDrawerTriggerFocus: () => void;
  aiSettings: ClientAISettings;
  settingsWarning: string;
  updateAiSettings: (patch: Partial<ClientAISettings>) => void;
  bridgeState: LocalBridgeState;
  probeLocalBridge: () => Promise<void>;
}

const DEFAULT_SETTINGS: ClientAISettings = ClientAISettingsSchema.parse({});
const THEME_STORAGE_KEY = "omnikit.theme";

const AppUIContext = createContext<AppUIContextValue | null>(null);

export function AppProviders({
  children,
  platform,
}: {
  children: React.ReactNode;
  platform: ClientPlatform;
}) {
  const [ready, setReady] = useState(false);
  const [theme, setThemeState] = useState<ThemeMode>("light");
  const [commandOpen, setCommandOpen] = useState(false);
  const [aiDrawerOpen, setAiDrawerOpenState] = useState(false);
  const aiDrawerTriggerRef = useRef<HTMLElement | null>(null);
  const [aiSettings, setAiSettings] =
    useState<ClientAISettings>(DEFAULT_SETTINGS);
  const [settingsWarning, setSettingsWarning] = useState("");
  const [bridgeState, setBridgeState] = useState<LocalBridgeState>(
    platform === "desktop" || platform === "android" ? "connected" : "web_only",
  );

  const setAiDrawerOpen = useCallback((open: boolean) => {
    if (open && typeof document !== "undefined") {
      const active = document.activeElement;
      // Touch and WebKit clicks do not necessarily focus the invoking button.
      aiDrawerTriggerRef.current = null;
      if (
        active instanceof HTMLElement &&
        active !== document.body &&
        !active.closest("#ai-settings-drawer")
      ) {
        aiDrawerTriggerRef.current = active;
      }
    }
    setAiDrawerOpenState(open);
  }, []);

  const restoreAiDrawerTriggerFocus = useCallback(() => {
    if (typeof document === "undefined") return;
    const saved = aiDrawerTriggerRef.current;
    aiDrawerTriggerRef.current = null;
    if (saved && saved.isConnected && saved.getClientRects().length > 0) {
      saved.focus();
      return;
    }
    const fallback =
      document.getElementById("header-ai-trigger") ||
      document.getElementById("mobile-menu-trigger");
    if (fallback && fallback.getClientRects().length > 0) {
      fallback.focus();
    }
  }, []);

  // 旧版凭据只迁移一次，避免开发模式的重复挂载把已取出的设置覆盖成默认值。
  const restoredPlatform = useRef<ClientPlatform | null>(null);
  useEffect(() => {
    if (restoredPlatform.current === platform) return;
    restoredPlatform.current = platform;
    try {
      const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
      if (savedTheme === "light" || savedTheme === "dark") {
        setThemeState(savedTheme);
        document.documentElement.classList.remove("light", "dark");
        document.documentElement.classList.add(savedTheme);
      } else {
        const isDark = document.documentElement.classList.contains("dark");
        setThemeState(isDark ? "dark" : "light");
      }
    } catch {
      setThemeState(
        document.documentElement.classList.contains("dark") ? "dark" : "light",
      );
    }
    setAiSettings(readSettings(platform));
    setReady(true);
  }, [platform]);

  useEffect(() => {
    if (!ready) return;
    document.documentElement.dataset.glass = aiSettings.glass ? "on" : "off";
    setSettingsWarning(persistSettings(aiSettings));
  }, [aiSettings, ready]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        !e.isComposing &&
        !e.repeat &&
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "k"
      ) {
        e.preventDefault();
        if (
          !aiDrawerOpen &&
          !document.querySelector("dialog[open]:not(#command-palette-modal)")
        )
          setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [aiDrawerOpen]);

  const applyThemeDom = useCallback((next: ThemeMode) => {
    const root = document.documentElement;
    root.classList.add("theme-switching");
    root.classList.remove("light", "dark");
    root.classList.add(next);
    void root.offsetHeight;
    root.classList.remove("theme-switching");
    setThemeState(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {}
  }, []);

  const setTheme = useCallback(
    (next: ThemeMode) => {
      applyThemeDom(next);
    },
    [applyThemeDom],
  );

  const toggleTheme = useCallback(() => {
    const isCurrentlyDark = document.documentElement.classList.contains("dark");
    const next: ThemeMode = isCurrentlyDark ? "light" : "dark";
    applyThemeDom(next);
  }, [applyThemeDom]);

  const updateAiSettings = useCallback((patch: Partial<ClientAISettings>) => {
    setAiSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const probeLocalBridge = useCallback(async () => {
    setBridgeState("checking");
    // 不再向浏览器所在电脑的任意端口发送探测请求。
    const connected =
      (platform === "desktop" && window.emimapDesktop?.version) ||
      (platform === "android" && /EMIMAPAndroid\//.test(navigator.userAgent));
    setBridgeState(connected ? "connected" : "web_only");
  }, [platform]);

  const value = useMemo<AppUIContextValue>(
    () => ({
      platform,
      ready,
      theme,
      toggleTheme,
      setTheme,
      commandOpen,
      setCommandOpen,
      aiDrawerOpen,
      setAiDrawerOpen,
      restoreAiDrawerTriggerFocus,
      aiSettings,
      settingsWarning,
      updateAiSettings,
      bridgeState,
      probeLocalBridge,
    }),
    [
      platform,
      ready,
      theme,
      toggleTheme,
      setTheme,
      commandOpen,
      aiDrawerOpen,
      setAiDrawerOpen,
      restoreAiDrawerTriggerFocus,
      aiSettings,
      settingsWarning,
      updateAiSettings,
      bridgeState,
      probeLocalBridge,
    ],
  );

  return (
    <AppUIContext.Provider value={value}>{children}</AppUIContext.Provider>
  );
}

export function useAppUI(): AppUIContextValue {
  const ctx = useContext(AppUIContext);
  if (!ctx) {
    throw new Error("useAppUI 必须在 AppProviders 内部调用");
  }
  return ctx;
}
