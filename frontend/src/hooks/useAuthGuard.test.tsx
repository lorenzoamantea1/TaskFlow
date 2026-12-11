import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useRedirectIfAuthenticated, useRequireAuth } from "./useAuthGuard";
import { useAuthStore } from "@/stores/auth";

const { replaceMock } = vi.hoisted(() => ({ replaceMock: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock, push: vi.fn() }),
}));

beforeEach(() => {
  replaceMock.mockReset();
  useAuthStore.setState({ user: null, status: "unknown", ready: false });
});

describe("useRequireAuth", () => {
  it("bounces anonymous visitors to /login once ready", () => {
    useAuthStore.setState({ status: "anonymous", ready: true });
    renderHook(() => useRequireAuth());
    expect(replaceMock).toHaveBeenCalledWith("/login");
  });

  it("leaves authenticated visitors alone", () => {
    useAuthStore.setState({ status: "authenticated", ready: true });
    renderHook(() => useRequireAuth());
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("waits for the session to resolve before redirecting", () => {
    useAuthStore.setState({ status: "anonymous", ready: false });
    renderHook(() => useRequireAuth());
    expect(replaceMock).not.toHaveBeenCalled();
  });
});

describe("useRedirectIfAuthenticated", () => {
  it("sends signed-in users to the dashboard", () => {
    useAuthStore.setState({ status: "authenticated", ready: true });
    renderHook(() => useRedirectIfAuthenticated());
    expect(replaceMock).toHaveBeenCalledWith("/dashboard");
  });

  it("keeps anonymous visitors on the auth screens", () => {
    useAuthStore.setState({ status: "anonymous", ready: true });
    renderHook(() => useRedirectIfAuthenticated());
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("does nothing until the session is resolved", () => {
    useAuthStore.setState({ status: "authenticated", ready: false });
    renderHook(() => useRedirectIfAuthenticated());
    expect(replaceMock).not.toHaveBeenCalled();
  });
});