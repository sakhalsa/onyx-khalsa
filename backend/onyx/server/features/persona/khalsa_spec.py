"""Khalsa agent-spec source-of-truth endpoints.

Reads/writes Khalsa source bundles (PERSONA.md, BEHAVIOR.md, agent-card.json)
and compiles them into Onyx persona fields.  Restricted to curator/admin.

Spec directory is set via KHALSA_AGENT_SPECS_DIR env var.
"""

import json
import os
import re
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from onyx.auth.users import current_curator_or_admin_user
from onyx.db.engine.sql_engine import get_session
from onyx.db.models import User
from onyx.db.persona import create_update_persona, get_persona_by_id
from onyx.server.features.persona.models import PersonaUpsertRequest
from onyx.utils.logger import setup_logger

logger = setup_logger()

router = APIRouter(prefix="/persona/khalsa-spec")

SPECS_DIR = os.environ.get("KHALSA_AGENT_SPECS_DIR", "")


def _specs_root() -> Path:
    if not SPECS_DIR:
        raise HTTPException(
            status_code=500,
            detail="KHALSA_AGENT_SPECS_DIR is not configured on this server.",
        )
    p = Path(SPECS_DIR)
    if not p.is_dir():
        raise HTTPException(
            status_code=500,
            detail=f"Specs directory does not exist: {SPECS_DIR}",
        )
    return p


_SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,62}$")


def _validate_slug(slug: str) -> str:
    if not _SLUG_RE.match(slug):
        raise HTTPException(status_code=400, detail=f"Invalid agent slug: {slug}")
    return slug


# ── Models ──────────────────────────────────────────────────────────────

class KhalsaSourceBundle(BaseModel):
    slug: str
    persona_md: str
    behavior_md: str
    agent_card: dict


class KhalsaCompileResult(BaseModel):
    name: str
    description: str
    system_prompt: str
    task_prompt: str
    starter_messages: list[str]


class KhalsaSaveRequest(BaseModel):
    persona_md: str
    behavior_md: str
    agent_card: dict


# ── Helpers ─────────────────────────────────────────────────────────────

def _read_bundle(slug: str) -> KhalsaSourceBundle:
    root = _specs_root() / _validate_slug(slug)
    if not root.is_dir():
        raise HTTPException(status_code=404, detail=f"Agent spec not found: {slug}")

    persona_path = root / "PERSONA.md"
    behavior_path = root / "BEHAVIOR.md"
    card_path = root / "agent-card.json"

    persona_md = persona_path.read_text() if persona_path.exists() else ""
    behavior_md = behavior_path.read_text() if behavior_path.exists() else ""
    agent_card: dict = {}
    if card_path.exists():
        try:
            agent_card = json.loads(card_path.read_text())
        except json.JSONDecodeError:
            logger.warning("Corrupt agent-card.json for %s", slug)

    return KhalsaSourceBundle(
        slug=slug,
        persona_md=persona_md,
        behavior_md=behavior_md,
        agent_card=agent_card,
    )


def _compile_bundle(bundle: KhalsaSourceBundle) -> KhalsaCompileResult:
    """Distill a Khalsa source bundle into Onyx persona fields.

    This is intentionally a heuristic compiler.  It extracts the name and
    description from agent-card.json, builds a system prompt from PERSONA.md
    content, a task prompt from BEHAVIOR.md content, and starter messages
    from the agent card triggers/keywords.
    """
    card = bundle.agent_card
    name = card.get("name", bundle.slug.title())
    layer = card.get("layer", "")
    description = f"{name} - {layer}" if layer else name

    system_parts = [f"You are {name}.", ""]
    if bundle.persona_md:
        system_parts.append(bundle.persona_md)

    task_parts = []
    if bundle.behavior_md:
        task_parts.append(bundle.behavior_md)

    boundaries = card.get("boundaries", [])
    if boundaries:
        task_parts.append("\n## Boundaries\n")
        for b in boundaries:
            task_parts.append(f"- {b}")

    silence_policy = card.get("silencePolicy", "")
    if silence_policy:
        task_parts.append(f"\n## Silence Policy\n{silence_policy}")

    keywords = card.get("triggers", {}).get("keywords", [])
    starters = []
    if keywords:
        sample = keywords[:4]
        starters = [f"Help me with {kw}" for kw in sample]
    if not starters:
        starters = [f"Hello {name}", f"What can you help with?"]

    return KhalsaCompileResult(
        name=name,
        description=description,
        system_prompt="\n".join(system_parts),
        task_prompt="\n".join(task_parts),
        starter_messages=starters,
    )


# ── Routes ──────────────────────────────────────────────────────────────

@router.get("/agents")
def list_khalsa_agents(
    _user: User = Depends(current_curator_or_admin_user),
) -> list[str]:
    """List all available Khalsa agent spec slugs."""
    root = _specs_root()
    return sorted(
        d.name
        for d in root.iterdir()
        if d.is_dir() and not d.name.startswith(".")
    )


@router.get("/{slug}")
def get_khalsa_source(
    slug: str,
    _user: User = Depends(current_curator_or_admin_user),
) -> KhalsaSourceBundle:
    return _read_bundle(slug)


@router.get("/{slug}/compile")
def compile_khalsa_source(
    slug: str,
    _user: User = Depends(current_curator_or_admin_user),
) -> KhalsaCompileResult:
    bundle = _read_bundle(slug)
    return _compile_bundle(bundle)


@router.put("/{slug}")
def save_khalsa_source(
    slug: str,
    req: KhalsaSaveRequest,
    _user: User = Depends(current_curator_or_admin_user),
) -> KhalsaSourceBundle:
    """Save Khalsa source files.  Does NOT auto-publish to Onyx persona."""
    root = _specs_root()
    agent_dir = root / _validate_slug(slug)
    agent_dir.mkdir(parents=True, exist_ok=True)

    (agent_dir / "PERSONA.md").write_text(req.persona_md)
    (agent_dir / "BEHAVIOR.md").write_text(req.behavior_md)
    (agent_dir / "agent-card.json").write_text(
        json.dumps(req.agent_card, indent=2) + "\n"
    )

    return _read_bundle(slug)


@router.post("/{slug}/publish")
def publish_khalsa_to_persona(
    slug: str,
    persona_id: Optional[int] = None,
    user: User = Depends(current_curator_or_admin_user),
    db_session: Session = Depends(get_session),
) -> dict:
    """Compile a Khalsa source bundle and upsert it as an Onyx persona."""
    bundle = _read_bundle(slug)
    compiled = _compile_bundle(bundle)

    upsert = PersonaUpsertRequest(
        name=compiled.name,
        description=compiled.description,
        system_prompt=compiled.system_prompt,
        task_prompt=compiled.task_prompt,
        starter_messages=[[{"message": m} for m in compiled.starter_messages]],
        is_public=True,
        groups=[],
        document_set_ids=[],
        tool_ids=[],
        users=[],
    )

    existing_persona = None
    if persona_id is not None:
        try:
            existing_persona = get_persona_by_id(
                persona_id=persona_id,
                user=user,
                db_session=db_session,
                is_for_edit=True,
            )
        except Exception:
            pass

    persona = create_update_persona(
        persona_id=existing_persona.id if existing_persona else None,
        create_persona_request=upsert,
        user=user,
        db_session=db_session,
    )

    return {
        "persona_id": persona.id,
        "name": compiled.name,
        "slug": slug,
        "published": True,
    }
