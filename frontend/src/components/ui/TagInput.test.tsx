import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TagInput } from "./TagInput";

function Harness({
  initial = [],
  suggestions = [],
  onChange = vi.fn(),
}: {
  initial?: string[];
  suggestions?: string[];
  onChange?: (tags: string[]) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <TagInput
        id="tags"
        value={value}
        onChange={(tags) => {
          setValue(tags);
          onChange(tags);
        }}
        suggestions={suggestions}
      />
      <output data-testid="value">{JSON.stringify(value)}</output>
    </>
  );
}

function currentTags(): string[] {
  return JSON.parse(screen.getByTestId("value").textContent ?? "[]") as string[];
}

describe("TagInput", () => {
  it("adds normalized tags on Enter and comma", async () => {
    render(<Harness />);
    const input = screen.getByPlaceholderText(/Add a tag/);
    // Trim + lowercase; a leading "#" is stripped.
    await userEvent.type(input, "  Design ");
    await userEvent.keyboard("{Enter}");
    expect(currentTags()).toEqual(["design"]);

    await userEvent.type(input, "#docs,");
    expect(currentTags()).toEqual(["design", "docs"]);
  });

  it("ignores empty and duplicate entries", async () => {
    render(<Harness initial={["design"]} />);
    const input = screen.getByPlaceholderText(/Add a tag/);
    await userEvent.type(input, "   ");
    await userEvent.keyboard("{Enter}");
    expect(currentTags()).toEqual(["design"]);

    await userEvent.type(input, " DESIGN ");
    await userEvent.keyboard("{Enter}");
    // Duplicate is swallowed but the draft still clears.
    expect(currentTags()).toEqual(["design"]);
    expect(input).toHaveValue("");
  });

  it("Backspace on an empty draft removes the last tag", async () => {
    render(<Harness initial={["design", "api"]} />);
    const input = screen.getByPlaceholderText(/Add a tag/);
    await userEvent.click(input);
    await userEvent.keyboard("{Backspace}");
    expect(currentTags()).toEqual(["design"]);
  });

  it("commits the draft on blur", async () => {
    render(<Harness />);
    const input = screen.getByPlaceholderText(/Add a tag/);
    await userEvent.type(input, "infra");
    await userEvent.click(document.body);
    expect(currentTags()).toEqual(["infra"]);
  });

  it("removes a tag through its chip button", async () => {
    render(<Harness initial={["design", "api"]} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove tag design" }));
    expect(currentTags()).toEqual(["api"]);
  });

  it("shows unused suggestions and adds on click", async () => {
    render(<Harness initial={["design"]} suggestions={["design", "api", "docs", "ux"]} />);
    expect(screen.getByRole("button", { name: "#api" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "#docs" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "#design" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "#api" }));
    expect(currentTags()).toEqual(["design", "api"]);
    expect(screen.queryByRole("button", { name: "#api" })).not.toBeInTheDocument();
  });

  it("caps suggestions at six", async () => {
    render(
      <Harness
        suggestions={["a", "b", "c", "d", "e", "f", "g", "h"]}
      />,
    );
    expect(screen.getByRole("button", { name: "#a" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "#f" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "#g" })).not.toBeInTheDocument();
  });

  it("refuses to go past 50 tags and explains why (audit-6 F4)", async () => {
    // Backend cap: tags Field(max_length=50) — beyond it every save 422'd
    // with an opaque error, so the input now refuses at the cap.
    const fifty = Array.from({ length: 50 }, (_, index) => `tag${index}`);
    render(
      <Harness initial={fifty} suggestions={["fresh"]} />,
    );
    expect(screen.getByPlaceholderText(/Add a tag/)).toBeDisabled();
    expect(screen.getByText(/Tag limit \(50\) reached/)).toBeInTheDocument();
    // Suggestions are hidden at the cap — clicking one would be refused.
    expect(screen.queryByRole("button", { name: "#fresh" })).not.toBeInTheDocument();
    expect(currentTags()).toHaveLength(50);

    // Removing a tag re-enables the input.
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Remove tag tag0" }));
    expect(screen.getByPlaceholderText(/Add a tag/)).toBeEnabled();
    expect(currentTags()).toHaveLength(49);
  });
});
