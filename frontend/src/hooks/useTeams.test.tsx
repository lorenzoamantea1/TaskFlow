import { describe, expect, it } from "vitest";
import { createTestQueryClient, wrapperFor } from "@/test/utils";
import { act, renderHook, waitFor } from "@testing-library/react";
import { queryKeys } from "@/services/queryKeys";
import {
  useDeleteTeam,
  useTeam,
  useTeamMemberMutations,
  useUpdateTeam,
} from "@/hooks/useTeams";
import { useToastStore } from "@/stores/toast";
import { fetchCalls, mockFetch } from "@/test/fetchMock";
import type { Team } from "@/types/api";

function teamFixture(overrides: Partial<Team> = {}): Team {
  return {
    id: 5,
    name: "Platform",
    description: null,
    owner_id: 1,
    created_at: "2026-01-01T00:00:00Z",
    members: [],
    ...overrides,
  };
}

describe("useTeams", () => {
  it("useTeam stays disabled for a null id", async () => {
    mockFetch("GET", /\/api\/teams\/\d+$/, { json: teamFixture() });
    const client = createTestQueryClient();
    const { result } = renderHook(() => useTeam(null), {
      wrapper: wrapperFor(client),
    });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(result.current.fetchStatus).toBe("idle");
    expect(fetchCalls.find((call) => call.url.includes("/api/teams/"))).toBeUndefined();
  });

  it("useUpdateTeam writes the detail cache and toasts", async () => {
    mockFetch("PUT", /\/api\/teams\/5$/, {
      json: teamFixture({ name: "Platform Core" }),
    });
    mockFetch("GET", /\/api\/teams(\?|$)/, {
      json: { items: [], total: 0, page: 1, page_size: 50, pages: 1 },
    });
    useToastStore.getState().clear();
    const client = createTestQueryClient();
    const { result } = renderHook(() => useUpdateTeam(5), {
      wrapper: wrapperFor(client),
    });

    await act(async () => {
      result.current.mutate({ name: "Platform Core" });
    });

    await waitFor(() => {
      expect(client.getQueryData(queryKeys.team(5))).toMatchObject({
        name: "Platform Core",
      });
    });
    expect(
      useToastStore.getState().toasts.map((t) => t.title),
    ).toContain("Team updated");
  });

  it("useDeleteTeam drops the detail cache and toasts", async () => {
    mockFetch("GET", /\/api\/teams\/5$/, { json: teamFixture() });
    mockFetch("DELETE", /\/api\/teams\/5$/, { json: { ok: true } });
    mockFetch("GET", /\/api\/teams(\?|$)/, {
      json: { items: [], total: 0, page: 1, page_size: 50, pages: 1 },
    });
    useToastStore.getState().clear();
    const client = createTestQueryClient();

    const detail = renderHook(() => useTeam(5), { wrapper: wrapperFor(client) });
    await waitFor(() => expect(detail.result.current.data).toBeDefined());

    const { result } = renderHook(() => useDeleteTeam(), {
      wrapper: wrapperFor(client),
    });
    await act(async () => {
      result.current.mutate(5);
    });

    await waitFor(() =>
      expect(
        useToastStore.getState().toasts.map((t) => t.title),
      ).toContain("Team deleted"),
    );
    expect(client.getQueryData(queryKeys.team(5))).toBeUndefined();
  });

  it("member invite stores the updated team and names the invitee", async () => {
    mockFetch("POST", /\/api\/teams\/5\/members$/, {
      json: teamFixture({
        members: [
          {
            user_id: 9,
            username: "newbie",
            email: "newbie@example.test",
            avatar_url: null,
            role: "member",
            joined_at: "2026-01-01T00:00:00Z",
          },
        ],
      }),
    });
    mockFetch("GET", /\/api\/teams(\?|$)/, {
      json: { items: [], total: 0, page: 1, page_size: 50, pages: 1 },
    });
    useToastStore.getState().clear();
    const client = createTestQueryClient();
    const { result } = renderHook(() => useTeamMemberMutations(5), {
      wrapper: wrapperFor(client),
    });

    await act(async () => {
      result.current.invite.mutate({ email: "newbie@example.test", role: "member" });
    });

    await waitFor(() => {
      expect(client.getQueryData(queryKeys.team(5))).toMatchObject({
        members: [{ user_id: 9, username: "newbie" }],
      });
    });
    expect(
      useToastStore.getState().toasts.some((t) =>
        /newbie@example\.test/.test(t.description ?? ""),
      ),
    ).toBe(true);
  });
});