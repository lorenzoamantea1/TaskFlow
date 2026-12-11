"""Write-path guards shared across the task/comment/attachment domains.

Archived projects are read-only (Batch 6, DEVIATIONS.md item 6): history
stays reachable but every write fails with 409. The rule used to live
verbatim in three services; one home keeps the status code and message
consistent (tests assert the exact detail string).
"""
from __future__ import annotations

from fastapi import HTTPException

from app.models.project import Project

ARCHIVED_DETAIL = "This project is archived — unarchive it to make changes."


def require_project_active(project: Project) -> None:
    """409 for every write when the project is archived.

    Call after the RBAC check (a non-member must not learn the project is
    archived) and wherever the project row is already loaded.
    """
    if project.status == "archived":
        raise HTTPException(status_code=409, detail=ARCHIVED_DETAIL)
