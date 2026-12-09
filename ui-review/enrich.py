#!/usr/bin/env python3
"""Give demoview richer notifications: have alice/bob (via DEBUG password reset)
assign tasks to and comment on demoview's tasks."""
from __future__ import annotations

import httpx

BASE = "http://localhost:8000"
DEMO = {"email": "demo.view@taskflow.test", "password": "Sup3rSecret!"}
MAKERS = ["alice1863@taskflow.test", "bob1863@taskflow.test"]

c = httpx.Client(base_url=BASE, timeout=30)


def call(cli, method, path, *, expect=(200, 201), **kw):
    r = cli.request(method, path, **kw)
    assert r.status_code in expect, f"{method} {path} -> {r.status_code}: {r.text[:300]}"
    return r.json() if r.content and "json" in r.headers.get("content-type", "") else None


demo = call(c, "POST", "/api/auth/login", json=DEMO)
c.headers["Authorization"] = f"Bearer {demo['access_token']}"

# demoview's task ids from the seed run
board = call(c, "GET", "/api/projects/66/tasks")["items"]
by_title = {t["title"]: t for t in board}
mockups = by_title["High-fidelity mockups: dashboard"]      # assignee demoview
tokens = by_title["Define design tokens (color, type, spacing)"]  # assignee demoview, completed
for email in MAKERS:
    # DEBUG mode: forgot-password hands back the reset token
    fp = call(c, "POST", "/api/auth/forgot-password", json={"email": email})
    tok = fp.get("debug_token")
    assert tok, f"no debug_token for {email}"
    call(c, "POST", "/api/auth/reset-password", json={"token": tok, "password": "Sup3rSecret!"})
    cli = httpx.Client(base_url=BASE, timeout=30)
    sess = call(cli, "POST", "/api/auth/login", json={"email": email, "password": "Sup3rSecret!"})
    cli.headers["Authorization"] = f"Bearer {sess['access_token']}"
    uid = sess["user"]["id"]
    print(f"{email} -> id {uid}")

    if email.startswith("alice"):
        # alice (admin on project 66) comments on demoview's in-review task
        call(cli, "POST", f"/api/tasks/{mockups['id']}/comments",
             json={"content": "Reviewed — shipping the compact density variant after all. "
                              "@demoview one question: do we keep the 4px baseline grid?"})
        # alice creates a task assigned to demoview
        call(cli, "POST", "/api/tasks", json={
            "project_id": 66, "title": "Design QA pass before handoff",
            "status": "todo", "priority": "high", "due_date": "2026-12-16",
            "assigned_user_id": 86, "tags": ["design"],
        })
    else:
        # bob (member) comments on demoview's task in project 67 …
        p67 = call(cli, "GET", "/api/projects/67/tasks")["items"]
        kb = next(t for t in p67 if t["title"] == "Kanban board screen")
        call(cli, "POST", f"/api/tasks/{kb['id']}/comments",
             json={"content": "Virtualized list is in — smooth with 500+ cards now. "
                              "Ready for your review whenever."})
        # … and creates a task assigned to demoview (assignment notification)
        call(cli, "POST", "/api/tasks", json={
            "project_id": 67, "title": "App performance profiling",
            "status": "todo", "priority": "medium", "due_date": "2026-12-21",
            "assigned_user_id": 86, "tags": ["frontend", "infra"],
        })

# refresh demoview's notification view (also runs the deadline/overdue scan)
notes = call(c, "GET", "/api/notifications", params={"page_size": 50})
print(f"demoview notifications: {notes['total']} total, {notes['unread_count']} unread")
for n in notes["items"][:10]:
    print(f"  [{n['type']}] {n['title']} — {n['message'][:60]}")