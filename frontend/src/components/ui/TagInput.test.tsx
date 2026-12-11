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
});