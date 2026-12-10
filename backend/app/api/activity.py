from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models import TeamMember, User
from app.repositories import activity_repo, project_repo, task_repo
from app.schemas.builders import activity_out

router = APIRouter(tags=["activity"])


@router.get("/activity")
async def get_activity(
    project_id: int | None = Query(default=None),
    task_id: int | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    accessible = await project_repo.accessible_project_ids(db, user.id)
    if project_id is not None and project_id not in accessible:
        raise HTTPException(status_code=403, detail="You do not have access to this project")
    if task_id is not None:
        task = await task_repo.get_task(db, task_id)
        if task is None or task.project_id not in accessible:
            # 404 (not 403) for BOTH cases: the task filter must not reveal
            # whether an inaccessible task exists.
            raise HTTPException(status_code=404, detail="Task not found")
    team_ids = set(
        (
            await db.execute(
                select(TeamMember.team_id).where(TeamMember.user_id == user.id)
            )
        ).scalars().all()
    )
    logs = await activity_repo.list_activity(
        db, accessible, project_id, limit, team_ids=team_ids, viewer_id=user.id, task_id=task_id
    )
    actors = await activity_repo.actors_for(db, logs)
    return {
        "items": [
            activity_out(a, actors.get(a.user_id) if a.user_id is not None else None)
            for a in logs
        ]
    }