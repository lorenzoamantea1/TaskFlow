"""@mention notifications from comments (IMPROVEMENT_PLAN 2.5).

Rules under test:
- ``@username`` resolves case-insensitively against **project members**
  (the owner counts: project creation adds an owner member row);
- exactly one ``mention`` notification per mentioned member, fanned out
  through the same notification/WS mechanism as comment notifications;
- mentions of non-members notify nobody and never error;
- the author is excluded — mentioning yourself does not notify yourself.
"""
from __future__ import annotations

from conftest import add_member, make_project, make_task, register_user


async def _setup(client):
    owner = await register_user(client, "mn-owner@example.test", username="mnowner")
    alice = await register_user(client, "mn-alice@example.test", username="mnalice")
    bob = await register_user(client, "mn-bob@example.test", username="mnbob")
    project = await make_project(client, owner["headers"])
    await add_member(client, owner["headers"], project["id"], "mn-alice@example.test")
    await add_member(client, owner["headers"], project["id"], "mn-bob@example.test")
    task = await make_task(client, owner["headers"], project["id"], title="Mention target")
    return owner, alice, bob, project, task


async def _mentions(client, user) -> list[dict]:
    resp = await client.get("/api/notifications", headers=user["headers"])
    assert resp.status_code == 200, resp.text
    return [n for n in resp.json()["items"] if n["type"] == "mention"]


async def _comment(client, user, task_id: int, content: str):
    resp = await client.post(
        f"/api/tasks/{task_id}/comments", json={"content": content}, headers=user["headers"]
    )
    assert resp.status_code == 201, resp.text
    return resp


async def test_mention_notifies_exactly_that_member(client):
    owner, alice, bob, project, task = await _setup(client)
    await _comment(client, alice, task["id"], "@mnbob please take a look")

    notes = await _mentions(client, bob)
    assert len(notes) == 1
    assert notes[0]["title"] == "New mention"
    assert notes[0]["message"] == "mnalice mentioned you in a comment on 'Mention target'"
    assert notes[0]["link"] == f"/projects/{project['id']}/tasks/{task['id']}"

    # Author and the unmentioned member get no mention notification.
    assert await _mentions(client, alice) == []
    assert await _mentions(client, owner) == []


async def test_mention_of_non_member_notifies_nobody_and_does_not_error(client):
    owner, alice, bob, _project, task = await _setup(client)
    resp = await _comment(client, alice, task["id"], "@mnghost and @nobody123 are out")

    # The comment itself succeeds; nobody is notified about the mentions.
    assert resp.status_code == 201
    for user in (owner, alice, bob):
        assert await _mentions(client, user) == []


async def test_author_mentioning_self_is_not_notified(client):
    """Decision: the author is excluded from mention fan-out (same rule as
    the comment-notification fan-out), so self-mentions are silent."""
    owner, _alice, _bob, _project, task = await _setup(client)
    await _comment(client, owner, task["id"], "@mnowner noted for my future self")
    assert await _mentions(client, owner) == []


async def test_mention_resolution_is_case_insensitive(client):
    _owner, alice, bob, _project, task = await _setup(client)
    await _comment(client, alice, task["id"], "@MNBOB heads up")
    notes = await _mentions(client, bob)
    assert len(notes) == 1


async def test_same_member_mentioned_twice_notifies_once(client):
    _owner, alice, bob, _project, task = await _setup(client)
    await _comment(client, alice, task["id"], "@mnbob @mnbob really")
    assert len(await _mentions(client, bob)) == 1


async def test_mention_of_owner_member_notifies_owner(client):
    """The project owner is a member (member row created at project
    creation), so mentions of the owner resolve and notify."""
    owner, _alice, bob, _project, task = await _setup(client)
    await _comment(client, bob, task["id"], "@mnowner FYI")
    notes = await _mentions(client, owner)
    assert len(notes) == 1
    assert notes[0]["message"] == "mnbob mentioned you in a comment on 'Mention target'"