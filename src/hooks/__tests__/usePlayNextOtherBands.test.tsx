// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { Song } from "../../services/songsService";
import { getSongsForBands } from "../../services/songsService";
import { usePlayNextOtherBands } from "../usePlayNextOtherBands";

const context = vi.hoisted(() => ({ bands: [] as Array<{ id: number; name: string }> }));
vi.mock("../../context/useBandContext", () => ({ useBandContext: () => context }));
vi.mock("../../services/songsService", () => ({ getSongsForBands: vi.fn() }));

const library = [{ id: "m1", band_id: 7, title: "Clandestino", artist: "Manu Chao" }] as Song[];

beforeEach(() => {
  vi.clearAllMocks();
  context.bands = [
    { id: 7, name: "This band" },
    { id: 9, name: "Trío" },
    { id: 3, name: "Banda B" },
  ];
});

describe("usePlayNextOtherBands (perform-play-next AC11)", () => {
  it("reads the other bands once and leaves out what this band already has", async () => {
    vi.mocked(getSongsForBands).mockResolvedValue([
      { id: "o1", band_id: 9, title: "clandestino", artist: "Manu Chao" },
      { id: "o2", band_id: 3, title: "Bésame mucho" },
    ]);
    const { result, rerender } = renderHook(({ lib }) => usePlayNextOtherBands(7, true, lib), {
      initialProps: { lib: null as Song[] | null },
    });
    expect(getSongsForBands).toHaveBeenCalledWith([3, 9]);
    // Nothing can be checked before the library loads.
    await waitFor(() => expect(vi.mocked(getSongsForBands).mock.results[0]).toBeDefined());
    expect(result.current.status).toBe("loading");
    expect(result.current.songs).toEqual([]);
    rerender({ lib: library });
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.songs.map((s) => s.id)).toEqual(["o2"]);
    expect(result.current.bands.map((b) => b.name)).toEqual(["Banda B", "Trío"]);
    expect(result.current.bands.every((b) => b.color)).toBe(true);
    rerender({ lib: [...library] });
    expect(getSongsForBands).toHaveBeenCalledTimes(1);
  });

  it("is `none` for a user in one band, without a read", () => {
    context.bands = [{ id: 7, name: "This band" }];
    const { result } = renderHook(() => usePlayNextOtherBands(7, true, library));
    expect(result.current.status).toBe("none");
    expect(getSongsForBands).not.toHaveBeenCalled();
  });

  it("a failed read is an error; retry reads again", async () => {
    vi.mocked(getSongsForBands).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([]);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { result } = renderHook(() => usePlayNextOtherBands(7, true, library));
    await waitFor(() => expect(result.current.status).toBe("error"));
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(getSongsForBands).toHaveBeenCalledTimes(2);
  });
});
