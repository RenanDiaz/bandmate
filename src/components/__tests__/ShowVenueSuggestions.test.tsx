// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { bandContext, renderApp } from "../../test/renderApp";
import type { Show } from "../../services/showsService";
import type { Rehearsal } from "../../services/rehearsalsService";

vi.mock("../../services/showsService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/showsService")>()),
  createShow: vi.fn(),
  updateShow: vi.fn(),
  getShowVenueHistory: vi.fn(),
  getUpcomingShows: vi.fn().mockResolvedValue([]),
  getBandShows: vi.fn().mockResolvedValue([]),
}));
vi.mock("../../services/rehearsalsService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/rehearsalsService")>()),
  createRehearsal: vi.fn(),
  updateRehearsal: vi.fn(),
  getRehearsalLocationHistory: vi.fn(),
}));
vi.mock("../../services/setlistsService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/setlistsService")>()),
  getBandSetlists: vi.fn().mockResolvedValue([]),
}));

const { createShow, updateShow, getShowVenueHistory } = await import("../../services/showsService");
const { createRehearsal, updateRehearsal, getRehearsalLocationHistory } = await import(
  "../../services/rehearsalsService"
);
const { NewShowForm } = await import("../NewShowForm");
const { EditShowModal } = await import("../EditShowModal");
const { NewRehearsalForm } = await import("../NewRehearsalForm");
const { EditRehearsalModal } = await import("../EditRehearsalModal");

const HISTORY = [
  { venue: "Teatro Balboa", venue_address: "Av. Balboa", event_date: "2026-10-01" },
  { venue: "Bar Tántalo", venue_address: "Casco Viejo", event_date: "2026-09-01" },
  { venue: "Sin Dirección", venue_address: null, event_date: "2026-08-01" },
];

const venueField = () => screen.getByRole("combobox", { name: /Venue Name/i }) as HTMLInputElement;
const addressField = () => screen.getByLabelText(/Venue Address/i) as HTMLInputElement;
const suggestions = () => {
  const list = screen.queryByRole("listbox", { name: "Previous places" });
  return list ? within(list).queryAllByRole("option") : [];
};
const optionNames = () => suggestions().map((o) => o.firstChild?.textContent);

async function openNewShow() {
  const user = userEvent.setup();
  renderApp(<NewShowForm bandId={7} onShowCreated={vi.fn()} />, { ctx: bandContext(), path: "/shows" });
  await user.click(screen.getByRole("button", { name: /Schedule New Show/i }));
  await waitFor(() => expect(getShowVenueHistory).toHaveBeenCalledWith(7));
  return user;
}

beforeEach(() => {
  vi.mocked(createShow).mockReset().mockResolvedValue({} as Show);
  vi.mocked(updateShow).mockReset().mockResolvedValue({} as Show);
  vi.mocked(createRehearsal).mockReset().mockResolvedValue({} as Rehearsal);
  vi.mocked(updateRehearsal).mockReset().mockResolvedValue({} as Rehearsal);
  vi.mocked(getShowVenueHistory).mockReset().mockResolvedValue(HISTORY);
  vi.mocked(getRehearsalLocationHistory).mockReset().mockResolvedValue([
    { location: "Estudio B", rehearsal_date: "2026-11-01" },
    { location: "Garage de Juan", rehearsal_date: "2026-10-01" },
  ]);
});

describe("New show: venue suggestions", () => {
  it("lists the band's venues and filters by name or address (AC1, AC2)", async () => {
    const user = await openNewShow();
    await user.click(venueField());
    expect(optionNames()).toEqual(["Teatro Balboa", "Bar Tántalo", "Sin Dirección"]);

    await user.type(venueField(), "casco");
    expect(optionNames()).toEqual(["Bar Tántalo"]);
  });

  it("fills an empty address and saves exactly the fields (AC3, AC10)", async () => {
    const user = await openNewShow();
    await user.click(venueField());
    await user.click(screen.getByRole("option", { name: /Teatro Balboa/ }));
    expect(venueField().value).toBe("Teatro Balboa");
    expect(addressField().value).toBe("Av. Balboa");

    await user.type(screen.getByLabelText(/Show Name/i), "Release");
    await user.click(screen.getByRole("button", { name: /Add Show/i }));
    await waitFor(() => expect(createShow).toHaveBeenCalled());
    expect(vi.mocked(createShow).mock.calls[0][0]).toMatchObject({
      venue: "Teatro Balboa",
      venue_address: "Av. Balboa",
    });
  });

  it("replaces a picked address on the next pick, never a typed one (AC4)", async () => {
    const user = await openNewShow();
    await user.click(venueField());
    await user.click(screen.getByRole("option", { name: /Teatro Balboa/ }));

    await user.clear(venueField());
    await user.click(screen.getByRole("option", { name: /Bar Tántalo/ }));
    expect(addressField().value).toBe("Casco Viejo");

    await user.clear(addressField());
    await user.type(addressField(), "Calle 50");
    await user.clear(venueField());
    await user.click(screen.getByRole("option", { name: /Teatro Balboa/ }));
    expect(venueField().value).toBe("Teatro Balboa");
    expect(addressField().value).toBe("Calle 50");
  });

  it("renders a plain field with no toast when the history fails (AC9)", async () => {
    vi.mocked(getShowVenueHistory).mockRejectedValue(new Error("offline"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const user = await openNewShow();
    await user.click(venueField());
    expect(suggestions()).toEqual([]);
    expect(screen.queryByRole("alert")).toBeNull();
    error.mockRestore();
  });
});

describe("Edit show", () => {
  const show: Show = {
    id: "s1", band_id: 7, user_id: "u", name: "Gig", venue: "Old Bar", venue_address: "Old St",
    event_date: "2026-12-10", status: "upcoming", created_at: "", updated_at: "",
  };

  it("clears an emptied venue and address with null", async () => {
    const user = userEvent.setup();
    renderApp(<EditShowModal show={show} isOpen onClose={vi.fn()} onReload={vi.fn()} bandId={7} />, {
      ctx: bandContext(),
      path: "/shows",
    });
    await user.clear(venueField());
    await user.clear(addressField());
    await user.click(screen.getByRole("button", { name: /Save/i }));
    await waitFor(() => expect(updateShow).toHaveBeenCalled());
    expect(vi.mocked(updateShow).mock.calls[0][1]).toMatchObject({ venue: null, venue_address: null });
  });
});

describe("Rehearsal location suggestions (AC6)", () => {
  it("suggests previous rehearsal locations, never show venues", async () => {
    const user = userEvent.setup();
    renderApp(<NewRehearsalForm bandId={7} onRehearsalCreated={vi.fn()} />, {
      ctx: bandContext(),
      path: "/rehearsals",
    });
    await user.click(screen.getByRole("button", { name: /Schedule New Rehearsal/i }));
    const field = screen.getByRole("combobox", { name: /Location/i }) as HTMLInputElement;
    await waitFor(() => expect(getRehearsalLocationHistory).toHaveBeenCalledWith(7));
    await user.click(field);
    expect(optionNames()).toEqual(["Estudio B", "Garage de Juan"]);
    expect(getShowVenueHistory).not.toHaveBeenCalled();

    await user.click(screen.getByRole("option", { name: /Garage de Juan/ }));
    expect(field.value).toBe("Garage de Juan");
  });

  it("clears an emptied location with null in Edit rehearsal", async () => {
    const user = userEvent.setup();
    const rehearsal: Rehearsal = {
      id: "r1", band_id: 7, user_id: "u", location: "Estudio B", rehearsal_date: "2026-12-01",
      status: "scheduled", created_at: "", updated_at: "",
    };
    renderApp(
      <EditRehearsalModal rehearsal={rehearsal} isOpen onClose={vi.fn()} onReload={vi.fn()} bandId={7} />,
      { ctx: bandContext(), path: "/rehearsals" },
    );
    await user.clear(screen.getByRole("combobox", { name: /Location/i }));
    await user.click(screen.getByRole("button", { name: /Save/i }));
    await waitFor(() => expect(updateRehearsal).toHaveBeenCalled());
    expect(vi.mocked(updateRehearsal).mock.calls[0][1]).toMatchObject({ location: null });
  });
});
