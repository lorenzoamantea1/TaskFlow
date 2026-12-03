from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models import User
from app.services import analytics_service

router = APIRouter(prefix="/analytics", tags=["analytics"])


@router.get("/overview")
async def overview(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return await analytics_service.overview(db, user)


@router.get("/tasks")
async def tasks(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return await analytics_service.task_analytics(db, user)


@router.get("/projects")
async def projects(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return await analytics_service.project_analytics(db, user)


@router.get("/team")
async def team(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return await analytics_service.team_analytics(db, user)
