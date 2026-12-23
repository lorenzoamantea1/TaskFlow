"""Project CRUD, archiving, membership and listing."""
from __future__ import annotations

from typing import Any

from fastapi import HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Project, ProjectMember, Team, User
from app.repositories import activity_repo, project_repo, user_repo
from app.repositories._search import LIKE_ESCAPE, like_pattern
from app.schemas.builders import project_member_row, project_out
from app.services import attachment_service, notification_service
from app.services.outbox import enqueue
from app.services.permissions import require_project_role
from app.services.team_service import get_team_role


async def build_project_out(db: AsyncSession, project: Project) -> dict[str, Any]:
    counts = await project_repo.task_counts(db, [project.id])
    total, completed = counts.get(project.id, (0, 0))
    member_rows = await project_repo.members_for_projects(db, [project.id])
    members = [project_member_row(*row) for row in member_rows.get(project.id, [])]
    return project_out(project, members, total, completed)


async def emit_project_updated(db: AsyncSession, payload: dict[str, Any]) -> None:
    enqueue(db, {"type": "project.updated", "project_id": payload["id"], "payload": payload})


async def _assert_can_link_team(db: AsyncSession, user: User, team_id: int) -> Team:
    """Linking a project to a team grants every team member access to it, so
    the caller must already belong to that team (otherwise any user could force
    a project onto an arbitrary team and hand its members access)."""
    team = await db.get(Team, team_id)
    if team is None:
        raise HTTPException(status_code=404, detail="Team not found")
    if await get_team_role(db, team, user.id) is None:
        raise HTTPException(
            status_code=403,
            detail="You must be a member of the team to link a project to it",
        )
    return team


async def create_project(db: AsyncSession, user: User, data: dict[str, Any]) -> dict[str, Any]:
    team_id = data.get("team_id")
    if team_id is not None:
        await _assert_can_link_team(db, user, team_id)
    project = Project(
        name=data["name"],
        description=data.get("description"),
        owner_id=user.id,
        team_id=team_id,
        priority=data.get("priority") or "medium",
        start_date=data.get("start_date"),
        deadline=data.get("deadline"),
    )
    db.add(project)
    await db.flush()
    db.add(ProjectMember(project_id=project.id, user_id=user.id, role="owner"))
    await db.flush()
    await activity_repo.log(db, user.id, project.id, None, "project.created", {"name": project.name})
    return await build_project_out(db, project)


async def get_project_or_404(db: AsyncSession, project_id: int) -> Project:
    project = await project_repo.get_project(db, project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return project


async def get_project_detail(db: AsyncSession, project: Project, user: User) -> dict[str, Any]:
    await require_project_role(db, project, user.id, "viewer")
    return await build_project_out(db, project)


async def update_project(
    db: AsyncSession, project: Project, user: User, data: dict[str, Any], changed_fields: set[str]
) -> dict[str, Any]:
    await require_project_role(db, project, user.id, "admin")
    if "status" in changed_fields:
        # Archiving/unarchiving is a bookkeeping action, not a plain field
        # edit (audit-3 F4, audit-4 B-P2-3): the /archive endpoint records
        # previous_status and writes the audit row. PUT must not bypass it —
        # in either direction, and on archived projects too (a PUT there would
        # leave previous_status stale and skip the audit trail).
        if project.status == "archived":
            raise HTTPException(
                status_code=422,
                detail="Use the archive endpoint to change the status of an archived project",
            )
        if data.get("status") == "archived":
            raise HTTPException(
                status_code=422,
                detail="Use the archive endpoint to archive a project",
            )
    for field in ("name", "description", "priority", "start_date", "deadline", "status"):
        if field in changed_fields:
            setattr(project, field, data.get(field))
    if "team_id" in changed_fields:
        team_id = data.get("team_id")
        if team_id is not None:
            await _assert_can_link_team(db, user, team_id)
        project.team_id = team_id
    await db.flush()
    await activity_repo.log(
        db, user.id, project.id, None, "project.updated", {"fields": sorted(changed_fields)}
    )
    payload = await build_project_out(db, project)
    await emit_project_updated(db, payload)
    return payload


async def delete_project(db: AsyncSession, project: Project, user: User) -> None:
    await require_project_role(db, project, user.id, "owner")
    # Logged with project_id=None so the audit trail survives the FK cascade
    # (deviation noted in DEVIATIONS.md).
    await activity_repo.log(
        db, user.id, None, None, "project.deleted", {"project_id": project.id, "name": project.name}
    )
    # Rows cascade; collect the files first so they are unlinked post-commit
    # (audit-4 B-P2-2).
    await attachment_service.collect_cascade_files(db, project_id=project.id)
    await db.delete(project)
    await db.flush()


async def archive_project(
    db: AsyncSession, project: Project, user: User, archived: bool
) -> dict[str, Any]:
    await require_project_role(db, project, user.id, "admin")
    if archived:
        if project.status == "archived":
            # Idempotent no-op (audit-4 B-P2-3): re-archiving must not
            # overwrite previous_status, or unarchive would restore
            # "archived" and the project would be stuck behind 409s.
            return await build_project_out(db, project)
        project.previous_status = project.status
        project.status = "archived"
    else:
        if project.status != "archived":
            # Unarchive of a never-archived project is a no-op (audit-4
            # B-P2-3): it must not silently flip e.g. "completed" to
            # "active", and any previous_status must stay untouched.
            return await build_project_out(db, project)
        # Restore the pre-archive status (audit L5); "active" is the fallback
        # for rows archived before previous_status existed.
        project.status = project.previous_status or "active"
        project.previous_status = None
    await db.flush()
    await activity_repo.log(
        db, user.id, project.id, None, "project.archived" if archived else "project.unarchived", {}
    )
    payload = await build_project_out(db, project)
    await emit_project_updated(db, payload)
    return payload


async def _assert_not_owner(db: AsyncSession, project: Project, user_id: int) -> None:
    if project.owner_id == user_id:
        raise HTTPException(status_code=400, detail="The project owner cannot be changed this way")
    row = (
        await db.execute(
            select(ProjectMember).where(
                ProjectMember.project_id == project.id, ProjectMember.user_id == user_id
            )
        )
    ).scalar_one_or_none()
    if row is not None and row.role == "owner" and project.owner_id != user_id:
        raise HTTPException(status_code=400, detail="Cannot change the role of the project owner row")


async def add_member(
    db: AsyncSession, project: Project, user: User, email: str, role: str
) -> dict[str, Any]:
    await require_project_role(db, project, user.id, "admin")
    target = await user_repo.get_by_email(db, email)
    if target is None:
        raise HTTPException(status_code=404, detail="No user with that email")
    if project.owner_id == target.id:
        raise HTTPException(status_code=409, detail="The project owner is already a member")
    existing = (
        await db.execute(
            select(ProjectMember).where(
                ProjectMember.project_id == project.id, ProjectMember.user_id == target.id
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(status_code=409, detail="Already a member of this project")
    db.add(ProjectMember(project_id=project.id, user_id=target.id, role=role))
    await db.flush()
    await notification_service.create(
        db,
        target.id,
        "invitation",
        "Project invitation",
        f"{user.username} added you to project '{project.name}'",
        link=f"/projects/{project.id}",
    )
    await activity_repo.log(
        db, user.id, project.id, None, "member.invited", {"email": target.email, "role": role}
    )
    payload = await build_project_out(db, project)
    await emit_project_updated(db, payload)
    return payload


async def remove_member(db: AsyncSession, project: Project, user: User, member_id: int) -> None:
    # Row constraints before the requester's role (pentest #377): the same
    # invalid target answers 400 for every role, never 403-vs-400 by rank.
    if project.owner_id == member_id:
        raise HTTPException(status_code=400, detail="The project owner cannot be removed")
    await require_project_role(db, project, user.id, "admin")
    row = (
        await db.execute(
            select(ProjectMember).where(
                ProjectMember.project_id == project.id, ProjectMember.user_id == member_id
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Not a member of this project")
    await db.delete(row)
    await db.flush()
    await activity_repo.log(
        db, user.id, project.id, None, "member.removed", {"user_id": member_id}
    )
    payload = await build_project_out(db, project)
    await emit_project_updated(db, payload)


async def update_member_role(
    db: AsyncSession, project: Project, user: User, member_id: int, role: str
) -> dict[str, Any]:
    # Row constraints before the requester's role (pentest #377).
    await _assert_not_owner(db, project, member_id)
    await require_project_role(db, project, user.id, "admin")
    row = (
        await db.execute(
            select(ProjectMember).where(
                ProjectMember.project_id == project.id, ProjectMember.user_id == member_id
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Not a member of this project")
    row.role = role
    await db.flush()
    await activity_repo.log(
        db, user.id, project.id, None, "member.role_changed", {"user_id": member_id, "role": role}
    )
    payload = await build_project_out(db, project)
    await emit_project_updated(db, payload)
    return payload


async def list_projects(
    db: AsyncSession,
    user: User,
    status: str | None,
    priority: str | None,
    team_id: int | None,
    q: str | None,
    page: int,
    page_size: int,
) -> tuple[list[dict[str, Any]], int]:
    ids = await project_repo.accessible_project_ids(db, user.id)
    if not ids:
        return [], 0
    stmt = select(Project).where(Project.id.in_(ids))
    if status:
        stmt = stmt.where(Project.status == status)
    else:
        # Default listings hide archived projects (opt-in via ?status=archived),
        # so the archive toggle actually removes a project from day-to-day views.
        stmt = stmt.where(Project.status != "archived")
    if priority:
        stmt = stmt.where(Project.priority == priority)
    if team_id is not None:
        stmt = stmt.where(Project.team_id == team_id)
    if q:
        like = like_pattern(q)
        stmt = stmt.where(
            or_(
                func.lower(Project.name).like(like, escape=LIKE_ESCAPE),
                func.lower(func.coalesce(Project.description, "")).like(like, escape=LIKE_ESCAPE),
            )
        )
    total = (
        await db.execute(select(func.count()).select_from(stmt.subquery()))
    ).scalar_one()
    rows = await db.execute(
        stmt.order_by(Project.created_at.desc(), Project.id.desc()).offset((page - 1) * page_size).limit(page_size)
    )
    projects = list(rows.scalars().all())
    page_ids = [p.id for p in projects]
    counts = await project_repo.task_counts(db, page_ids)
    members = await project_repo.members_for_projects(db, page_ids)
    items = [
        project_out(
            p,
            [project_member_row(*m) for m in members.get(p.id, [])],
            *(counts.get(p.id, (0, 0))),
        )
        for p in projects
    ]
    return items, int(total)
