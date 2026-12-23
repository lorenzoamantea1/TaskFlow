"""Platform-administration schemas (request bodies).

Responses are builder dicts like every other surface (schemas/builders.py);
only the write side gets a typed body here.
"""
from __future__ import annotations

from pydantic import BaseModel


class AdminUserUpdate(BaseModel):
    """Row control for one user: the platform-admin flag.

    Deliberately the only field — verification and the login lock are
    facts of the account's own history, not admin-settable state (unlock is
    its own action endpoint).
    """

    is_admin: bool