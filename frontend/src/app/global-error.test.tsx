import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import userEvent from "@testing-library/user-event";
import GlobalError from "@/app/global-error";

// The boundary logs the caught error; keep test output clean.
vi.spyOn(console, "error").mockImplementation(() => {});

function renderGlobalError(retry = vi.fn()) {
  const result = render(
    <GlobalError
      error={new Error("layout blew up")}
      retry={retry}
    />,
  );
  return { ...result, retry };
}

describe("GlobalError (root-layout crash boundary)", () => {
  it("renders a branded error screen with a recovery action", () => {
    renderGlobalError();
    expect(
      screen.getByRole("heading", { name: /TaskFlow hit a critical error/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
  });

  it("the recovery button invokes the boundary retry()", async () => {
    const { retry } = renderGlobalError();
    await userEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it("renders its own html/body document (it replaces the root layout)", () => {
    // React DOM unwraps <html>/<body> when rendering into a detached
    // container, so assert the document structure via server rendering:
    // global-error must define <html> and <body> itself (Next 16
    // convention) because it replaces the root layout when active.
    const markup = renderToStaticMarkup(
      <GlobalError error={new Error("layout blew up")} retry={() => {}} />,
    );
    expect(markup.startsWith("<html")).toBe(true);
    expect(markup).toContain("<body");
    expect(markup).toContain("TaskFlow");
  });
});