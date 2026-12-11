"""Team CRUD and membership (invitations, roles, removal)."""
from __future__ import annotations

from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Team, TeamMember, User
from app.repositories import activity_repo, project_repo, user_repo
from app.schemas.builders import team_member_row, team_out
from app.services import notification_service
from app.services.permissions import ROLE_ORDER


async def get_team_or_404(db: AsyncSession, team_id: int) -> Team:
    team = await db.get(Team, team_id)
    if team is None:
        raise HTTPException(status_code=404, detail="Team not found")
    return team


async def get_team_role(db: AsyncSession, team: Team, user_id: int) -> str | None:
    if team.owner_id == user_id:
        return "owner"
    row = (
        await db.execute(
            select(TeamMember).where(TeamMember.team_id == team.id, TeamMember.user_id == user_id)
        )
    ).scalar_one_or_none()
    return row.role if row else None


async def require_team_role(db: AsyncSession, team: Team, user_id: int, minimum: str) -> str:
    role = await get_team_role(db, team, user_id)
    if role is None:
        raise HTTPException(status_code=403, detail="You do not have access to this team")
    if ROLE_ORDER.get(role, -1) < ROLE_ORDER[minimum]:
        raise HTTPException(status_code=403, detail=f"Requires '{minimum}' role or higher")
    return role


async def _members_by_team(
    db: AsyncSession, team_ids: list[int]
) -> dict[int, list[tuple[int, str, str, str | None, str, object]]]:
    """team_id -> member rows in one grouped query (mirrors project_repo.members_for_projects).

    Tuple layout matches project_repo.team_members: (user_id, username, email,
    avatar_url, role, joined_at), ordered by team_members.id.
    """
    if not team_ids:
        return {}
    rows = await db.execute(
        select(
            TeamMember.team_id,
            TeamMember.user_id,
            TeamMember.role,
            TeamMember.joined_at,
            User.username,
            User.email,
            User.avatar_url,
        )
        .join(User, User.id == TeamMember.user_id)
        .where(TeamMember.team_id.in_(team_ids))
        .order_by(TeamMember.id)
    )
    out: dict[int, list[tuple[int, str, str, str | None, str, object]]] = {tid: [] for tid in team_ids}
    for tid, uid, role, ja, un, em, av in rows.all():
        out[int(tid)].append((int(uid), str(un), str(em), av, str(role), ja))
    return out


async def build_team_out(db: AsyncSession, team: Team) -> dict[str, Any]:
    return (await build_team_outs(db, [team]))[0]


async def build_team_outs(db: AsyncSession, teams: list[Team]) -> list[dict[str, Any]]:
    """Build team_out payloads for a whole page with a single member query.

    Fixes the N+1 in GET /api/teams (IMPROVEMENT_PLAN 4.3): the old path ran
    project_repo.team_members once per team. Response shape is unchanged.
    """
    members_by_team = await _members_by_team(db, [t.id for t in teams])
    return [
        team_out(team, [team_member_row(*row) for row in members_by_team.get(team.id, [])])
        for team in teams
    ]


async def create_team(db: AsyncSession, user: User, name: str, invites: list[dict[str, Any]] | None, description: str | None = None) -> dict[str, Any]:
    # Validate every invitee BEFORE creating the team: a bad email must not
    # roll back the request after the row exists, and the 422 lists all unknown
    # addresses at once instead of failing one invite at a time.
    targets: list[tuple[User, str]] = []
    unknown: list[str] = []
    for invite in invites or []:
        target = await user_repo.get_by_email(db, invite["email"])
        if target is None:
            unknown.append(invite["email"])
        else:
            targets.append((target, invite.get("role", "member")))
    if unknown:
        raise HTTPException(
            status_code=422,
            detail=f"No account for: {', '.join(sorted(set(unknown)))}",
        )

    team = Team(name=name, description=description, owner_id=user.id)
    db.add(team)
    await db.flush()
    db.add(TeamMember(team_id=team.id, user_id=user.id, role="owner"))

    seen_emails = {user.email}
    for target, role in targets:
        if target.email in seen_emails:
            continue
        seen_emails.add(target.email)
        db.add(TeamMember(team_id=team.id, user_id=target.id, role=role))
        await notification_service.create(
            db,
            target.id,
            "invitation",
            "Team invitation",
            f"{user.username} added you to team '{team.name}'",
            link=f"/teams/{team.id}",
        )
    await db.flush()
    await activity_repo.log(db, user.id, None, None, "team.created", {"team_id": team.id, "name": team.name}, team_id=team.id)
    return await build_team_out(db, team)


async def list_teams(
    db: AsyncSession, user: User, page: int, page_size: int
) -> tuple[list[Team], int]:
    """One page of the user's teams with the total (SQL-side pagination)."""
    return await project_repo.teams_page(db, user.id, page, page_size)


async def get_team(db: AsyncSession, team: Team, user: User) -> dict[str, Any]:
    await require_team_role(db, team, user.id, "viewer")
    return await build_team_out(db, team)


async def update_team(db: AsyncSession, team: Team, user: User, data: dict[str, Any]) -> dict[str, Any]:
    await require_team_role(db, team, user.id, "admin")
    # Partial update (the PUT body carries at least one field — schema
    # validated): only the provided fields are applied; description=null
    # clears the stored value.
    changes: dict[str, Any] = {"team_id": team.id}
    if "name" in data:
        # Strip before storing: "   " passes the schema's min_length=1 but
        # would persist as whitespace (audit-4 B-P3-2).
        name = data["name"].strip()
        if not name:
            raise HTTPException(status_code=422, detail="Team name must not be blank")
        team.name = name
        changes["name"] = name
    if "description" in data:
        team.description = data["description"]
        changes["description"] = data["description"]
    await db.flush()
    await activity_repo.log(db, user.id, None, None, "team.updated", changes, team_id=team.id)
    return await build_team_out(db, team)


async def delete_team(db: AsyncSession, team: Team, user: User) -> None:
    await require_team_role(db, team, user.id, "owner")
    await activity_repo.log(db, user.id, None, None, "team.deleted", {"team_id": team.id, "name": team.name}, team_id=team.id)
    await db.delete(team)
    await db.flush()


async def add_member(db: AsyncSession, team: Team, user: User, email: str, role: str) -> dict[str, Any]:
    await require_team_role(db, team, user.id, "admin")
    target = await user_repo.get_by_email(db, email)
    if target is None:
        raise HTTPException(status_code=404, detail="No user with that email")
    existing = (
        await db.execute(
            select(TeamMember).where(TeamMember.team_id == team.id, TeamMember.user_id == target.id)
        )
    ).scalar_one_or_none()
    if existing is not None or team.owner_id == target.id:
        raise HTTPException(status_code=409, detail="Already a member of this team")
    db.add(TeamMember(team_id=team.id, user_id=target.id, role=role))
    await db.flush()
    await notification_service.create(
        db,
        target.id,
        "invitation",
        "Team invitation",
        f"{user.username} added you to team '{team.name}'",
        link=f"/teams/{team.id}",
    )
    await activity_repo.log(
        db, user.id, None, None, "member.invited", {"team_id": team.id, "email": target.email, "role": role},
        team_id=team.id,
    )
    return await build_team_out(db, team)


async def update_member_role(db: AsyncSession, team: Team, user: User, member_id: int, role: str) -> dict[str, Any]:
    await require_team_role(db, team, user.id, "admin")
    if team.owner_id == member_id:
        raise HTTPException(status_code=400, detail="Cannot change the owner's role")
    row = (
        await db.execute(
            select(TeamMember).where(TeamMember.team_id == team.id, TeamMember.user_id == member_id)
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Not a member of this team")
    row.role = role
    await db.flush()
    await activity_repo.log(
        db, user.id, None, None, "member.role_changed", {"team_id": team.id, "user_id": member_id, "role": role},
        team_id=team.id,
    )
    return await build_team_out(db, team)


async def remove_member(db: AsyncSession, team: Team, user: User, member_id: int) -> None:
    if team.owner_id == member_id:
        raise HTTPException(status_code=400, detail="The team owner cannot be removed")
    role = await get_team_role(db, team, user.id)
    is_self = user.id == member_id
    if role is None or (ROLE_ORDER.get(role, -1) < ROLE_ORDER["admin"] and not is_self):
        raise HTTPException(status_code=403, detail="Only admins (or the member themselves) can remove members")
    row = (
        await db.execute(
            select(TeamMember).where(TeamMember.team_id == team.id, TeamMember.user_id == member_id)
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Not a member of this team")
    await db.delete(row)
    await db.flush()
    await activity_repo.log(
        db, user.id, None, None, "member.removed", {"team_id": team.id, "user_id": member_id},
        team_id=team.id,
    )
