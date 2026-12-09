import Link from "next/link";
import { Suspense } from "react";
import {
  BarChart3,
  Bell,
  CheckCircle2,
  KanbanSquare,
  ShieldCheck,
  Users,
} from "lucide-react";
import { LandingCta } from "@/components/marketing/LandingCta";
import { MockBoard } from "@/components/marketing/MockBoard";
import { Icon } from "@/components/ui/Icon";
import { APP_NAME } from "@/utils/cn";

const FEATURES = [
  {
    icon: KanbanSquare,
    title: "Drag & drop kanban",
    body: "Five stages from backlog to done, with optimistic moves that survive reconnects.",
  },
  {
    icon: Users,
    title: "Teams & roles",
    body: "Invite people by email and manage owner, admin, member and viewer permissions.",
  },
  {
    icon: Bell,
    title: "Live notifications",
    body: "Assignments, comments, invitations and overdue alerts arrive over websockets.",
  },
  {
    icon: BarChart3,
    title: "Analytics that update",
    body: "Weekly throughput, per-user completion, overdue share and average cycle time.",
  },
  {
    icon: CheckCircle2,
    title: "Tasks with everything",
    body: "Tags, due dates, priorities, comments, attachments and a full activity trail.",
  },
  {
    icon: ShieldCheck,
    title: "Permission-aware UI",
    body: "Viewers see, members do, admins manage — mirrors the API's RBAC rules.",
  },
];

export default function LandingPage() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      {/* 56px marketing topbar (plan §4.1). */}
      <header className="sticky top-0 z-20 border-b border-line bg-surface/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link
            href="/"
            className="flex items-center gap-2 font-semibold text-ink-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <span className="grid h-7 w-7 place-items-center rounded-md bg-ink-1 text-canvas">
              <Icon icon={KanbanSquare} className="h-4 w-4" />
            </span>
            {APP_NAME}
          </Link>
          <nav className="flex items-center gap-2">
            <Link href="/login" className="btn btn-ghost">
              Sign in
            </Link>
            <Link href="/register" className="btn btn-primary">
              Get started
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero split: solid display headline + the product as artifact. */}
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-16 sm:px-6 sm:py-24 lg:min-h-[520px] lg:grid-cols-2">
          <div className="max-w-2xl">
            <span className="inline-flex items-center rounded-sm border border-line bg-surface px-2.5 py-1 text-micro font-medium text-ink-2">
              Projects · Tasks · Teams · Analytics
            </span>
            <h1 className="mt-4 text-[2.75rem] font-semibold leading-[1.1] tracking-[-0.02em] text-ink-1">
              Plan the work. Then watch it move.
            </h1>
            <p className="mt-4 text-base text-ink-2">
              {APP_NAME} pairs a fast kanban board with teams, comments, attachments
              and analytics, so your project never loses its status — and your
              weekly report writes itself.
            </p>
            <div className="mt-8">
              <Suspense fallback={<div className="h-10 w-64 skeleton" />}>
                <LandingCta />
              </Suspense>
            </div>
          </div>
          <MockBoard className="justify-self-stretch" />
        </section>

        {/* Features: borderless cells separated by hairlines (gap-px on a
            line-colored track), accent icons on tinted squircles. */}
        <section className="border-y border-line bg-surface">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
            <h2 className="text-2xl font-semibold tracking-[-0.01em] text-ink-1">
              Everything a small team needs
            </h2>
            <p className="mt-2 max-w-xl text-ui text-ink-2">
              No configuration marathon — create a project, invite people, drag the
              first card.
            </p>
            <div className="mt-8 grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((feature) => (
                <div key={feature.title} className="bg-surface p-6">
                  <span className="grid h-10 w-10 place-items-center rounded-md bg-accent-soft text-accent">
                    <Icon icon={feature.icon} className="h-5 w-5" />
                  </span>
                  <h3 className="mt-3 text-body font-semibold text-ink-1">
                    {feature.title}
                  </h3>
                  <p className="mt-1 text-ui text-ink-2">{feature.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* CTA band: sunken panel, single ink action. */}
        <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <div className="flex flex-col items-start justify-between gap-6 rounded-lg bg-surface-2 p-8 sm:flex-row sm:items-center sm:p-10">
            <div>
              <h2 className="text-2xl font-semibold tracking-[-0.01em] text-ink-1">
                Ready to see your week close out?
              </h2>
              <p className="mt-1 text-ui text-ink-2">
                Registration takes under a minute. No credit card, no seat minimums.
              </p>
            </div>
            <Link href="/register" className="btn btn-primary h-10 px-4">
              Create an account
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-line py-6 text-ui text-ink-3">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 sm:px-6">
          <span>© {APP_NAME} — built for small teams</span>
          <span className="flex gap-4">
            <Link href="/login" className="hover:text-accent-strong">
              Sign in
            </Link>
            <Link href="/forgot-password" className="hover:text-accent-strong">
              Forgot password
            </Link>
          </span>
        </div>
      </footer>
    </div>
  );
}