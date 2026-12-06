import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/authSession", () => ({ getSessionUser: vi.fn(async () => ({ id: "u1" })) }));
vi.mock("../bandMembersService", () => ({ canUserEditContent: vi.fn(async () => true) }));

import { supabase } from "../../lib/supabaseClient";
import { getSessionUser } from "../../lib/authSession";
import { canUserEditContent } from "../bandMembersService";
import { PermissionError } from "../permissionError";
import {
  normalizeSetlistItems,
  SetlistConflictError,
  updateSetlistItemsIfUnchanged,
  type SetlistItem,
} from "../setlistsService";

interface Chain {
  update: ReturnType<typeof vi.fn>;
  eq: ReturnType<typeof vi.fn>;
  select: ReturnType<typeof vi.fn>;
}

function mockUpdate(result: { data: unknown; error: unknown }): Chain {
  const chain = {} as Chain;
  chain.update = vi.fn(() => chain);
  chain.eq = vi.fn(() => chain);
  chain.select = vi.fn(async () => result);
  (supabase as unknown as { from: unknown }).from = vi.fn(() => chain);
  return chain;
}

const SETLIST = { id: "s1", band_id: 7, updated_at: "2026-12-06T21:00:00.123456+00:00" };
const ITEMS: SetlistItem[] = [{ type: "song", song_id: "a", position: 0 }];

beforeEach(() => {
  vi.clearAllMocks();
});

describe("updateSetlistItemsIfUnchanged (perform-play-next §1 #7)", () => {
  it("filters the update by id and the updated_at it read, and returns the saved row", async () => {
    const chain = mockUpdate({ data: [{ ...SETLIST, songs: ITEMS, updated_at: "later" }], error: null });
    const saved = await updateSetlistItemsIfUnchanged(SETLIST, ITEMS);
    expect(chain.eq).toHaveBeenCalledWith("id", "s1");
    expect(chain.eq).toHaveBeenCalledWith("updated_at", SETLIST.updated_at);
    expect(chain.update).toHaveBeenCalledWith(expect.objectContaining({ songs: ITEMS }));
    expect(saved.updated_at).toBe("later");
  });

  it("zero rows is a conflict", async () => {
    mockUpdate({ data: [], error: null });
    await expect(updateSetlistItemsIfUnchanged(SETLIST, ITEMS)).rejects.toBeInstanceOf(SetlistConflictError);
  });

  it("checks the role and reads the user from the stored session", async () => {
    vi.mocked(canUserEditContent).mockResolvedValueOnce(false);
    mockUpdate({ data: [], error: null });
    await expect(updateSetlistItemsIfUnchanged(SETLIST, ITEMS)).rejects.toBeInstanceOf(PermissionError);
    expect(getSessionUser).toHaveBeenCalled();
    expect(canUserEditContent).toHaveBeenCalledWith(7);
  });

  it("42501 is a PermissionError; other errors are rethrown", async () => {
    mockUpdate({ data: null, error: { code: "42501" } });
    await expect(updateSetlistItemsIfUnchanged(SETLIST, ITEMS)).rejects.toBeInstanceOf(PermissionError);
    mockUpdate({ data: null, error: { code: "500", message: "boom" } });
    await expect(updateSetlistItemsIfUnchanged(SETLIST, ITEMS)).rejects.toMatchObject({ code: "500" });
  });
});

describe("live mark normalization", () => {
  it("keeps a well-formed mark and drops a malformed one", () => {
    const items = normalizeSetlistItems([
      { type: "song", song_id: "a", position: 0, live: { kind: "encore", added_at: "t" } },
      { type: "song", song_id: "b", position: 1, live: { kind: "other", added_at: "t" } as never },
    ]);
    expect(items[0]).toMatchObject({ live: { kind: "encore" } });
    expect("live" in items[1]).toBe(false);
  });
});
