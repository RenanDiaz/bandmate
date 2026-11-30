import { useEffect, useState } from "react";

function matches(query: string, fallback: boolean): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return fallback;
  return window.matchMedia(query).matches;
}

/**
 * A media query, live. Read synchronously on the first render (no flash);
 * `fallback` without matchMedia (tests, SSR).
 */
export function useMediaQuery(query: string, fallback = false): boolean {
  const [value, setValue] = useState(() => matches(query, fallback));

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const list = window.matchMedia(query);
    const onChange = () => setValue(list.matches);
    onChange();
    list.addEventListener?.("change", onChange);
    return () => list.removeEventListener?.("change", onChange);
  }, [query]);

  return value;
}
