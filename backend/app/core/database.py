"""Async engine / session management with proper transaction handling."""
from collections.abc import AsyncIterator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings

engine = create_async_engine(settings.DATABASE_URL, pool_pre_ping=True)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False)


async def session_gen(session: AsyncSession) -> AsyncIterator[AsyncSession]:
    """Commit on success, rollback on error, then flush the WebSocket outbox."""
    session.info.setdefault("outbox", [])
    try:
        yield session
        await session.commit()
    except BaseException:
        await session.rollback()
        raise
    outbox = session.info.get("outbox") or []
    if outbox:
        import asyncio

        from app.services.ws_manager import manager

        for event in list(outbox):
            asyncio.ensure_future(manager.dispatch(event))


async def get_db() -> AsyncIterator[AsyncSession]:
    async with SessionLocal() as session:
        agen = session_gen(session)
        async for db in agen:
            yield db
