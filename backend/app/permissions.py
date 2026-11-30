"""Role-based permissions (least privilege). Resource-level rules live in domain/workflow.py."""

from enum import StrEnum


class Role(StrEnum):
    CLERK = "clerk"
    APPROVER = "approver"
    MANAGER = "manager"
    ADMIN = "admin"
    AUDITOR = "auditor"


class Perm(StrEnum):
    INVOICE_READ = "invoice:read"
    INVOICE_UPLOAD = "invoice:upload"
    INVOICE_CORRECT = "invoice:correct"
    INVOICE_SUBMIT = "invoice:submit"
    INVOICE_DECIDE = "invoice:decide"  # approve / reject / return
    INVOICE_EXPORT = "invoice:export"
    INVOICE_COMMENT = "invoice:comment"
    MASTERDATA_READ = "masterdata:read"
    MASTERDATA_WRITE = "masterdata:write"
    AUDIT_READ = "audit:read"
    SETTINGS_WRITE = "settings:write"
    USERS_MANAGE = "users:manage"
    ANALYTICS_READ = "analytics:read"
    AGENT_RUN = "agent:run"
    KNOWLEDGE_READ = "knowledge:read"
    KNOWLEDGE_WRITE = "knowledge:write"
    INTEGRATIONS_MANAGE = "integrations:manage"


_COMMON = {Perm.INVOICE_READ, Perm.MASTERDATA_READ, Perm.ANALYTICS_READ, Perm.KNOWLEDGE_READ}

ROLE_PERMS: dict[Role, set[Perm]] = {
    Role.CLERK: _COMMON | {
        Perm.INVOICE_UPLOAD, Perm.INVOICE_CORRECT, Perm.INVOICE_SUBMIT, Perm.INVOICE_EXPORT,
        Perm.INVOICE_COMMENT, Perm.AGENT_RUN, Perm.MASTERDATA_WRITE,
    },
    Role.APPROVER: _COMMON | {Perm.INVOICE_DECIDE, Perm.INVOICE_COMMENT, Perm.AGENT_RUN},
    Role.MANAGER: _COMMON | {
        Perm.INVOICE_DECIDE, Perm.INVOICE_EXPORT, Perm.INVOICE_COMMENT, Perm.AGENT_RUN,
        Perm.SETTINGS_WRITE, Perm.AUDIT_READ, Perm.KNOWLEDGE_WRITE, Perm.INTEGRATIONS_MANAGE,
    },
    # Admins configure the system but take no financial decisions (separation of duties).
    Role.ADMIN: _COMMON | {Perm.SETTINGS_WRITE, Perm.USERS_MANAGE, Perm.AUDIT_READ, Perm.KNOWLEDGE_WRITE, Perm.INTEGRATIONS_MANAGE},
    Role.AUDITOR: _COMMON | {Perm.AUDIT_READ},
}


def has_perm(role: str, perm: Perm) -> bool:
    try:
        return perm in ROLE_PERMS[Role(role)]
    except ValueError:
        return False
