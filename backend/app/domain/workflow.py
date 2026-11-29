"""Invoice workflow: explicit state machine plus resource-level authorization rules."""

import uuid
from dataclasses import dataclass

# state -> allowed next states
TRANSITIONS: dict[str, set[str]] = {
    "received": {"exception", "awaiting_approval", "on_hold"},
    "on_hold": {"exception", "awaiting_approval", "rejected", "on_hold"},  # e.g. waiting for goods receipt
    "exception": {"awaiting_approval", "rejected", "exception", "on_hold"},
    "returned": {"awaiting_approval", "rejected", "returned"},
    "awaiting_approval": {"approved", "rejected", "returned"},
    "approved": {"exported"},
    "rejected": set(),
    "exported": set(),
}
EDITABLE = {"exception", "returned", "on_hold"}
FINAL = {"rejected", "exported"}


class TransitionError(Exception):
    def __init__(self, message: str, code: str = "invalid_transition"):
        super().__init__(message)
        self.code = code


def assert_transition(current: str, target: str) -> None:
    if target not in TRANSITIONS.get(current, set()):
        raise TransitionError(f"Cannot move an invoice from '{current}' to '{target}'.")


@dataclass
class ApprovalCheck:
    ok: bool
    reason: str = ""


def check_approval(
    *,
    role: str,
    user_id: uuid.UUID,
    status: str,
    gross_cents: int,
    threshold_cents: int,
    uploaded_by: uuid.UUID,
    corrected_by: set[uuid.UUID],
    submitted_by: uuid.UUID | None,
) -> ApprovalCheck:
    if status != "awaiting_approval":
        return ApprovalCheck(False, "Invoice is not awaiting approval.")
    if role not in ("approver", "manager"):
        return ApprovalCheck(False, "Your role cannot approve invoices.")
    if gross_cents > threshold_cents and role != "manager":
        return ApprovalCheck(False, "Amount exceeds your approval limit — Finance Manager approval required.")
    if user_id == uploaded_by or user_id in corrected_by or user_id == submitted_by:
        return ApprovalCheck(False, "Separation of duties: you uploaded, edited or submitted this invoice.")
    return ApprovalCheck(True)


def initial_status(errors: int, warnings_blocking: bool, match_outcome: str) -> str:
    """Status after automatic processing."""
    if match_outcome == "awaiting_goods_receipt" and errors == 0:
        return "on_hold"
    if errors == 0 and not warnings_blocking and match_outcome in ("matched", "within_tolerance"):
        return "awaiting_approval"
    return "exception"
