from typing import Annotated

from pydantic import BaseModel, Field

# Shared content constraints: create and edit validate identically (the
# contract's comment body is `{content}` with the same min/max length).
CommentContent = Annotated[str, Field(min_length=1, max_length=10000)]


class CommentCreate(BaseModel):
    content: CommentContent


class CommentUpdate(BaseModel):
    content: CommentContent
