import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SettingsView } from "./SettingsView";
import { useAuthStore } from "@/stores/auth";
import { useSettingsStore } from "@/stores/settings";
import { useToastStore } from "@/stores/toast";

const { pushMock, logoutMock } = vi.hoisted(() => ({
  pushMock: vi.fn(),
  logoutMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: pushMock }),
}));

beforeEach(() => {
  pushMock.mockReset();
  logoutMock.mockReset();
  logoutMock.mockResolvedValue(undefined);
  useSettingsStore.setState({ theme: "system", projectsView: "grid" });
  useToastStore.setState({ toasts: [] });
  useAuthStore.setState({
    user: null,
    status: "anonymous",
    ready: true,
    logout: logoutMock as unknown as () => Promise<void>,
  });
});

describe("SettingsView", () => {
  it("switches the theme through the segmented control", async () => {
    render(<SettingsView />);
    expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();

    await userEvent.click(
      within(screen.getByRole("group", { name: "Theme" })).getByRole("button", {
        name: /Dark/,
      }),
    );
    expect(useSettingsStore.getState().theme).toBe("dark");
  });

  it("resets preferences back to defaults with a toast", async () => {
    useSettingsStore.setState({ theme: "dark", projectsView: "list" });
    render(<SettingsView />);

    await userEvent.click(screen.getByRole("button", { name: /Reset preferences/ }));
    const state = useSettingsStore.getState();
    expect(state.theme).toBe("system");
    expect(state.projectsView).toBe("grid");
    expect(
      useToastStore.getState().toasts.map((toast) => toast.title),
    ).toContain("Preferences reset");
  });

  it("signs out and lands on the login page", async () => {
    render(<SettingsView />);
    await userEvent.click(screen.getByRole("button", { name: /Sign out/ }));

    await waitFor(() => expect(logoutMock).toHaveBeenCalled());
    expect(pushMock).toHaveBeenCalledWith("/login");
  });
});