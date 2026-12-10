from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import commit_and_outbox, get_db
from app.core.deps import get_current_user
from app.models import User
from app.schemas.common import envelope, paginate_params
from app.schemas.team import (
    TeamCreate,
    TeamMemberAddRequest,
    TeamMemberRoleRequest,
    TeamUpdate,
)
from app.services import team_service

router = APIRouter(prefix="/teams", tags=["teams"])


@router.get("")
async def list_teams(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    page, page_size = paginate_params(page, page_size)
    teams = await team_service.list_teams(db, user)
    total = len(teams)
    chunk = teams[(page - 1) * page_size : page * page_size]
    # One grouped member query for the whole page (no per-team N+1).
    items = await team_service.build_team_outs(db, chunk)
    return envelope(items, total, page, page_size)


@router.post("", status_code=201)
async def create_team(
    body: TeamCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    invites = [m.model_dump() for m in (body.members or [])]
    out = await team_service.create_team(db, user, body.name, invites, body.description)
    await commit_and_outbox(db)
    return out


@router.get("/{team_id}")
async def get_team(
    team_id: int,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    team = await team_service.get_team_or_404(db, team_id)
    return await team_service.get_team(db, team, user)


@router.put("/{team_id}")
async def update_team(
    team_id: int,
    body: TeamUpdate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    team = await team_service.get_team_or_404(db, team_id)
    out = await team_service.update_team(db, team, user, body.model_dump(exclude_unset=True))
    await commit_and_outbox(db)
    return out


@router.delete("/{team_id}")
async def delete_team(
    team_id: int,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    team = await team_service.get_team_or_404(db, team_id)
    await team_service.delete_team(db, team, user)
    await commit_and_outbox(db)
    return {"ok": True}


@router.post("/{team_id}/members", status_code=201)
async def add_member(
    team_id: int,
    body: TeamMemberAddRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    team = await team_service.get_team_or_404(db, team_id)
    out = await team_service.add_member(db, team, user, body.email, body.role)
    await commit_and_outbox(db)
    return out


@router.patch("/{team_id}/members/{user_id}")
async def update_member_role(
    team_id: int,
    user_id: int,
    body: TeamMemberRoleRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    team = await team_service.get_team_or_404(db, team_id)
    out = await team_service.update_member_role(db, team, user, user_id, body.role)
    await commit_and_outbox(db)
    return out


@router.delete("/{team_id}/members/{user_id}")
async def remove_member(
    team_id: int,
    user_id: int,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    team = await team_service.get_team_or_404(db, team_id)
    await team_service.remove_member(db, team, user, user_id)
    await commit_and_outbox(db)
    return {"ok": True}
