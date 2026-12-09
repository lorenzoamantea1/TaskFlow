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
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-slate-200 bg-white/80 backdrop-blur dark:border-slate-800 dark:bg-slate-950/80">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2 font-semibold">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-slate-900 text-slate-50 dark:bg-slate-100 dark:text-slate-900">
              <KanbanSquare className="h-4 w-4" aria-hidden="true" />
            </span>
            {APP_NAME}
          </Link>
          <nav className="flex items-center gap-2 text-sm">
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
        <section className="relative overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-40 right-[-10%] h-[28rem] w-[28rem] rounded-full bg-indigo-200/50 blur-3xl dark:bg-indigo-900/30"
          />
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
            <div className="max-w-2xl">
              <span className="inline-flex items-center rounded-full bg-white px-3 py-1 text-xs font-medium text-slate-600 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700">
                Projects · Tasks · Teams · Analytics
              </span>
              <h1 className="mt-4 text-4xl font-bold tracking-tight sm:text-5xl">
                Plan the work. Then{" "}
                <span className="bg-linear-to-r from-indigo-600 to-sky-500 bg-clip-text text-transparent dark:from-indigo-400 dark:to-sky-400">
                  watch it move.
                </span>
              </h1>
              <p className="mt-4 text-lg text-slate-600 dark:text-slate-300">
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
          </div>
        </section>

        <section className="border-y border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
            <h2 className="text-2xl font-semibold">Everything a small team needs</h2>
            <p className="mt-2 max-w-xl text-sm text-slate-600 dark:text-slate-300">
              No configuration marathon — create a project, invite people, drag the
              first card.
            </p>
            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((feature) => (
                <div key={feature.title} className="card card-hover group p-5">
                  <span className="grid h-9 w-9 place-items-center rounded-lg bg-slate-100 text-slate-600 transition-colors group-hover:bg-indigo-50 group-hover:text-indigo-600 dark:bg-slate-800 dark:text-slate-300 dark:group-hover:bg-indigo-950 dark:group-hover:text-indigo-400">
                    <feature.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-3 text-sm font-semibold">{feature.title}</h3>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                    {feature.body}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <div className="card flex flex-col items-start justify-between gap-6 p-8 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-xl font-semibold">Ready to see your week close out?</h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                Registration takes under a minute. No credit card, no seat minimums.
              </p>
            </div>
            <Link href="/register" className="btn btn-primary">
              Create an account
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 py-6 text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 sm:px-6">
          <span>© {APP_NAME} — built for small teams</span>
          <span className="flex gap-4">
            <Link href="/login" className="hover:text-indigo-600">
              Sign in
            </Link>
            <Link href="/forgot-password" className="hover:text-indigo-600">
              Forgot password
            </Link>
          </span>
        </div>
      </footer>
    </div>
  );
}
