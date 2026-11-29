// @vitest-environment jsdom
import { StrictMode, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Dropdown, DropdownItem, DropdownMenu, DropdownToggle } from "reactstrap";

/**
 * react-popper 2.3's `Manager` ignored the toggle's ref after StrictMode's
 * simulated unmount (React 19 re-attaches refs), so Popper was never created
 * and every reactstrap menu opened at (0,0) in `npm run dev`. The fix is
 * `patches/reactstrap++react-popper+2.3.0.patch` (patch-package, applied on install).
 */
function Menu() {
  const [open, setOpen] = useState(false);
  return (
    <Dropdown isOpen={open} toggle={() => setOpen((value) => !value)}>
      <DropdownToggle tag="button" type="button" aria-label="More actions">
        ⋯
      </DropdownToggle>
      <DropdownMenu end container="body">
        <DropdownItem>Reorder</DropdownItem>
      </DropdownMenu>
    </Dropdown>
  );
}

afterEach(cleanup);

describe("reactstrap Dropdown under StrictMode", () => {
  it("positions the menu with Popper (a transform), not at its initial left/top 0", async () => {
    render(
      <StrictMode>
        <Menu />
      </StrictMode>
    );
    await userEvent.click(screen.getByRole("button", { name: "More actions" }));
    const menu = screen.getByRole("menu");
    await waitFor(() => expect(menu.style.transform).toMatch(/translate/));
  });
});
