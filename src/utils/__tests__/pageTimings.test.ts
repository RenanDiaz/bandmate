import { describe, expect, it } from "vitest";
import { trimPageTimings } from "../pageTimings";

const timings = [
  { page: 1, startTime: 0 },
  { page: 2, startTime: 30 },
  { page: 3, startTime: 60 },
  { page: 5, startTime: 120 },
];

describe("trimPageTimings", () => {
  it("keeps every timing when the new PDF has enough pages", () => {
    const result = trimPageTimings(timings, 5);
    expect(result.timings).toBe(timings);
    expect(result.droppedPages).toEqual([]);
  });

  it("drops the timings past the new last page", () => {
    const result = trimPageTimings(timings, 2);
    expect(result.timings).toEqual([
      { page: 1, startTime: 0 },
      { page: 2, startTime: 30 },
    ]);
    expect(result.droppedPages).toEqual([3, 5]);
  });

  it("keeps them all when the page count is unknown or invalid", () => {
    expect(trimPageTimings(timings, null).droppedPages).toEqual([]);
    expect(trimPageTimings(timings, 0).timings).toBe(timings);
    expect(trimPageTimings(timings, Number.NaN).timings).toBe(timings);
  });

  it("handles no timings", () => {
    expect(trimPageTimings([], 1)).toEqual({ timings: [], droppedPages: [] });
  });
});
