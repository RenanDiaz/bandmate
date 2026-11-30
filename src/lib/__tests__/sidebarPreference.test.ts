import { afterEach, describe, expect, it, vi } from "vitest";
import { SIDEBAR_COLLAPSED_KEY, readSidebarCollapsed, writeSidebarCollapsed } from "../sidebarPreference";

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("sidebar preference (app-navigation AC9)", () => {
  it("defaults to expanded and round-trips", () => {
    expect(readSidebarCollapsed()).toBe(false);
    writeSidebarCollapsed(true);
    expect(localStorage.getItem(SIDEBAR_COLLAPSED_KEY)).toBe("true");
    expect(readSidebarCollapsed()).toBe(true);
    writeSidebarCollapsed(false);
    expect(localStorage.getItem(SIDEBAR_COLLAPSED_KEY)).toBeNull();
    expect(readSidebarCollapsed()).toBe(false);
  });

  it("reads anything but \"true\" as expanded", () => {
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, "yes");
    expect(readSidebarCollapsed()).toBe(false);
  });

  it("never throws when storage is blocked", () => {
    vi.spyOn(localStorage, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(readSidebarCollapsed()).toBe(false);
    expect(() => writeSidebarCollapsed(true)).not.toThrow();
  });
});
