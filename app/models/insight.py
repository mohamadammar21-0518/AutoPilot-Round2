"""
AI Insight Model — stores generated sales intelligence insights.

Each insight is derived from real operational data (policy_evaluations,
audit_logs) and cached here so the UI can read it without re-running
the analysis on every page load.

Insights are replaced (not appended) on each analysis run:
  analysis_run_id groups all insights from a single run.
"""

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


class Insight(Base):
    """
    A single generated insight derived from real operational data.

    insight_category values:
      high_intent      — anonymous/low-match visitors with strong intent signals
      buying_group     — multiple contacts from same account active in same window
      rep_capacity     — SDR overload / routing risk signals from evaluations
      duplicate_lead   — near-duplicate lead records detected via matching fields
      consent_anomaly  — consent violations and blocked outreach patterns

    severity: critical | warning | info
    """

    __tablename__ = "insights"

    id = Column(Integer, primary_key=True, index=True)

    # Run grouping — all insights from one analysis share the same run_id
    analysis_run_id = Column(String(36), nullable=False, index=True)

    # Categorisation
    insight_category = Column(String(50), nullable=False, index=True)
    insight_type = Column(String(50), nullable=False)        # pattern | anomaly | recommendation | alert
    severity = Column(String(20), nullable=False, index=True) # critical | warning | info
    confidence = Column(Float, nullable=True)                # 0.0 – 1.0

    # Human-readable content
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=False)
    recommended_action = Column(Text, nullable=True)

    # Structured evidence — source record IDs, metrics, etc.
    evidence = Column(JSON, nullable=True)

    # Timestamps
    generated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
        index=True,
    )

    def __repr__(self) -> str:
        return f"<Insight id={self.id} category={self.insight_category} severity={self.severity}>"


class InsightRun(Base):
    """
    Metadata for each analysis run — tracks when the engine last ran
    and how many source records it processed.
    """

    __tablename__ = "insight_runs"

    id = Column(String(36), primary_key=True)       # UUID
    started_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    triggered_by = Column(String(100), nullable=True)  # "user" | "schedule" | "auto"

    # Source record counts processed
    policy_evaluations_scanned = Column(Integer, nullable=True)
    audit_logs_scanned = Column(Integer, nullable=True)

    # Insight counts produced
    insights_generated = Column(Integer, nullable=True)
    critical_count = Column(Integer, nullable=True)
    warning_count = Column(Integer, nullable=True)
    info_count = Column(Integer, nullable=True)

    error_message = Column(Text, nullable=True)
    success = Column(Boolean, nullable=False, default=True)

    def __repr__(self) -> str:
        return f"<InsightRun id={self.id} insights={self.insights_generated}>"
