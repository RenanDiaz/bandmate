// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { ANALYTICS_SCRIPT_SRC, installAnalytics } from "../analytics";

describe("installAnalytics", () => {
  afterEach(() => {
    document.head.innerHTML = "";
    Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
  });

  const scripts = () => document.head.querySelectorAll(`script[src="${ANALYTICS_SCRIPT_SRC}"]`);

  it("adds the beacon once with the site token and SPA tracking", () => {
    installAnalytics("abc123");
    installAnalytics("abc123");
    expect(scripts()).toHaveLength(1);
    const script = scripts()[0] as HTMLScriptElement;
    expect(script.defer).toBe(true);
    expect(JSON.parse(script.getAttribute("data-cf-beacon") ?? "")).toEqual({
      token: "abc123",
      spa: true,
    });
  });

  it("does nothing without a token", () => {
    installAnalytics(undefined);
    installAnalytics("");
    expect(scripts()).toHaveLength(0);
  });

  it("does nothing offline", () => {
    Object.defineProperty(window.navigator, "onLine", { value: false, configurable: true });
    installAnalytics("abc123");
    expect(scripts()).toHaveLength(0);
  });
});
