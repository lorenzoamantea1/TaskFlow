import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemberTable, type MemberTableRow } from "@/components/ui/MemberTable";
import type { Role } from "@/types/api";

function member(user_id: number, username: string, role: Role): MemberTableRow {
  return { user_id, username, email: `${username}@example.com`, role };
}

const ME = member(1, "me", "member");
const OTHER = member(2, "other", "member");
const OWNER = member(3, "boss", "owner");

function renderTable(
  overrides: Partial<Parameters<typeof MemberTable>[0]> = {},
) {
  const onRequestRemove = vi.fn();
  const onChangeRole = vi.fn();
  const onRequestLeave = vi.fn();
  const utils = render(
    <MemberTable
      members={[ME, OTHER, OWNER]}
      canManage={false}
      onChangeRole={onChangeRole}
      onRequestRemove={onRequestRemove}
      {...overrides}
      leave={
        overrides.leave === undefined
          ? { currentUserId: ME.user_id, onRequestLeave }
          : overrides.leave
      }
    />,
  );
  return { ...utils, onRequestRemove, onChangeRole, onRequestLeave };
}

describe("MemberTable leave action (Batch 6 §6)", () => {
  it("offers Leave only on the current user's own non-owner row", () => {
    renderTable();

    // The actions column exists (leave is offered) but only my row has a menu.
    expect(screen.getByRole("button", { name: "Actions for me" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Actions for other" })).not.toBeInTheDocument();
    // Owners never get a leave option.
    expect(screen.queryByRole("button", { name: "Actions for boss" })).not.toBeInTheDocument();
  });

  it("leaving asks the parent to confirm and passes the member", () => {
    const { onRequestLeave } = renderTable();

    fireEvent.click(screen.getByRole("button", { name: "Actions for me" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Leave team" }));

    expect(onRequestLeave).toHaveBeenCalledTimes(1);
    expect(onRequestLeave.mock.calls[0][0]).toMatchObject({ user_id: ME.user_id });
  });

  it("hides Leave for the owner even when the owner is the current user", () => {
    // The current user is the owner: owners never get a Leave option, and no
    // manager is present, so no row offers any action at all.
    renderTable({ leave: { currentUserId: OWNER.user_id, onRequestLeave: vi.fn() } });

    expect(
      screen.queryByRole("button", { name: /Actions for/ }),
    ).not.toBeInTheDocument();
  });

  it("managers still get Remove; self rows get Remove + Leave", () => {
    const onRequestRemove = vi.fn();
    const onRequestLeave = vi.fn();
    render(
      <MemberTable
        members={[ME, OTHER, OWNER]}
        canManage={true}
        onChangeRole={vi.fn()}
        onRequestRemove={onRequestRemove}
        leave={{ currentUserId: ME.user_id, onRequestLeave }}
      />,
    );

    // My row: both actions (manager remove + self leave).
    fireEvent.click(screen.getByRole("button", { name: "Actions for me" }));
    expect(screen.getByRole("menuitem", { name: "Remove" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Leave team" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "Leave team" }));
    expect(onRequestLeave).toHaveBeenCalledTimes(1);
    expect(onRequestRemove).not.toHaveBeenCalled();

    // Another member's row: Remove only, no Leave.
    fireEvent.click(screen.getByRole("button", { name: "Actions for other" }));
    expect(screen.getByRole("menuitem", { name: "Remove" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Leave team" })).not.toBeInTheDocument();
  });

  it("renders no actions column at all without manage or leave", () => {
    render(
      <MemberTable
        members={[ME, OTHER]}
        canManage={false}
        onChangeRole={vi.fn()}
        onRequestRemove={vi.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: /Actions for/ })).not.toBeInTheDocument();
  });
});