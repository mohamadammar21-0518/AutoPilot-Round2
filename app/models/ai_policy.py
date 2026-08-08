"""
AI Policy Models

Two tables:
- ai_policies: stores the 3 editable business rules + any user-created ones
- policy_evaluations: immutable log of every evaluation (required for Round 2)
"""

import json
from datetime import datetime

from sqlalchemy import (
    JSON,
    Boolean,
    Column,
    DateTime,
    Float,
    Integer,
    String,
    Text,
    func,
)

from ..core.database import Base


class AIPolicy(Base):
    """
    An editable business rule that controls agent/orchestrator behavior.

    policy_type values:
      - consent_outreach     : Consent & Outreach Policy
      - icp_threshold        : ICP Outreach Threshold Policy
      - territory_capacity   : Territory & SDR Capacity Policy
      - custom               : User-created policies (existing UI)

    configuration is a JSON blob whose keys depend on policy_type:
      consent_outreach    → { require_valid_consent, allowed_statuses }
      icp_threshold       → { minimum_score }
      territory_capacity  → { maximum_active_leads_per_rep, respect_territory }
      custom              → free-form DSL / natural-language
    """

    __tablename__ = "ai_policies"

    id = Column(Integer, primary_key=True, index=True)

    # Identity
    name = Column(String(255), nullable=False, index=True)
    description = Column(Text, nullable=True)
    policy_type = Column(String(100), nullable=False, index=True)

    # Business rule configuration — editable from the UI without code changes
    configuration = Column(JSON, nullable=False, default=dict)

    # Status
    enabled = Column(Boolean, nullable=False, default=True, index=True)

    # Execution stats (denormalised for quick display)
    execution_count = Column(Integer, nullable=False, default=0)
    last_executed_at = Column(DateTime(timezone=True), nullable=True)

    # Timestamps
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    def __repr__(self) -> str:
        return f"<AIPolicy id={self.id} type={self.policy_type} enabled={self.enabled}>"

    def config_get(self, key: str, default=None):
        """Safe accessor for configuration keys."""
        cfg = self.configuration or {}
        return cfg.get(key, default)


class PolicyEvaluation(Base):
    """
    Immutable log of every policy evaluation.

    Every time the agent endpoint is called, each enabled policy is evaluated
    and a record is written here — required for Round 2 judging.
    """

    __tablename__ = "policy_evaluations"

    id = Column(Integer, primary_key=True, index=True)

    # Foreign key (soft — no FK constraint to stay simple)
    policy_id = Column(Integer, nullable=False, index=True)
    policy_name = Column(String(255), nullable=True)   # denormalised for easy display
    policy_type = Column(String(100), nullable=True)

    # Context
    lead_id = Column(String(255), nullable=True, index=True)

    # What was evaluated
    input_data = Column(JSON, nullable=True)           # snapshot of lead fields used
    threshold_used = Column(Float, nullable=True)      # numeric threshold (ICP / capacity)

    # Result
    allowed = Column(Boolean, nullable=False)          # True = proceed, False = block
    result = Column(String(50), nullable=False)        # ALLOWED / BLOCKED / REVIEW
    reason = Column(Text, nullable=False)
    action = Column(String(100), nullable=False)       # PROCEED / BLOCK_OUTREACH / WORKBENCH / etc.

    # Timestamp
    evaluated_at = Column(
        DateTime(timezone=True), server_default=func.now(), nullable=False, index=True
    )

    def __repr__(self) -> str:
        return (
            f"<PolicyEvaluation id={self.id} policy={self.policy_name} "
            f"lead={self.lead_id} result={self.result}>"
        )
