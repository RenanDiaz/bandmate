import { useEffect, useLayoutEffect, useState } from "react";
import { theme } from "../theme";

/**
 * What the current input and width allow (setlist builder, spec §2). Width
 * decides the layout (`wide` = at least the `lg` breakpoint, 992 px, of the
 * viewport, or of `layoutElement` when given: the page's own width, so a side
 * navigation narrows it too; app-navigation.md decision 10); input decides
 * the affordances. Detected with media queries, never the user agent: an iPad
 * with a trackpad gets pointer affordances, and a touch laptop gets touch
 * affordances as soon as it is touched (the last pointer type wins).
 */
export interface InputCapabilities {
  hover: boolean;
  finePointer: boolean;
  wide: boolean;
}

const POINTER_QUERY = "(hover: hover) and (pointer: fine)";
const WIDE_QUERY = `(min-width: ${theme.breakpoints.lg})`;
const WIDE_MIN_WIDTH = parseFloat(theme.breakpoints.lg);

/** Without matchMedia (tests, old browsers): a wide pointer device, today's behaviour. */
const FALLBACK: InputCapabilities = { hover: true, finePointer: true, wide: true };

function matches(query: string, fallback: boolean): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return fallback;
  return window.matchMedia(query).matches;
}

/**
 * matchMedia("(hover: hover) and (pointer: fine)") + the lg breakpoint; live.
 * With `layoutElement` (and ResizeObserver), `wide` follows that element's
 * width instead of the viewport's; without either, the media query.
 */
export function useInputCapabilities(
  layoutElement?: HTMLElement | null,
  /** The element's width from which it is wide; the viewport query always uses `lg`. */
  elementMinWidth: number = WIDE_MIN_WIDTH
): InputCapabilities {
  const [pointerMedia, setPointerMedia] = useState(() => matches(POINTER_QUERY, FALLBACK.hover));
  const [mediaWide, setWide] = useState(() => matches(WIDE_QUERY, FALLBACK.wide));
  // null until the element is measured (or when it can't be).
  const [elementWide, setElementWide] = useState<boolean | null>(null);
  // null until the first pointerdown; then the type of the last one.
  const [lastPointer, setLastPointer] = useState<"touch" | "fine" | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const pointerList = window.matchMedia(POINTER_QUERY);
    const wideList = window.matchMedia(WIDE_QUERY);
    const onPointerMedia = () => setPointerMedia(pointerList.matches);
    const onWide = () => setWide(wideList.matches);
    onPointerMedia();
    onWide();
    pointerList.addEventListener?.("change", onPointerMedia);
    wideList.addEventListener?.("change", onWide);
    return () => {
      pointerList.removeEventListener?.("change", onPointerMedia);
      wideList.removeEventListener?.("change", onWide);
    };
  }, []);

  // Measured before paint, so the first frame already has the right layout.
  useLayoutEffect(() => {
    if (!layoutElement || typeof ResizeObserver === "undefined") {
      setElementWide(null);
      return;
    }
    const update = (width: number) => setElementWide(width >= elementMinWidth);
    update(layoutElement.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry) update(entry.contentRect.width);
    });
    observer.observe(layoutElement);
    return () => observer.disconnect();
  }, [layoutElement, elementMinWidth]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === "touch" || event.pointerType === "pen") setLastPointer("touch");
      else if (event.pointerType === "mouse") setLastPointer("fine");
    };
    window.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
    return () => window.removeEventListener("pointerdown", onPointerDown, { capture: true });
  }, []);

  const pointer = lastPointer === null ? pointerMedia : lastPointer === "fine";
  return { hover: pointer, finePointer: pointer, wide: elementWide ?? mediaWide };
}
