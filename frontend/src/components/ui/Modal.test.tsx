import { useState } from "react";
import { render, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Modal } from "@/components/ui/Modal";

function TwoFieldModal({ onClose }: { onClose: () => void }) {
  // State lives in the component that owns the modal, so every keystroke
  // re-renders it and hands Modal a brand-new `onClose` identity — exactly the
  // condition that used to make the auto-focus effect re-run and steal focus.
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  return (
    <Modal open onClose={onClose} title="Test modal">
      <input id="first" value={a} onChange={(e) => setA(e.target.value)} />
      <input id="second" value={b} onChange={(e) => setB(e.target.value)} />
    </Modal>
  );
}

describe("Modal focus handling", () => {
  it("keeps focus in the second field while typing (regression: focus theft)", async () => {
    const user = userEvent.setup();
    render(<TwoFieldModal onClose={vi.fn()} />);

    await waitFor(() => expect(document.activeElement).toBe(document.getElementById("first")));

    await user.click(document.getElementById("second")!);
    // type several characters; none of the re-renders may steal focus back
    await user.type(document.getElementById("second")!, "abc");

    expect(document.getElementById("second")).toHaveValue("abc");
    expect(document.activeElement).toBe(document.getElementById("second"));
  });
});
