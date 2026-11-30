import { describe, expect, it } from "vitest";
import { cancelsSilently, isClosable, isOpenStatus, isToConfirm, toConfirmWindowStart } from "../eventStatus";

const TODAY = "2026-11-30";

describe("eventStatus (event-completion spec, decisions 1, 3, 5)", () => {
  it("open = upcoming / scheduled", () => {
    expect(isOpenStatus("upcoming")).toBe(true);
    expect(isOpenStatus("scheduled")).toBe(true);
    expect(isOpenStatus("completed")).toBe(false);
    expect(isOpenStatus("cancelled")).toBe(false);
    expect(isOpenStatus(undefined)).toBe(false);
  });

  it("closable from the event's day on, only while open (AC1, AC2)", () => {
    expect(isClosable("upcoming", "2026-11-29", TODAY)).toBe(true);
    expect(isClosable("scheduled", TODAY, TODAY)).toBe(true);
    expect(isClosable("upcoming", "2026-12-01", TODAY)).toBe(false);
    expect(isClosable("completed", "2026-11-29", TODAY)).toBe(false);
    expect(isClosable("cancelled", "2026-11-29", TODAY)).toBe(false);
  });

  it("to confirm: open and dated before today (AC3)", () => {
    expect(isToConfirm("scheduled", "2026-11-29", TODAY)).toBe(true);
    expect(isToConfirm("scheduled", TODAY, TODAY)).toBe(false);
    expect(isToConfirm("completed", "2026-11-29", TODAY)).toBe(false);
  });

  it("dates compare as strings across months and years", () => {
    expect(isToConfirm("upcoming", "2025-12-31", "2026-01-01")).toBe(true);
    expect(isClosable("upcoming", "2026-01-01", "2025-12-31")).toBe(false);
  });

  it("only a cancel dated before today is silent (AC5)", () => {
    expect(cancelsSilently("2026-11-29", TODAY)).toBe(true);
    expect(cancelsSilently(TODAY, TODAY)).toBe(false);
    expect(cancelsSilently("2026-12-01", TODAY)).toBe(false);
  });

  it("the To confirm window starts 30 days back, across months and years (AC8)", () => {
    expect(toConfirmWindowStart("2026-11-30")).toBe("2026-10-31");
    expect(toConfirmWindowStart("2026-01-15")).toBe("2025-12-16");
    expect(toConfirmWindowStart("2026-03-31", 1)).toBe("2026-03-30");
  });
});
