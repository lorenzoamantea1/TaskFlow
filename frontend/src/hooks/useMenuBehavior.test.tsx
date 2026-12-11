import { useRef, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  menuRovingKeyDown,
  useMenuAutoFocus,
  useMenuDismiss,
} from "./useMenuBehavior";

function item(label: string, disabled = false) {
  return (
    <button key={label} type="button" role="menuitem" disabled={disabled}>
      {label}
    </button>
  );
}

function DismissHarness({
  onClose,
  withTrigger = false,
}: {
  onClose: () => void;
  withTrigger?: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useMenuDismiss(container, true, onClose, withTrigger ? trigger : undefined);
  return (
    <div>
      {withTrigger && (
        <button type="button" ref={trigger}>
          trigger
        </button>
      )}
      <div ref={container}>
        <span data-testid="inside">inside</span>
      </div>
    </div>
  );
}

describe("useMenuDismiss", () => {
  it("closes on Escape and restores focus to the trigger", async () => {
    const onClose = vi.fn();
    render(<DismissHarness onClose={onClose} withTrigger />);
    const trigger = screen.getByRole("button", { name: "trigger" });
    trigger.focus();

    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger);
  });

  it("ignores pointerdowns inside the container but closes for outside ones", async () => {
    const onClose = vi.fn();
    render(<DismissHarness onClose={onClose} />);

    await userEvent.click(screen.getByTestId("inside"));
    expect(onClose).not.toHaveBeenCalled();

    const outside = document.createElement("div");
    document.body.append(outside);
    await userEvent.click(outside);
    expect(onClose).toHaveBeenCalled();
    outside.remove();
  });
});

function AutoFocusHarness() {
  const container = useRef<HTMLDivElement>(null);
  useMenuAutoFocus(container, true);
  return (
    <div ref={container}>
      {item("Disabled", true)}
      {item("First")}
      {item("Second")}
    </div>
  );
}

describe("useMenuAutoFocus", () => {
  it("focuses the first enabled menuitem, skipping disabled ones", () => {
    render(<AutoFocusHarness />);
    expect(document.activeElement).toHaveTextContent("First");
  });
});

function RovingMenu() {
  const ref = useRef<HTMLDivElement>(null);
  const [, setTick] = useState(0);
  return (
    <div
      ref={ref}
      data-testid="menu"
      onKeyDown={(event) => {
        menuRovingKeyDown(event, ref);
        setTick((value) => value + 1);
      }}
    >
      {item("Alpha")}
      {item("Beta", true)}
      {item("Gamma")}
    </div>
  );
}

describe("menuRovingKeyDown", () => {
  it("moves focus with arrows (wrapping) and Home/End", async () => {
    render(<RovingMenu />);
    const menu = screen.getByTestId("menu");
    const items = Array.from(
      menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    );
    const [alpha, beta, gamma] = items;
    expect(beta.disabled).toBe(true);

    alpha.focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(gamma); // Beta is disabled -> skipped

    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(alpha); // wraps

    await userEvent.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(gamma); // wraps backwards

    await userEvent.keyboard("{Home}");
    expect(document.activeElement).toBe(alpha);

    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(gamma);
  });
});