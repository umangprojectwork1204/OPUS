"""Phases 8–9 — agent and knowledge-base endpoints."""

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit, services
from ..agents import exception_analyst
from ..deps import Ctx, get_db, require
from ..knowledge import rag
from ..models import AgentRun, KnowledgeDocument
from ..permissions import Perm, Role

router = APIRouter(tags=["ai"])


@router.post("/agents/exception-analyst/{ref}")
def analyse(ref: str, ctx: Ctx = Depends(require(Perm.AGENT_RUN)), s: Session = Depends(get_db)):
    return exception_analyst.run(s, ctx, services.get_invoice(s, ctx.tenant_id, ref))


@router.get("/agents/runs")
def runs(ctx: Ctx = Depends(require(Perm.AUDIT_READ)), s: Session = Depends(get_db)):
    rows = s.execute(select(AgentRun).where(AgentRun.tenant_id == ctx.tenant_id).order_by(AgentRun.created_at.desc()).limit(100)).scalars()
    return [{"agent": r.agent, "version": r.agent_version, "provider": r.provider, "status": r.status, "latency_ms": r.latency_ms,
             "tools_called": r.tools_called, "action": r.output.get("recommended_action"), "at": r.created_at.isoformat()} for r in rows]


@router.get("/knowledge")
def list_docs(ctx: Ctx = Depends(require(Perm.KNOWLEDGE_READ)), s: Session = Depends(get_db)):
    rows = s.execute(select(KnowledgeDocument).where(KnowledgeDocument.tenant_id == ctx.tenant_id).order_by(KnowledgeDocument.title)).scalars()
    return [{"id": str(d.id), "title": d.title, "source": d.source, "owner": d.owner, "version": d.version,
             "allowed_roles": d.allowed_roles, "chunks": len(d.chunks), "content": d.content}
            for d in rows if ctx.role in d.allowed_roles]


class DocIn(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    content: str = Field(min_length=20, max_length=200_000)
    source: str = Field(default="", max_length=200)
    owner: str = Field(default="", max_length=200)
    version: str = Field(default="1.0", max_length=20)
    allowed_roles: list[Role] = Field(min_length=1)


@router.post("/knowledge", status_code=201)
def add_doc(body: DocIn, ctx: Ctx = Depends(require(Perm.KNOWLEDGE_WRITE)), s: Session = Depends(get_db)):
    doc = KnowledgeDocument(tenant_id=ctx.tenant_id, title=body.title, content=body.content, source=body.source, owner=body.owner,
                            version=body.version, allowed_roles=[r.value for r in body.allowed_roles], created_by=ctx.user_id)
    rag.index_document(s, doc)
    s.add(doc)
    s.flush()
    audit.record(s, ctx.tenant_id, "knowledge.added", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role,
                 entity_type="knowledge", entity_id=str(doc.id), detail=f"{doc.title} v{doc.version} ({len(doc.chunks)} chunks)")
    return {"id": str(doc.id), "chunks": len(doc.chunks)}


class AskIn(BaseModel):
    question: str = Field(min_length=3, max_length=500)


@router.post("/knowledge/ask")
def ask(body: AskIn, ctx: Ctx = Depends(require(Perm.KNOWLEDGE_READ)), s: Session = Depends(get_db)):
    result = rag.answer(s, ctx.tenant_id, ctx.role, body.question)
    audit.record(s, ctx.tenant_id, "knowledge.asked", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role,
                 entity_type="knowledge", detail=f"{body.question[:150]} → {result['method']}, {len(result['citations'])} citation(s)")
    return result
