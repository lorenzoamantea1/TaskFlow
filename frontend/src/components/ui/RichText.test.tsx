import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { RichText } from "./RichText";

describe("RichText", () => {
  it("renders paragraphs, bold and inline code", () => {
    const { container } = render(
      <RichText content={"First **bold** claim.\n\nThen `code` here."} />,
    );
    const paragraphs = container.querySelectorAll("p");
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[0]).toHaveTextContent("First bold claim.");
    expect(paragraphs[0].querySelector("strong")).toHaveTextContent("bold");
    expect(paragraphs[1].querySelector("code")).toHaveTextContent("code");
  });

  it("renders absolute and relative links", () => {
    render(
      <RichText content={
        "See [the docs](https://example.com/docs) or [home](/dashboard)."
      } />,
    );
    expect(screen.getByRole("link", { name: "the docs" })).toHaveAttribute(
      "href",
      "https://example.com/docs",
    );
    expect(screen.getByRole("link", { name: "home" })).toHaveAttribute(
      "href",
      "/dashboard",
    );
  });

  it("renders - and * bullet lists and flushes them before paragraphs", () => {
    const { container } = render(
      <RichText content={"- one\n* two\n\nA paragraph after."} />,
    );
    const lists = container.querySelectorAll("ul");
    expect(lists).toHaveLength(1);
    expect(lists[0].querySelectorAll("li")).toHaveLength(2);
    expect(lists[0]).toHaveTextContent("one");
    expect(lists[0]).toHaveTextContent("two");
    // The paragraph lands outside the list, not inside an <li>.
    expect(container.querySelector("p")?.closest("li")).toBeNull();
  });

  it("renders a trailing list after paragraphs", () => {
    const { container } = render(<RichText content={"Intro.\n\n- tail"} />);
    expect(container.querySelector("p")).toHaveTextContent("Intro.");
    expect(container.querySelector("ul li")).toHaveTextContent("tail");
  });

  it("never injects raw HTML", () => {
    const { container } = render(
      <RichText content={"<script>alert(1)</script> and <b>not bold</b>"} />,
    );
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
    expect(screen.getByText(/<script>alert\(1\)<\/script>/)).toBeInTheDocument();
  });
});