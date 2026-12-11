"use client";

import { useState, type FormEvent } from "react";
import { ROLES, type Role } from "@/types/api";
import { ROLE_BADGE, ROLE_LABELS } from "@/utils/labels";
import { isOwnerRow } from "@/utils/rbac";
import { Avatar } from "@/components/ui/Avatar";
import { PillBadge } from "@/components/ui/Badge";
import { Field, Input, Select } from "@/components/ui/Field";
import { Menu, type MenuItem } from "@/components/ui/Menu";

/**
 * Self-leave configuration (Batch 6 §6): when provided, the current user's
 * own non-owner row gets a "Leave team" action (owners can never leave —
 * the backend rejects it too). Optional so project member tables, which have
 * no leave concept, keep rendering unchanged.
 */
export interface MemberTableLeave {
  currentUserId: number | null | undefined;
  onRequestLeave: (member: MemberTableRow) => void;
  busy?: boolean;
  label?: string;
}

/** Member row shape shared by projects and teams (both carry these fields). */
export interface MemberTableRow {
  user_id: number;
  username: string;
  avatar_url?: string | null;
  email?: string | null;
  role: Role;
}

/**
 * Shared member-management table (plan §5.8, IMPROVEMENT_PLAN §5.7): the
 * markup ProjectDetailView and TeamDetailView used to duplicate lives here
 * once — optional invite row on top, then a `scope="col"` table with
 * avatar+name identity, a role control (owners get the ink chip) and a kebab
 * whose Remove action is confirmed by the PARENT (onRequestRemove).
 *
 * Pending flags are per row (roleBusyId / removeBusyId) so one in-flight
 * mutation never disables the whole table (IMPROVEMENT_PLAN §5.4).
 */
export function MemberTable({
  members,
  canManage,
  onInvite,
  invitePending = false,
  roleBusyId = null,
  removeBusyId = null,
  onChangeRole,
  onRequestRemove,
  leave,
  idPrefix = "member",
  className,
}: {
  members: MemberTableRow[];
  canManage: boolean;
  onInvite?: (email: string, role: Role) => void | Promise<unknown>;
  invitePending?: boolean;
  roleBusyId?: number | null;
  removeBusyId?: number | null;
  onChangeRole: (userId: number, role: Role) => void;
  onRequestRemove: (member: MemberTableRow) => void;
  /** Self-leave config (teams only); owners never see the action. */
  leave?: MemberTableLeave;
  idPrefix?: string;
  className?: string;
}) {
  // The actions column exists when managers can remove people OR when the
  // viewer might leave (a non-manager member has no other column).
  const showActions = canManage || leave?.currentUserId != null;
  return (
    <div className={className}>
      {canManage && onInvite && (
        <InviteRow idPrefix={idPrefix} pending={invitePending} onInvite={onInvite} />
      )}

      {/* No overflow wrapper: the kebab popups must escape the table box. */}
      <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-line">
              <th
                scope="col"
                className="px-2 py-2 text-micro font-medium uppercase tracking-[0.04em] text-ink-3"
              >
                Member
              </th>
              <th
                scope="col"
                className="px-2 py-2 text-micro font-medium uppercase tracking-[0.04em] text-ink-3"
              >
                Role
              </th>
              {showActions && (
                <th
                  scope="col"
                  className="px-2 py-2 text-right text-micro font-medium uppercase tracking-[0.04em] text-ink-3"
                >
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {members.map((member) => (
              <tr
                key={member.user_id}
                className="transition-colors hover:bg-surface-2/60"
              >
                <td className="px-2 py-2.5">
                  <span className="flex items-center gap-2.5">
                    <Avatar name={member.username} avatarUrl={member.avatar_url} size="sm" />
                    <span className="min-w-0">
                      <span className="block truncate text-ui font-medium text-ink-1">
                        {member.username}
                      </span>
                      {member.email && (
                        <span className="block truncate text-caption text-ink-3">
                          {member.email}
                        </span>
                      )}
                    </span>
                  </span>
                </td>
                <td className="px-2 py-2.5">
                  {isOwnerRow(member.role) ? (
                    <PillBadge className={ROLE_BADGE.owner}>{ROLE_LABELS.owner}</PillBadge>
                  ) : canManage ? (
                    <Select
                      aria-label={`Role for ${member.username}`}
                      value={member.role}
                      className="h-8 w-auto py-0"
                      disabled={
                        roleBusyId === member.user_id || removeBusyId === member.user_id
                      }
                      onChange={(event) =>
                        onChangeRole(member.user_id, event.target.value as Role)
                      }
                    >
                      {ROLES.filter((r) => r !== "owner").map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABELS[r]}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <PillBadge className={ROLE_BADGE[member.role]}>
                      {ROLE_LABELS[member.role]}
                    </PillBadge>
                  )}
                </td>
                {showActions && (
                  <td className="px-2 py-2.5 text-right align-middle">
                    {(() => {
                      const items: MenuItem[] = [];
                      if (canManage && !isOwnerRow(member.role)) {
                        items.push({
                          key: "remove",
                          label: "Remove",
                          danger: true,
                          disabled: removeBusyId === member.user_id,
                          onSelect: () => onRequestRemove(member),
                        });
                      }
                      // Self-leave: only the current user's own row, and
                      // never for an owner (backend rejects it as well).
                      if (
                        leave &&
                        leave.currentUserId === member.user_id &&
                        !isOwnerRow(member.role)
                      ) {
                        items.push({
                          key: "leave",
                          label: leave.label ?? "Leave team",
                          disabled: leave.busy,
                          onSelect: () => leave.onRequestLeave(member),
                        });
                      }
                      if (items.length === 0) return null;
                      return (
                        <Menu
                          label={`Actions for ${member.username}`}
                          width="w-44"
                          items={items}
                        />
                      );
                    })()}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
    </div>
  );
}

/**
 * Invite row above the table (plan §4.5/§4.8). The draft clears only when the
 * parent's onInvite promise resolves, so a failed invite keeps what was typed.
 */
function InviteRow({
  idPrefix,
  pending,
  onInvite,
}: {
  idPrefix: string;
  pending: boolean;
  onInvite: (email: string, role: Role) => void | Promise<unknown>;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("member");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim()) return;
    // Keep the draft on failure; the parent's toast surfaces the error —
    // without the catch the mutateAsync rejection escapes as an unhandled
    // promise rejection (audit-4 F-P3-3).
    void Promise.resolve(onInvite(email.trim(), role))
      .then(() => setEmail(""))
      .catch(() => {});
  };

  return (
    <form className="mb-4 flex flex-wrap items-end gap-3" onSubmit={submit}>
      <Field
        label="Invite by email"
        htmlFor={`${idPrefix}-invite-email`}
        className="min-w-48 flex-1"
      >
        <Input
          id={`${idPrefix}-invite-email`}
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="teammate@example.com"
        />
      </Field>
      <Field label="Role" htmlFor={`${idPrefix}-invite-role`}>
        <Select
          id={`${idPrefix}-invite-role`}
          value={role}
          onChange={(event) => setRole(event.target.value as Role)}
        >
          {ROLES.filter((r) => r !== "owner").map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </Select>
      </Field>
      <button type="submit" disabled={pending} className="btn btn-secondary">
        {pending ? "Inviting…" : "Invite"}
      </button>
    </form>
  );
}