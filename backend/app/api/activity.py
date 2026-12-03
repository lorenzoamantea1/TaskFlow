from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models import User
from app.repositories import activity_repo, project_repo
from app.schemas.builders import activity_out

router = APIRouter(tags=["activity"])


@router.get("/activity")
async def get_activity(
    project_id: int | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    accessible = await project_repo.accessible_project_ids(db, user.id)
    if project_id is not None and project_id not in accessible:
        from fastapi import HTTPException

        raise HTTPException(status_code=403, detail="You do not have access to this project")
    logs = await activity_repo.list_activity(db, accessible, project_id, limit)
    actors = await activity_repo.actors_for(db, logs)
    return {"items": [activity_out(a, actors.get(a.user_id)) for a in logs]}
