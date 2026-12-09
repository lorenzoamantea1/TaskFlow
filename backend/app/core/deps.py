"""Authentication dependencies."""
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import ACCESS, TokenError, decode_token
from app.models import User

bearer_scheme = HTTPBearer(auto_error=False, description="JWT access token")


async def get_current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> User:
    if creds is None or not creds.credentials:
        raise HTTPException(status_code=401, detail="Not authenticated")
    try:
        claims = decode_token(creds.credentials, ACCESS)
    except TokenError as err:
        raise HTTPException(
            status_code=401, detail="Invalid or expired token"
        ) from err
    user = await db.get(User, int(claims["sub"]))
    if user is None:
        raise HTTPException(status_code=401, detail="User no longer exists")
    if int(claims.get("epoch", 0)) < int(user.token_epoch or 0):
        # Logout or password reset bumped the epoch after this token was
        # issued: stateless access tokens are revoked here (IMPROVEMENT_PLAN
        # 2.2). Tokens minted before the epoch claim existed carry 0 and are
        # only rejected once the user's epoch actually advances.
        raise HTTPException(status_code=401, detail="Session revoked — please sign in again")
    return user
