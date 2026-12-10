/**
 * §5.7 regression guard: every app page exports page metadata. Titles are
 * plain strings — the root layout's `title.template` (" %s · TaskFlow")
 * appends the brand — and dynamic segments use static titles because the
 * entity names are fetched client-side (no server-side generateMetadata
 * lookup is wired).
 */
import { describe, expect, it } from "vitest";
import type { Metadata } from "next";
import * as analyticsPage from "@/app/(app)/analytics/page";
import * as dashboardPage from "@/app/(app)/dashboard/page";
import * as notificationsPage from "@/app/(app)/notifications/page";
import * as profilePage from "@/app/(app)/profile/page";
import * as projectDetailPage from "@/app/(app)/projects/[id]/page";
import * as boardPage from "@/app/(app)/projects/[id]/board/page";
import * as taskDetailPage from "@/app/(app)/projects/[id]/tasks/[taskId]/page";
import * as projectsPage from "@/app/(app)/projects/page";
import * as searchPage from "@/app/(app)/search/page";
import * as settingsPage from "@/app/(app)/settings/page";
import * as teamDetailPage from "@/app/(app)/teams/[id]/page";
import * as teamsPage from "@/app/(app)/teams/page";
import * as forgotPasswordPage from "@/app/forgot-password/page";
import * as landingPage from "@/app/page";
import * as loginPage from "@/app/login/page";
import * as registerPage from "@/app/register/page";
import * as resetPasswordPage from "@/app/reset-password/page";
import * as verifyEmailPage from "@/app/verify-email/page";

interface PageModule {
  default: unknown;
  metadata?: Metadata;
}

const TITLED_PAGES: [string, PageModule][] = [
  ["analytics", analyticsPage],
  ["dashboard", dashboardPage],
  ["notifications", notificationsPage],
  ["profile", profilePage],
  ["projects/[id]", projectDetailPage],
  ["projects/[id]/board", boardPage],
  ["projects/[id]/tasks/[taskId]", taskDetailPage],
  ["projects", projectsPage],
  ["search", searchPage],
  ["settings", settingsPage],
  ["teams/[id]", teamDetailPage],
  ["teams", teamsPage],
  ["forgot-password", forgotPasswordPage],
  ["login", loginPage],
  ["register", registerPage],
  ["reset-password", resetPasswordPage],
  ["verify-email", verifyEmailPage],
];

describe("per-page metadata (§5.7)", () => {
  it.each(TITLED_PAGES)("%s exports a page component + metadata title", (_name, mod) => {
    expect(typeof mod.default).toBe("function");
    expect(mod.metadata?.title).toBeTruthy();
  });

  it("authenticated app pages also carry descriptions", () => {
    const authedPages: [string, PageModule][] = [
      ["analytics", analyticsPage],
      ["dashboard", dashboardPage],
      ["notifications", notificationsPage],
      ["profile", profilePage],
      ["projects/[id]", projectDetailPage],
      ["projects/[id]/board", boardPage],
      ["projects/[id]/tasks/[taskId]", taskDetailPage],
      ["projects", projectsPage],
      ["search", searchPage],
      ["settings", settingsPage],
      ["teams/[id]", teamDetailPage],
      ["teams", teamsPage],
    ];
    for (const [name, mod] of authedPages) {
      expect(mod.metadata?.description, `${name} description`).toBeTruthy();
    }
  });

  it("the landing page stays metadata-less (root layout default title)", () => {
    expect(typeof landingPage.default).toBe("function");
    expect((landingPage as PageModule).metadata).toBeUndefined();
  });
});