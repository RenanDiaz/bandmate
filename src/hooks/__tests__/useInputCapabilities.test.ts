// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useInputCapabilities } from "../useInputCapabilities";

/** A ResizeObserver fake that reports the widths the test pushes. */
class FakeResizeObserver {
  static last: FakeResizeObserver | null = null;
  private readonly callback: ResizeObserverCallback;
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    FakeResizeObserver.last = this;
  }
  observe() {}
  disconnect() {}
  resize(width: number) {
    this.callback([{ contentRect: { width } } as ResizeObserverEntry], this as unknown as ResizeObserver);
  }
}

function elementOfWidth(width: number): HTMLElement {
  const element = document.createElement("div");
  element.getBoundingClientRect = () => ({ width }) as DOMRect;
  return element;
}

afterEach(() => {
  vi.unstubAllGlobals();
  FakeResizeObserver.last = null;
});

describe("useInputCapabilities wide (app-navigation decision 10)", () => {
  it("without an element, falls back to the viewport query (jsdom: wide)", () => {
    const { result } = renderHook(() => useInputCapabilities());
    expect(result.current.wide).toBe(true);
  });

  it("follows the element's width: under 992 px is narrow, and it updates on resize", () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    const page = elementOfWidth(944); // one element across renders, like a ref'd node
    const { result } = renderHook(() => useInputCapabilities(page));
    expect(result.current.wide).toBe(false);

    act(() => FakeResizeObserver.last!.resize(992));
    expect(result.current.wide).toBe(true);
    act(() => FakeResizeObserver.last!.resize(991.5));
    expect(result.current.wide).toBe(false);
  });

  it("without ResizeObserver, an element changes nothing", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    const page = elementOfWidth(500);
    const { result } = renderHook(() => useInputCapabilities(page));
    expect(result.current.wide).toBe(true);
  });
});
