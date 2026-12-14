from __future__ import annotations

from datetime import datetime
from typing import Dict, List, Optional

from pydantic import BaseModel, Field


class CitationItem(BaseModel):
    file_path: str
    start_line: int
    end_line: int
    symbol_name: Optional[str] = None
    symbol_type: Optional[str] = None
    language: Optional[str] = None
    snippet: Optional[str] = None
    verified: bool = True


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=8000)
    conversation_id: Optional[str] = None
    stream: bool = True
    top_k: Optional[int] = Field(default=None, ge=1, le=20)


class MessageResponse(BaseModel):
    id: str
    conversation_id: str
    role: str
    content: str
    citations: List[CitationItem] = Field(default_factory=list)
    model_used: Optional[str] = None
    created_at: datetime

    model_config = {"from_attributes": True}


class ConversationResponse(BaseModel):
    id: str
    repository_id: str
    title: str
    created_at: datetime
    updated_at: datetime
    messages: List[MessageResponse] = Field(default_factory=list)

    model_config = {"from_attributes": True}


class ExplainRequest(BaseModel):
    file_path: str = Field(..., min_length=1, max_length=600)
    symbol_name: Optional[str] = Field(default=None, max_length=250)
    start_line: Optional[int] = Field(default=None, ge=1)
    end_line: Optional[int] = Field(default=None, ge=1)
    question: Optional[str] = Field(default=None, max_length=2000)


class ExplainResponse(BaseModel):
    repository_id: str
    file_path: str
    symbol_name: Optional[str] = None
    explanation: str
    citations: List[CitationItem] = Field(default_factory=list)
    related_symbols: List[dict] = Field(default_factory=list)
    model_used: str
    token_usage: Optional[Dict[str, int]] = None
