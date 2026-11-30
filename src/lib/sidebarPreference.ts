/**
 * Whether the wide-screen sidebar is collapsed to the rail (spec
 * app-navigation.md decision 7). Per device, like the other UI preferences:
 * not per user, so `wipeAll()` leaves it. Default expanded.
 */
export const SIDEBAR_COLLAPSED_KEY = "bandmate_sidebar_collapsed";

export function readSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "true";
  } catch {
    // Blocked storage: expanded.
    return false;
  }
}

export function writeSidebarCollapsed(collapsed: boolean): void {
  try {
    if (collapsed) localStorage.setItem(SIDEBAR_COLLAPSED_KEY, "true");
    else localStorage.removeItem(SIDEBAR_COLLAPSED_KEY);
  } catch (error) {
    console.warn("Could not save the sidebar preference:", error);
  }
}
