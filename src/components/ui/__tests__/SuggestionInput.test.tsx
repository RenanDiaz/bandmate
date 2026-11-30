// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Modal, ModalBody } from "reactstrap";
import { SuggestionInput, type SuggestionOption } from "../SuggestionInput";

const OPTIONS: SuggestionOption[] = [
  { key: "a", label: "Teatro Balboa", detail: "Av. Balboa" },
  { key: "b", label: "Bar Tántalo" },
];

function Harness({ onPick = vi.fn(), onSubmit = vi.fn(), onClose = vi.fn(), options = OPTIONS }) {
  const [value, setValue] = useState("");
  return (
    <Modal isOpen toggle={onClose} fade={false}>
      <ModalBody>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          <label htmlFor="venue">Venue</label>
          <SuggestionInput
            id="venue"
            value={value}
            onChange={setValue}
            options={options}
            onPick={(key) => {
              onPick(key);
              setValue(options.find((o) => o.key === key)?.label ?? "");
            }}
            listLabel="Previous places"
          />
          <button type="submit">Save</button>
        </form>
      </ModalBody>
    </Modal>
  );
}

const field = () => screen.getByRole("combobox", { name: "Venue" });

describe("SuggestionInput", () => {
  it("opens the list on focus, with ARIA wiring (AC1, AC11)", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(field().getAttribute("aria-expanded")).toBe("false");

    await user.click(field());
    expect(field().getAttribute("aria-expanded")).toBe("true");
    const list = screen.getByRole("listbox", { name: "Previous places" });
    expect(field().getAttribute("aria-controls")).toBe(list.id);
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Teatro BalboaAv. Balboa",
      "Bar Tántalo",
    ]);
  });

  it("moves with the arrows and picks with Enter without submitting (AC7)", async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    const onSubmit = vi.fn();
    render(<Harness onPick={onPick} onSubmit={onSubmit} />);

    await user.click(field());
    await user.keyboard("{ArrowDown}{ArrowDown}");
    const options = screen.getAllByRole("option");
    expect(options[1].getAttribute("aria-selected")).toBe("true");
    expect(field().getAttribute("aria-activedescendant")).toBe(options[1].id);

    await user.keyboard("{ArrowUp}");
    expect(screen.getAllByRole("option")[0].getAttribute("aria-selected")).toBe("true");

    await user.keyboard("{Enter}");
    expect(onPick).toHaveBeenCalledWith("a");
    expect(onSubmit).not.toHaveBeenCalled();
    expect((field() as HTMLInputElement).value).toBe("Teatro Balboa");
    expect(field().getAttribute("aria-expanded")).toBe("false");

    // List closed: Enter submits as before.
    await user.keyboard("{Enter}");
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("Escape closes the list without closing the modal, then closes the modal (AC7)", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);

    await user.click(field());
    // reactstrap's Modal closes on Escape's keyup and reads keyCode.
    const escape = () => {
      fireEvent.keyDown(field(), { key: "Escape", keyCode: 27 });
      fireEvent.keyUp(field(), { key: "Escape", keyCode: 27 });
    };
    escape();
    expect(field().getAttribute("aria-expanded")).toBe("false");
    expect(onClose).not.toHaveBeenCalled();

    escape();
    expect(onClose).toHaveBeenCalled();
  });

  it("picks with a click and keeps the focus in the field (AC8)", async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);

    await user.click(field());
    await user.click(screen.getByRole("option", { name: /Bar Tántalo/ }));
    expect(onPick).toHaveBeenCalledWith("b");
    expect(document.activeElement).toBe(field());
    expect((field() as HTMLInputElement).value).toBe("Bar Tántalo");
  });

  it("shows no list without options (AC9)", async () => {
    const user = userEvent.setup();
    render(<Harness options={[]} />);
    await user.click(field());
    await user.keyboard("{ArrowDown}");
    expect(field().getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("option")).toBeNull();
  });
});
