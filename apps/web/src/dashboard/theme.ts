"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { THEME_KEY as KEY } from "./theme-script";

export type ThemePref = "system" | "light" | "dark";

function read(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

export function useThemePref(): [ThemePref, (p: ThemePref) => void] {
  const [pref, setPref] = useState<ThemePref | null>(null);
  useEffect(() => setPref(read()), []);
  useEffect(() => {
    if (!pref) return;
    const root = document.documentElement;
    if (pref === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", pref);
    try {
      localStorage.setItem(KEY, pref);
    } catch {
      /* private mode */
    }
    window.dispatchEvent(new Event("sentinel-theme"));
  }, [pref]);
  return [pref ?? "system", setPref];
}

const mq = () => window.matchMedia("(prefers-color-scheme: dark)");
function isDark() {
  const t = document.documentElement.getAttribute("data-theme");
  return t ? t === "dark" : mq().matches;
}
function subscribe(cb: () => void) {
  const m = mq();
  m.addEventListener("change", cb);
  window.addEventListener("sentinel-theme", cb);
  return () => {
    m.removeEventListener("change", cb);
    window.removeEventListener("sentinel-theme", cb);
  };
}
export const useIsDark = () => useSyncExternalStore(subscribe, isDark, () => false);
