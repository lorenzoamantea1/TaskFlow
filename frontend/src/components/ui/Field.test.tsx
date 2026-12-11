import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { Field, Input, Textarea } from "./Field";

// audit-8 a11y P2-6: Field publishes its error/hint ids (and the required
// flag) through context so every Input/Textarea/Select inside picks up
// aria-describedby / aria-required automatically.
describe("Field a11y associations", () => {
  it("points the input at the error message", () => {
    const { container } = render(
      <Field label="Title" htmlFor="t1" error="Title is required">
        <Input id="t1" invalid />
      </Field>,
    );
    const input = container.querySelector("#t1")!;
    const error = screen.getByRole("alert");
    expect(error.id).toBeTruthy();
    expect(input).toHaveAttribute("aria-describedby", error.id);
    expect(input).toHaveAttribute("aria-invalid", "true");
  });

  it("falls back to the hint when there is no error", () => {
    const { container } = render(
      <Field label="Title" htmlFor="t2" hint="Shown on the board">
        <Input id="t2" />
      </Field>,
    );
    const input = container.querySelector("#t2")!;
    expect(input).toHaveAttribute(
      "aria-describedby",
      screen.getByText("Shown on the board").id,
    );
  });

  it("announces required state and hides the decorative asterisk", () => {
    const { container } = render(
      <Field label="Title" htmlFor="t3" required>
        <Input id="t3" />
      </Field>,
    );
    expect(container.querySelector("#t3")).toHaveAttribute("aria-required", "true");
    expect(screen.getByText("*")).toHaveAttribute("aria-hidden", "true");
  });

  it("merges a caller-provided aria-describedby with the field error", () => {
    const { container } = render(
      <Field label="Title" htmlFor="t4" error="Bad value">
        <Input id="t4" aria-describedby="custom-help" />
      </Field>,
    );
    const described = container.querySelector("#t4")!.getAttribute("aria-describedby")!;
    expect(described).toContain("custom-help");
    expect(described).toContain(screen.getByRole("alert").id);
  });

  it("works for textareas too", () => {
    const { container } = render(
      <Field label="Description" htmlFor="d1" error="Too long">
        <Textarea id="d1" invalid />
      </Field>,
    );
    expect(container.querySelector("#d1")).toHaveAttribute(
      "aria-describedby",
      screen.getByRole("alert").id,
    );
  });
});