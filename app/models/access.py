"""Personal API keys, their calls, and user groups (logic: app/services/user_api_keys.py, openai_api.py,
user_groups.py).

- A UserApiKey lets its owner call pAIring's OpenAI-compatible /v1 from their own scripts and apps, as themselves:
  their models, their daily limits, their stats. Only a hash is kept; the key is shown once.
- An ApiCall is one such call, counted with the owner's chat replies (usage_limits.py, My stats).
- A Group gathers users; Soul gets each user's groups (who sees which automation).
"""

from sqlalchemy import Boolean, Column, ForeignKey, Index, Integer, String

from app.database import Base
from app.models._base import ID_LEN, Timestamp, new_id, utcnow


class UserApiKey(Base):
    __tablename__ = "user_api_keys"

    id = Column(String(ID_LEN), primary_key=True, default=new_id)
    user_id = Column(String(ID_LEN), ForeignKey("users.id"), nullable=False, index=True)
    name = Column(String(100), nullable=False)
    key_hash = Column(String(64), nullable=False, unique=True)
    prefix = Column(String(16), nullable=False)  # the key's first characters, to tell keys apart in the list
    created_at = Column(Timestamp, default=utcnow)
    last_used_at = Column(Timestamp, nullable=True)


class ApiCall(Base):
    __tablename__ = "api_calls"
    __table_args__ = (Index("ix_api_calls_user_created", "user_id", "created_at"),)

    id = Column(String(ID_LEN), primary_key=True, default=new_id)
    user_id = Column(String(ID_LEN), ForeignKey("users.id"), nullable=False)
    key_id = Column(String(ID_LEN), nullable=True)
    model = Column(String(255), nullable=False)
    prompt_tokens = Column(Integer, nullable=False, default=0)
    output_tokens = Column(Integer, nullable=False, default=0)
    ok = Column(Boolean, nullable=False, default=True)
    created_at = Column(Timestamp, default=utcnow)


class Group(Base):
    __tablename__ = "user_groups"

    id = Column(String(ID_LEN), primary_key=True, default=new_id)
    name = Column(String(100), nullable=False, unique=True)
    description = Column(String(500), nullable=False, default="")
    created_at = Column(Timestamp, default=utcnow)


class GroupMember(Base):
    __tablename__ = "user_group_members"

    group_id = Column(String(ID_LEN), ForeignKey("user_groups.id", ondelete="CASCADE"), primary_key=True)
    user_id = Column(String(ID_LEN), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True)
