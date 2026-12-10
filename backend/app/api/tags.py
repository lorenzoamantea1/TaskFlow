"""Global tag listing (Batch 6): tags used in tasks of accessible projects."""
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models import User
from app.repositories import project_repo, tag_repo
from app.services.permissions import require_project_role

router = APIRouter(tags=["tags"])


@router.get("/tags")
async def list_tags(
    project_id: int | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """All tags used in tasks of projects the caller can access.

    With ``project_id`` the listing is scoped to that project (which must be
    accessible); without it the caller's whole accessible-project set is
    scanned. Results are deduplicated by name (case-insensitive) and ordered
    by name. Tags with no task usage are not listed.
    """
    if project_id is not None:
        project = await project_repo.get_project(db, project_id)
        if project is None:
            raise HTTPException(status_code=404, detail="Project not found")
        await require_project_role(db, project, user.id, "viewer")
        rows = await tag_repo.tags_for_project(db, project_id)
    else:
        accessible = await project_repo.accessible_project_ids(db, user.id)
        rows = await tag_repo.tags_for_projects(db, accessible)

    seen: set[str] = set()
    items: list[dict[str, object]] = []
    for tid, name in rows:
        key = name.lower()
        if key in seen:
            continue
        seen.add(key)
        items.append({"id": tid, "name": name})
    return {"items": items}