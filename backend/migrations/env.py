import asyncio
import os
from logging.config import fileConfig

from alembic import context
from sqlalchemy import pool
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import async_engine_from_config

from app.core.config import settings
from app.models import Base  # noqa: F401  (imports all models, registers metadata)

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

database_url = os.environ.get("DATABASE_URL") or settings.DATABASE_URL
config.set_main_option("sqlalchemy.url", database_url)

target_metadata = Base.metadata


def _include_object(obj, name, type_, reflected, compare_to):
    """Skip the PostgreSQL-FTS artifacts that are deliberately unmapped.

    ``tasks.search_vector`` (generated tsvector) + ``ix_tasks_search_vector``
    (GIN) are created by migration a7c2e9f41b83 and queried only through raw
    SQL fragments (repositories/_search.py). They are NOT on the Task model
    because a ``Computed(tsvector)`` column breaks SQLite's ``create_all``
    (the test dialect), and SQLAlchemy's ``Computed`` has no per-dialect
    variant. Without this filter ``alembic check`` reports phantom drift
    (proposing to drop the column/index). See IMPROVEMENT_PLAN 4.5.
    """
    if name in {"search_vector", "ix_tasks_search_vector"}:
        return False
    return True


def run_migrations_offline() -> None:
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
        include_object=_include_object,
    )
    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection: Connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        compare_type=True,
        include_object=_include_object,
    )
    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    connectable = async_engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)
    await connectable.dispose()


def run_migrations_online() -> None:
    asyncio.run(run_async_migrations())


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
