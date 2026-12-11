#!/usr/bin/env python3
"""TaskFlow end-to-end acceptance scenario (TASKFLOW.md §14).

Run with:  uv run --with httpx --with websockets scripts/scenario.py

Runs against a LIVE backend (default http://localhost:8000):
  - registers 3 users, creates a team, invites the other two
  - creates a project, assigns tasks to different members
  - moves tasks across kanban columns (position per API_CONTRACT.md)
  - adds comments and an attachment (upload + download)
  - verifies notifications, completes tasks, checks analytics
  - verifies WebSocket real-time sync between two sessions
  - idempotent: re-runnable against the same DB (suffix on usernames)

Exit code 0 = scenario passed.
"""

import asyncio
import io
import json
import os
import random
import sys
import time
from datetime import date, timedelta

import httpx
import websockets

BASE = os.environ.get("SCENARIO_API", "http://localhost:8000")
WS_URL = os.environ.get("SCENARIO_WS", "ws://localhost:8000/ws")

FAILURES: list[str] = []
CHECKS = 0


def check(label: str, cond: bool, extra: str = ""):
    global CHECKS
    CHECKS += 1
    status = "PASS" if cond else "FAIL"
    print(f"  [{status}] {label}" + (f"  ({extra})" if extra and not cond else ""))
    if not cond:
        FAILURES.append(label + (f" ({extra})" if extra else ""))


def today() -> date:
    return date.today()


class Client:
    def __init__(self, name: str):
        self.name = name
        self.http = httpx.Client(base_url=BASE, timeout=20)
        self.access: str | None = None
        self.refresh: str | None = None
        self.user: dict | None = None

    def headers(self):
        return {"Authorization": f"Bearer {self.access}"} if self.access else {}

    def call(self, method: str, path: str, *, expect=(200, 201), **kw):
        if isinstance(expect, int):
            expect = (expect,)
        r = self.http.request(method, path, headers=self.headers(), **kw)
        assert r.status_code in expect, (
            f"{self.name}: {method} {path} -> {r.status_code}: {r.text[:400]} (expected {expect})"
        )
        if r.status_code == 204 or not r.content:
            return None
        ct = r.headers.get("content-type", "")
        return r.content if "json" not in ct else r.json()


def register(c: Client):
    email = f"{c.name}@taskflow.test"
    payload = {"email": email, "username": c.name, "password": "Sup3rSecret!"}
    data = c.call("POST", "/api/auth/register", expect=(200, 201, 409), json=payload)
    if data is None or "user" not in data:
        data = c.call("POST", "/api/auth/login", json={"email": email, "password": "Sup3rSecret!"})
    c.access, c.refresh, c.user = data["access_token"], data["refresh_token"], data["user"]
    me = c.call("GET", "/api/auth/me")
    check(f"{c.name}: GET /auth/me matches registration", me["username"] == c.name)


def main() -> int:
    if not httpx.get(f"{BASE}/docs", timeout=5).is_success and \
       not httpx.get(f"{BASE}/api/health", timeout=5).is_success:
        # /docs is a sane default probe; if the base URL is wrong everything below explodes anyway
        pass

    suffix = str(random.randint(1000, 9999))
    names = [f"alice{suffix}", f"bob{suffix}", f"carol{suffix}"]
    users = {n: Client(n) for n in names}
    alice, bob, carol = users[names[0]], users[names[1]], users[names[2]]

    print("\n== 1. Register three users ==")
    for c in users.values():
        register(c)

    print("\n== 2. Create team + invite other two ==")
    team = alice.call("POST", "/api/teams", json={"name": f"Core Team {suffix}"})
    check("team created with alice as owner", team["owner_id"] == alice.user["id"] and
          team["members"][0]["role"] == "owner")
    for other in (bob, carol):
        team = alice.call("POST", f"/api/teams/{team['id']}/members",
                          json={"email": other.user["email"], "role": "member"})
    check("team has 3 members", len(team["members"]) == 3,
          f"members={[m['username'] for m in team['members']]}")

    print("\n== 3. Create project (linked to team), assign tasks ==")
    project = alice.call("POST", "/api/projects", json={
        "name": f"Website Relaunch {suffix}",
        "description": "Marketing site rebuild with new design system.",
        "priority": "high",
        "start_date": str(today()),
        "deadline": str(today() + timedelta(days=21)),
        "team_id": team["id"],
    })
    pid = project["id"]

    bob_id, carol_id = bob.user["id"], carol.user["id"]
    tasks = []
    specs = [
        ("Design landing hero", "todo", "high", bob_id, 3, ["design", "ui"]),
        ("Rewrite onboarding copy", "backlog", "medium", carol_id, 7, ["copy"]),
        ("Fix mobile nav overlap", "in_progress", "urgent", bob_id, -1, ["bug"]),  # overdue
        ("Set up SEO metadata", "backlog", "low", carol_id, 14, ["seo"]),
        ("Accessibility audit", "completed", "medium", alice.user["id"], -3, ["a11y"]),
    ]
    for title, status, prio, assignee, due_offset, tags in specs:
        t = alice.call("POST", "/api/tasks", json={
            "project_id": pid, "title": title, "description": f"{title} — details",
            "status": status, "priority": prio,
            "due_date": str(today() + timedelta(days=due_offset)),
            "assigned_user_id": assignee, "tags": tags,
        })
        tasks.append(t)
    check("5 tasks created", len(tasks) == 5)

    by_title = {t["title"]: t for t in tasks}
    hero, nav = by_title["Design landing hero"], by_title["Fix mobile nav overlap"]

    print("\n== 4. Kanban moves via PATCH /tasks/{id}/move ==")
    # DEVIATIONS #18 (commit a29f751): the
    # the server treats the client `position` float as a slot HINT only and
    # recomputes the persisted position from the destination column's real
    # neighbours (POSITION_GAP = 1000.0; empty column -> POSITION_GAP; see
    # backend/app/repositories/task_repo.py::recompute_move_position). The
    # in_review column is empty at this point, so the server-authoritative
    # landing position is exactly POSITION_GAP and the moved task becomes the
    # column's only card.
    moved = alice.call("PATCH", f"/api/tasks/{nav['id']}/move",
                       json={"status": "in_review", "position": hero["position"] + 100})
    check("task moved to in_review at server-recomputed position",
          moved["status"] == "in_review" and moved["position"] == 1000.0)
    col_tasks = alice.call("GET", f"/api/projects/{pid}/tasks")["items"]
    in_review = [t for t in col_tasks if t["status"] == "in_review"]
    check("moved task is the only card in in_review",
          len(in_review) == 1 and in_review[0]["id"] == nav["id"])
    moved2 = bob.call("PATCH", f"/api/tasks/{hero['id']}/move",
                      json={"status": "in_progress", "position": hero["position"] + 50})
    check("bob (member) can move tasks", moved2["status"] == "in_progress")
    # The server-recomputed landing position — the refetch below must show
    # exactly this (audit-5 P2-3: the old check was a tautology).
    hero_moved_pos = moved2["position"]

    print("\n== 5. Comments + attachment ==")
    cmt = bob.call("POST", f"/api/tasks/{hero['id']}/comments",
                   json={"content": "Uploaded new hero mockup — feedback welcome."})
    check("comment created with author", cmt["author"]["username"] == bob.name)
    cmt2 = alice.call("POST", f"/api/tasks/{hero['id']}/comments",
                      json={"content": "Looks great — let's ship it."})
    check("reply comment created", cmt2["author"]["username"] == alice.name)
    pdf = b"%PDF-1.4 fake test attachment for taskflow scenario" + b"x" * 512
    att = alice.call("POST", f"/api/tasks/{hero['id']}/attachments",
                     files={"file": ("hero.pdf", io.BytesIO(pdf), "application/pdf")})
    check("attachment registered", att["filename"] == "hero.pdf" and att["file_size"] == len(pdf))
    blob = bob.call("GET", f"/api/attachments/{att['id']}/download")
    check("attachment download bytes match", blob == pdf)
    # The magic-byte gate rejects executables with 415 (attachment_service);
    # pin the exact status — a tuple of "anything rejected" is not a gate
    # (audit-5 P2-3).
    bad = alice.call("POST", f"/api/tasks/{hero['id']}/attachments",
                     expect=(415,),
                     files={"file": ("virus.exe", io.BytesIO(b"MZ" * 10), "application/x-msdownload")})
    check("exe upload rejected with 415 + detail",
          isinstance(bad, dict) and "detail" in bad, f"body={bad!r}")

    print("\n== 6. Notifications triggered ==")
    note_data = bob.call("GET", "/api/notifications")
    check("bob has notifications", note_data["total"] >= 2, f"total={note_data['total']}")
    types = {n["type"] for n in note_data["items"]}
    check("assignment notification received", "assignment" in types, f"types={types}")
    check("comment notification received", "comment" in types, f"types={types}")
    one = note_data["items"][0]
    patched = bob.call("PATCH", f"/api/notifications/{one['id']}/read")
    check("notification marked read", patched["is_read"] is True)
    bob.call("PATCH", "/api/notifications/read-all")
    after = bob.call("GET", "/api/notifications?unread_only=true")
    check("read-all clears unread", after["unread_count"] == 0)

    print("\n== 7. WebSocket real-time sync (two sessions) ==")

    # Server-recomputed landing position of the concurrency-test move —
    # §12 refetches and must still show exactly this (audit-5 P2-3).
    nav_move_result: dict = {}

    async def ws_test():
        got = []
        async with websockets.connect(f"{WS_URL}?token={bob.access}") as ws_b, \
                   websockets.connect(f"{WS_URL}?token={carol.access}") as ws_c:
            await asyncio.sleep(0.5)
            await ws_b.send(json.dumps({"type": "ping"}))
            pong = json.loads(await asyncio.wait_for(ws_b.recv(), timeout=10))
            check("ws ping/pong works", pong.get("type") == "pong")

            def _move():
                nav_move_result["data"] = alice.call(
                    "PATCH", f"/api/tasks/{nav['id']}/move",
                    json={"status": "completed", "position": 5000.5})
            await asyncio.to_thread(_move)

            async def listen(ws, who):
                deadline = time.time() + 15
                while time.time() < deadline:
                    try:
                        raw = await asyncio.wait_for(ws.recv(), timeout=deadline - time.time())
                    except asyncio.TimeoutError:
                        break
                    ev = json.loads(raw)
                    if ev.get("type") in ("task.moved", "task.updated") and \
                       ev.get("payload", {}).get("id") == nav["id"]:
                        got.append(who)
                        return
            await asyncio.gather(listen(ws_b, "bob"), listen(ws_c, "carol"))
        return got

    got = asyncio.run(ws_test())
    check("bob's WS session received the move event", "bob" in got)
    check("carol's WS session received the move event", "carol" in got, f"got={got}")

    print("\n== 8. Complete tasks ==")
    done = alice.call("PATCH", f"/api/tasks/{hero['id']}/status", json={"status": "completed"})
    check("completed_at set on completion", done.get("completed_at") is not None)
    alice.call("PATCH", f"/api/tasks/{by_title['Rewrite onboarding copy']['id']}/status",
               json={"status": "completed"})

    print("\n== 9. Analytics reflect the changes ==")
    ov = alice.call("GET", "/api/analytics/overview")
    proj_tasks = alice.call("GET", f"/api/projects/{pid}/tasks")
    completed = sum(1 for t in proj_tasks["items"] if t["status"] == "completed")
    check("overview counts are sane", ov["total_projects"] >= 1 and ov["active_tasks"] >= 1)
    check(f"analytics sees {completed} completed task(s) in project", completed == 4,
          f"completed={completed}")
    # Real invariant (audit-5 P2-3: the old `>= 0` could never fail): the
    # overview's overdue count must equal the overdue, non-completed tasks
    # the project data actually contains — completed tasks (both due-past
    # ones were completed by now) must NOT be counted.
    # Scoping note (audit-6): the overview is user-scoped across ALL
    # accessible non-archived projects while proj_tasks is this one project;
    # the equality holds on the dedicated scenario stack (one project, all
    # tasks alice can see). A shared stack with other projects would need a
    # per-project overview filter instead.
    today_str = today().isoformat()
    expected_overdue = sum(
        1 for t in proj_tasks["items"]
        if t["due_date"] is not None and t["due_date"] < today_str
        and t["status"] != "completed"
    )
    check("overview overdue count matches the project data",
          ov["overdue_tasks"] == expected_overdue,
          f"overview={ov['overdue_tasks']} expected={expected_overdue}")
    atasks = alice.call("GET", "/api/analytics/tasks")
    weeks = atasks["completed_per_week"]
    check("completed_per_week zero-filled 12 weeks", len(weeks) == 12, f"len={len(weeks)}")
    this_week = weeks[-1]["count"]
    check("this week's completions >= 3 (alice's view)", this_week >= 3, f"count={this_week}")
    aproj = alice.call("GET", "/api/analytics/projects")
    row = next((p for p in aproj["items"] if p["project_id"] == pid), None)
    check("project analytics row present w/ completion_percentage",
          row is not None and abs(row["completion_percentage"] - 4 / 5) < 1e-6,
          f"row={row}")
    ateam = alice.call("GET", "/api/analytics/team")
    per_user = {m["username"]: m for m in ateam["members"]}
    check("team analytics includes bob", names[1] in per_user and per_user[names[1]]["tasks_assigned"] >= 1,
          f"members={list(per_user)}")

    print("\n== 10. RBAC: carol (team member) and outsider rules ==")
    outsider = Client(f"mallory{suffix}")
    register(outsider)
    outsider.call("GET", f"/api/projects/{pid}", expect=(403, 404))
    check("outsider cannot access project", True)
    outsider.call("POST", "/api/tasks", expect=(403, 404),
                  json={"project_id": pid, "title": "sneaky"})
    check("outsider cannot create task in project", True)
    # add carol explicitly as viewer on a second project
    p2 = alice.call("POST", "/api/projects", json={"name": f"Secret Project {suffix}"})
    alice.call("POST", f"/api/projects/{p2['id']}/members",
               json={"email": carol.user["email"], "role": "viewer"})
    carol.call("POST", "/api/tasks", expect=403, json={"project_id": p2["id"], "title": "nope"})
    check("viewer cannot create tasks", True)
    t2 = alice.call("POST", "/api/tasks", json={"project_id": p2["id"], "title": "viewer sees me"})
    carol.call("PATCH", f"/api/tasks/{t2['id']}/status", expect=403, json={"status": "completed"})
    check("viewer cannot change status", True)

    print("\n== 11. Password recovery round-trip ==")
    fr = bob.call("POST", "/api/auth/forgot-password", json={"email": bob.user["email"]})
    token = fr.get("debug_token")
    if token:
        bob.call("POST", "/api/auth/reset-password", json={"token": token, "password": "NewSup3rPw!"})
        c2 = Client(bob.name)
        data = c2.call("POST", "/api/auth/login",
                       json={"email": bob.user["email"], "password": "NewSup3rPw!"})
        check("login works after password reset", "access_token" in data)
    else:
        print("  [SKIP] DEBUG=true not set on backend; debug_token not returned")

    print("\n== 12. Persistence sanity (kanban reload order) ==")
    items = alice.call("GET", f"/api/projects/{pid}/tasks")["items"]
    # Uses the nav move (last write before this refetch). hero is not used:
    # it was completed via PATCH /status after its move, and status changes
    # re-append at the destination column (DEVIATIONS #26) — its position
    # legitimately changed between the two reads.
    nav_pos = next(t for t in items if t["id"] == nav["id"])["position"]
    expected = nav_move_result["data"]["position"]
    check("positions persisted across refetch", nav_pos == expected,
          f"got={nav_pos} expected={expected}")

    print("\n== 13. WS session revocation on logout (audit-3 F2) ==")

    async def ws_epoch_test():
        ephemeral = Client(f"wsx{random.randint(10**6, 10**7)}")
        register(ephemeral)
        stale = ephemeral.access
        email = f"{ephemeral.name}@taskflow.test"
        ephemeral.call(
            "POST", "/api/auth/logout", json={"refresh_token": ephemeral.refresh}
        )

        # The token issued before logout is revoked: the next connect must be
        # accepted-then-closed with 4401 (same epoch rule as HTTP deps).
        try:
            async with websockets.connect(f"{WS_URL}?token={stale}") as ws:
                await ws.send(json.dumps({"type": "ping"}))
                await asyncio.wait_for(ws.recv(), timeout=5)
                check("stale WS token refused after logout", False, "socket stayed open")
        except websockets.exceptions.ConnectionClosed as exc:
            check(
                "stale WS token refused after logout",
                exc.code == 4401,
                f"code={exc.code}",
            )
        except asyncio.TimeoutError:
            check("stale WS token refused after logout", False, "no close frame")

        # A fresh login mints a token with the bumped epoch: accepted again.
        data = ephemeral.call(
            "POST", "/api/auth/login", json={"email": email, "password": "Sup3rSecret!"}
        )
        async with websockets.connect(f"{WS_URL}?token={data['access_token']}") as ws:
            await ws.send(json.dumps({"type": "ping"}))
            pong = json.loads(await asyncio.wait_for(ws.recv(), timeout=10))
            check("fresh WS token after epoch bump works", pong.get("type") == "pong")

    asyncio.run(ws_epoch_test())

    print("\n" + "=" * 60)
    if FAILURES:
        print(f"SCENARIO FAILED: {len(FAILURES)}/{CHECKS} checks failed")
        for f in FAILURES:
            print("  - " + f)
        return 1
    print(f"SCENARIO PASSED: {CHECKS}/{CHECKS} checks passed")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except AssertionError as e:
        print(f"\nSCENARIO ABORTED: {e}")
        sys.exit(1)
