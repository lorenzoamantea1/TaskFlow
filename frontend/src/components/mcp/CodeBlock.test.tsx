import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CodeBlock } from "./CodeBlock";
import { useToastStore } from "@/stores/toast";

const writeText = vi.fn();

beforeEach(() => {
  writeText.mockReset();
  writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
  useToastStore.setState({ toasts: [] });
});

describe("CodeBlock", () => {
  it("renders the snippet and an explicit copy affordance", () => {
    render(<CodeBlock code='{"server": "taskflow"}' label="Client config" />);
    expect(screen.getByText('{"server": "taskflow"}')).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Copy Client config to clipboard" }),
    ).toBeInTheDocument();
  });

  it("falls back to a generic label when none is given", () => {
    render(<CodeBlock code="npx taskflow-mcp" />);
    expect(
      screen.getByRole("button", { name: "Copy to clipboard" }),
    ).toBeInTheDocument();
  });

  it("copies the code and confirms with a toast", async () => {
    render(<CodeBlock code="secret-token" />);
    await userEvent.click(screen.getByRole("button", { name: "Copy to clipboard" }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith("secret-token"));
    expect(
      useToastStore.getState().toasts.map((toast) => toast.title),
    ).toContain("Copied to clipboard");
  });

  it("surfaces a blocked clipboard as an error toast", async () => {
    writeText.mockRejectedValue(new Error("blocked"));
    render(<CodeBlock code="secret-token" />);
    await userEvent.click(screen.getByRole("button", { name: "Copy to clipboard" }));

    await waitFor(() =>
      expect(
        useToastStore.getState().toasts.some(
          (toast) => toast.title === "Copy failed",
        ),
      ).toBe(true),
    );
  });
});