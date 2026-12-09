#!/usr/bin/env python3
"""Seed rich demo content for the `demoview` user so the UI can be screenshotted.

Run:  backend/.venv/bin/python ui-review/seed.py
Idempotent-ish: creates a fresh team/projects/tasks each run (dev database).
"""
from __future__ import annotations

import sys
import time

import httpx

BASE = "http://localhost:8000"
EMAIL = "demo.view@taskflow.test"
PASSWORD = "Sup3rSecret!"

# existing dev users (ids verified via psql): alice=82 bob=83 carol=84
TEAM_MATES = [
    {"email": "alice1863@taskflow.test", "user_id": 82, "role": "admin"},
    {"email": "bob1863@taskflow.test", "user_id": 83, "role": "member"},
    {"email": "carol1863@taskflow.test", "user_id": 84, "role": "viewer"},
]
ASSIGNEES = [86, 82, 83, 84]  # demoview, alice, bob, carol

c = httpx.Client(base_url=BASE, timeout=30)


def call(method: str, path: str, *, expect=(200, 201), **kw):
    for attempt in range(4):  # tolerate 429 (120 writes/min/user)
        r = c.request(method, path, **kw)
        if r.status_code == 429 and attempt < 3:
            time.sleep(15)
            continue
        assert r.status_code in expect, f"{method} {path} -> {r.status_code}: {r.text[:300]}"
        return r.json() if r.content and "json" in r.headers.get("content-type", "") else None
    raise RuntimeError(f"rate-limited on {method} {path}")


# --- auth -------------------------------------------------------------------
try:
    session = call("POST", "/api/auth/login", json={"email": EMAIL, "password": PASSWORD})
except AssertionError:
    session = call("POST", "/api/auth/register",
                   json={"email": EMAIL, "username": "demoview", "password": PASSWORD})
c.headers["Authorization"] = f"Bearer {session['access_token']}"
me = call("GET", "/api/auth/me")
print(f"logged in as {me['username']} (id {me['id']})")

# --- team -------------------------------------------------------------------
team = call("POST", "/api/teams", json={
    "name": "Product Design Guild",
    "members": [{"email": m["email"], "role": m["role"]} for m in TEAM_MATES],
})
team_id = team["id"]
print(f"team #{team_id} '{team['name']}' with {len(team['members'])} members")

# --- projects ---------------------------------------------------------------
projects = []
specs = [
    ("Website Redesign 2027", "Complete overhaul of the marketing site: new design system, "
     "CMS migration, and performance budget of <1.5s LCP.", "high", "2026-11-03", "2027-02-15", True),
    ("Mobile App MVP", "iOS/Android companion app with offline sync, push notifications "
     "and the kanban board in your pocket.", "urgent", "2026-11-20", "2027-01-10", False),
    ("Q1 Marketing Campaign", "Launch campaign for the Q1 release: content calendar, "
     "email sequences, and launch-week coordination.", "medium", "2026-11-15", "2026-12-20", False),
    ("Internal Tooling", "Scripts, dashboards and CI improvements for the platform team.",
     "low", "2026-10-01", "2027-03-31", False),
]
for name, desc, prio, start, deadline, link_team in specs:
    p = call("POST", "/api/projects", json={
        "name": name, "description": desc, "priority": prio,
        "start_date": start, "deadline": deadline,
        **({"team_id": team_id} if link_team else {}),
    })
    projects.append(p)
    print(f"project #{p['id']} '{name}'")

archived = call("POST", "/api/projects", json={
    "name": "2025 Pilot Program", "description": "Internal pilot — completed and archived.",
    "priority": "medium", "start_date": "2025-01-06", "deadline": "2025-06-30",
})
call("POST", f"/api/projects/{archived['id']}/archive", json={"archived": True})
print(f"project #{archived['id']} '{archived['name']}' (archived)")

# --- project members (all active projects get the full crew) ----------------
for p in projects:
    for m in TEAM_MATES:
        call("POST", f"/api/projects/{p['id']}/members",
             json={"email": m["email"], "role": m["role"]})
print("members added to all active projects")

# --- tasks ------------------------------------------------------------------
# (title, project_idx, status, priority, due_date or None, assignee or None, tags)
T = [
    # Website Redesign 2027
    ("Audit current information architecture", 0, "completed", "medium", "2026-11-14", 82, ["research"]),
    ("Define design tokens (color, type, spacing)", 0, "completed", "high", "2026-11-28", 86, ["design"]),
    ("Wireframes: landing + pricing", 0, "completed", "high", "2026-12-05", 82, ["design"]),
    ("High-fidelity mockups: dashboard", 0, "in_review", "high", "2026-12-12", 86, ["design"]),
    ("Component library in Figma", 0, "in_progress", "urgent", "2026-12-18", 82, ["design", "frontend"]),
    ("Migrate blog to new CMS", 0, "in_progress", "medium", "2027-01-15", 83, ["backend"]),
    ("Accessibility audit (WCAG 2.2 AA)", 0, "todo", "high", "2027-01-22", 84, ["research", "frontend"]),
    ("Performance budget & LCP optimization", 0, "todo", "medium", "2027-02-01", 83, ["frontend", "infra"]),
    ("SEO migration plan", 0, "todo", "low", None, None, ["marketing"]),
    ("Dark mode implementation", 0, "backlog", "low", None, 86, ["frontend", "design"]),
    ("CMS content import script", 0, "backlog", "medium", None, 83, ["backend"]),
    ("Stakeholder review session", 0, "backlog", "medium", "2026-12-15", 82, []),
    # Mobile App MVP
    ("Offline sync conflict resolution", 1, "in_progress", "urgent", "2026-12-11", 83, ["backend"]),
    ("Push notification service", 1, "in_progress", "high", "2026-12-16", 83, ["backend", "infra"]),
    ("Kanban board screen", 1, "in_progress", "high", "2026-12-23", 86, ["frontend"]),
    ("Auth flow (biometric + SSO)", 1, "in_review", "urgent", "2026-12-10", 82, ["frontend"]),
    ("Crash reporting integration", 1, "todo", "medium", "2026-12-19", 83, ["infra"]),
    ("App icon & splash screens", 1, "todo", "low", "2027-01-05", 82, ["design"]),
    ("Onboarding carousel", 1, "backlog", "medium", None, 86, ["design", "frontend"]),
    ("App Store submission checklist", 1, "backlog", "high", "2027-01-08", 84, []),
    # Q1 Marketing Campaign
    ("Launch announcement blog post", 2, "todo", "high", "2026-12-04", 82, ["marketing"]),  # overdue
    ("Email drip sequence (5 emails)", 2, "in_progress", "medium", "2026-12-07", 84, ["marketing"]),  # overdue
    ("Social media teaser assets", 2, "in_progress", "high", "2026-12-13", 82, ["design", "marketing"]),
    ("Pricing page A/B test setup", 2, "in_review", "medium", "2026-12-14", 86, ["marketing"]),
    ("Launch-week runbook", 2, "todo", "urgent", "2026-12-17", 86, []),
    ("Webinar: 'Planning sprints that stick'", 2, "todo", "low", "2026-12-18", 84, ["marketing"]),
    # Internal Tooling
    ("CI: add migration drift check", 3, "completed", "medium", "2026-11-30", 83, ["infra"]),
    ("Dependency update bot", 3, "completed", "low", "2026-12-03", 83, ["infra"]),
    ("Log aggregation dashboard", 3, "todo", "medium", "2027-02-10", 83, ["infra"]),
    ("Runbook: incident response", 3, "backlog", "low", None, 86, ["docs"]),
]

tasks = []
for title, pidx, status, prio, due, assignee, tags in T:
    body = {"project_id": projects[pidx]["id"], "title": title, "status": status,
            "priority": prio, "tags": tags}
    if due:
        body["due_date"] = due
    if assignee:
        body["assigned_user_id"] = assignee
    t = call("POST", "/api/tasks", json=body)
    tasks.append(t)

print(f"created {len(tasks)} tasks")

# complete a few in-flight tasks via PUT so analytics has completed_at data
complete_ids = [tasks[12]["id"], tasks[13]["id"], tasks[16]["id"], tasks[22]["id"]]
for tid in complete_ids:
    call("PUT", f"/api/tasks/{tid}", json={"status": "completed"})
print(f"completed {len(complete_ids)} more tasks (analytics data)")

# --- comments ----------------------------------------------------------------
comments_on = [
    (tasks[3]["id"], [
        (82, "Mockups look great — can we add a compact density option for power users?"),
        (86, "@alice1863 good call, adding a comfortable/compact toggle to the spec."),
        (82, "Perfect. I'll update the handoff notes tonight."),
    ]),
    (tasks[15]["id"], [
        (86, "Biometric flow is blocked on the iOS keychain entitlement — anyone with a spare device?"),
        (83, "I have an old iPhone 13 lying around, I'll ship it tomorrow."),
    ]),
    (tasks[21]["id"], [
        (84, "Draft is in the shared drive — feedback welcome before Friday!"),
    ]),
]
n_comments = 0
for task_id, comments in comments_on:
    for user_id, content in comments:
        # comments are posted as demoview (only identity we hold); text mentions others
        call("POST", f"/api/tasks/{task_id}/comments", json={"content": content})
        n_comments += 1
print(f"added {n_comments} comments")

# --- attachment ---------------------------------------------------------------
attach_task = tasks[5]["id"]
files = {"file": ("cms-migration-notes.md", b"# CMS Migration Notes\n\n- 412 posts to migrate\n"
         b"- Redirect map drafted\n- Target: 2027-01-15\n", "text/markdown")}
att = call("POST", f"/api/tasks/{attach_task}/attachments", files=files)
print(f"uploaded attachment #{att['id']} '{att['filename']}'")

# --- notifications (trigger the lazy deadline/overdue scan) -------------------
notes = call("GET", "/api/notifications", params={"page_size": 50})
print(f"notifications: {notes['total']} total, {notes['unread_count']} unread")
unread = [n for n in notes["items"] if not n["is_read"]]
if unread:
    call("PATCH", f"/api/notifications/{unread[0]['id']}/read")
    print("marked one notification read")

# --- summary ------------------------------------------------------------------
board_project = projects[0]["id"]
board_tasks = call("GET", f"/api/projects/{board_project}/tasks")["items"]
task_detail_id = next(t["id"] for t in board_tasks if t["comment_count"] > 0)
print("\n=== SCREENSHOT TARGETS ===")
print(f"project_id={board_project}")
print(f"team_id={team_id}")
print(f"task_detail_id={task_detail_id}")
print(f"counts: projects={len(projects)+1} tasks={len(tasks)} team={team_id}")