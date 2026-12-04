"""Async engine / session management with proper transaction handling."""
from collections.abc import AsyncIterator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings

engine = create_async_engine(settings.DATABASE_URL, pool_pre_ping=True)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False)


async def get_db() -> AsyncIterator[AsyncSession]:
    """Canonical FastAPI DB dependency. The post-yield commit is only a
    safety net: FastAPI runs dependency teardown AFTER the response is sent,
    so a fast client firing the next request could otherwise read stale data.
    Mutating route handlers MUST call commit_and_outbox(db) before returning.
    """
    async with SessionLocal() as session:
        session.info.setdefault("outbox", [])
        try:
            yield session
            await commit_and_outbox(session)
        except BaseException:
            await session.rollback()
            raise


async def commit_and_outbox(session: AsyncSession) -> None:
    """Commit the transaction BEFORE the response is produced, then dispatch
    any queued WebSocket events. Idempotent."""
    await session.commit()
    outbox = session.info.get("outbox") or []
    if outbox:
        session.info["outbox"] = []
        import asyncio

        from app.services.ws_manager import manager

        for event in outbox:
            asyncio.ensure_future(manager.dispatch(event))
