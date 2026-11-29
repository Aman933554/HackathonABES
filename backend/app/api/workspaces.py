import secrets
import uuid
from datetime import datetime, timezone
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.security import get_current_user, require_workspace_role
from app.db.database import get_db
from app.db.models import (
    Commitment,
    Decision,
    Meeting,
    Notification,
    Profile,
    Project,
    Task,
    Workspace,
    WorkspaceMember,
)
from app.schemas.schemas import (
    WorkspaceCreate,
    WorkspaceInviteRequest,
    WorkspaceRoleUpdate,
)

router = APIRouter(prefix="/api", tags=["Multi-Project Workspaces & RBAC"])


@router.get("/workspaces")
def list_workspaces(
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    memberships = db.query(WorkspaceMember).filter(WorkspaceMember.user_id == current_user.id).all()
    role_map = {m.workspace_id: m.role for m in memberships}
    ws_ids = list(role_map.keys())
    owned = db.query(Workspace).filter(Workspace.owner_id == current_user.id).all()
    for w in owned:
        if w.id not in role_map:
            role_map[w.id] = "owner"
            ws_ids.append(w.id)

    workspaces = db.query(Workspace).filter(Workspace.id.in_(ws_ids)).all() if ws_ids else []
    result = []
    for w in workspaces:
        members_count = db.query(WorkspaceMember).filter(WorkspaceMember.workspace_id == w.id).count()
        projects_count = db.query(Project).filter(Project.workspace_id == w.id).count()
        meetings_count = db.query(Meeting).filter(Meeting.workspace_id == w.id).count()
        result.append({
            "id": w.id,
            "name": w.name,
            "slug": w.slug,
            "role": role_map.get(w.id, "member"),
            "is_demo": w.is_demo,
            "members_count": max(1, members_count),
            "projects_count": projects_count,
            "meetings_count": meetings_count,
            "created_at": w.created_at,
        })
    return result


@router.post("/workspaces", status_code=status.HTTP_201_CREATED)
def create_workspace(
    payload: WorkspaceCreate,
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws = Workspace(
        id=str(uuid.uuid4()),
        name=payload.name.strip(),
        slug=f"ws-{uuid.uuid4().hex[:8]}",
        owner_id=current_user.id,
        is_demo=False,
    )
    db.add(ws)
    db.flush()
    db.add(
        WorkspaceMember(
            id=str(uuid.uuid4()),
            workspace_id=ws.id,
            user_id=current_user.id,
            role="owner",
        )
    )
    db.commit()
    db.refresh(ws)
    return {"id": ws.id, "name": ws.name, "slug": ws.slug, "role": "owner"}


@router.get("/workspaces/{ws_id}")
def get_workspace_detail(
    ws_id: str,
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    role = require_workspace_role(db, ws_id, current_user.id, ("owner", "admin", "member", "viewer"))
    ws = db.query(Workspace).filter(Workspace.id == ws_id).first()
    if not ws:
        raise HTTPException(status_code=404, detail="Workspace not found.")

    memberships = db.query(WorkspaceMember).filter(WorkspaceMember.workspace_id == ws_id).all()
    members = []
    for m in memberships:
        prof = db.query(Profile).filter(Profile.id == m.user_id).first()
        if prof:
            members.append({
                "user_id": prof.id,
                "email": prof.email,
                "full_name": prof.full_name,
                "role": m.role,
                "joined_at": m.created_at,
            })

    projects = db.query(Project).filter(Project.workspace_id == ws_id).all()
    meetings = db.query(Meeting).filter(Meeting.workspace_id == ws_id).order_by(Meeting.created_at.desc()).all()
    decisions_count = db.query(Decision).filter(Decision.workspace_id == ws_id).count()
    commitments_count = db.query(Commitment).filter(Commitment.workspace_id == ws_id).count()
    tasks_count = db.query(Task).filter(Task.workspace_id == ws_id).count()

    return {
        "workspace": {
            "id": ws.id,
            "name": ws.name,
            "slug": ws.slug,
            "your_role": role,
            "is_demo": ws.is_demo,
            "invitations": ws.invitations_json or [],
        },
        "members": members,
        "projects": projects,
        "analytics": {
            "meetings_count": len(meetings),
            "decisions_count": decisions_count,
            "commitments_count": commitments_count,
            "tasks_count": tasks_count,
        },
    }


@router.post("/workspaces/{ws_id}/invite")
def invite_workspace_member(
    ws_id: str,
    payload: WorkspaceInviteRequest,
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_workspace_role(db, ws_id, current_user.id, ("owner", "admin"))
    ws = db.query(Workspace).filter(Workspace.id == ws_id).first()
    if not ws:
        raise HTTPException(status_code=404, detail="Workspace not found.")

    email_low = payload.email.lower().strip()
    token = secrets.token_urlsafe(12)
    invites = list(ws.invitations_json or [])
    invite_obj = {
        "token": token,
        "email": email_low,
        "role": payload.role,
        "invited_by": current_user.email,
        "status": "pending",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    invites.append(invite_obj)
    ws.invitations_json = invites

    # If the user already exists, send them an in-app notification
    target_user = db.query(Profile).filter(Profile.email == email_low).first()
    if target_user:
        db.add(
            Notification(
                workspace_id=ws.id,
                user_id=target_user.id,
                type="task",
                title=f"Workspace Invitation: {ws.name}",
                message=f"{current_user.full_name or current_user.email} invited you as '{payload.role}'. Token: {token}",
                link_url="/dashboard/workspaces",
            )
        )

    db.commit()
    return invite_obj


@router.post("/workspaces/accept-invite/{token}")
def accept_workspace_invite(
    token: str,
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    all_ws = db.query(Workspace).all()
    for ws in all_ws:
        invites = list(ws.invitations_json or [])
        for inv in invites:
            if inv.get("token") == token and inv.get("status") == "pending":
                if inv.get("email") != current_user.email.lower():
                    raise HTTPException(status_code=403, detail="This invitation belongs to a different email address.")
                existing = (
                    db.query(WorkspaceMember)
                    .filter(WorkspaceMember.workspace_id == ws.id, WorkspaceMember.user_id == current_user.id)
                    .first()
                )
                if not existing:
                    db.add(
                        WorkspaceMember(
                            id=str(uuid.uuid4()),
                            workspace_id=ws.id,
                            user_id=current_user.id,
                            role=inv.get("role", "member"),
                        )
                    )
                inv["status"] = "accepted"
                ws.invitations_json = invites
                db.commit()
                return {"joined": True, "workspace_id": ws.id, "workspace_name": ws.name, "role": inv.get("role", "member")}
    raise HTTPException(status_code=404, detail="Invitation token not found or already accepted.")


@router.patch("/workspaces/{ws_id}/members/{member_user_id}")
def update_member_role(
    ws_id: str,
    member_user_id: str,
    payload: WorkspaceRoleUpdate,
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_workspace_role(db, ws_id, current_user.id, ("owner", "admin"))
    member = (
        db.query(WorkspaceMember)
        .filter(WorkspaceMember.workspace_id == ws_id, WorkspaceMember.user_id == member_user_id)
        .first()
    )
    if not member:
        raise HTTPException(status_code=404, detail="Member not found in workspace.")
    if member.role == "owner":
        raise HTTPException(status_code=400, detail="Cannot downgrade workspace owner.")
    member.role = payload.role
    db.commit()
    return {"user_id": member_user_id, "role": member.role}


@router.delete("/workspaces/{ws_id}/members/{member_user_id}")
def remove_workspace_member(
    ws_id: str,
    member_user_id: str,
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_workspace_role(db, ws_id, current_user.id, ("owner", "admin"))
    member = (
        db.query(WorkspaceMember)
        .filter(WorkspaceMember.workspace_id == ws_id, WorkspaceMember.user_id == member_user_id)
        .first()
    )
    if not member:
        raise HTTPException(status_code=404, detail="Member not found.")
    if member.role == "owner":
        raise HTTPException(status_code=400, detail="Cannot remove workspace owner.")
    db.delete(member)
    db.commit()
    return {"removed": True}
