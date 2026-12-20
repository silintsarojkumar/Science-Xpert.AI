from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
    Index,
)
from sqlalchemy.orm import relationship

from app.core.database import Base
from app.security.auth import utcnow


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    full_name = Column(String(200), nullable=False)
    email = Column(String(255), unique=True, index=True, nullable=False)
    institution = Column(String(255), nullable=False, default="")
    password_hash = Column(String(255), nullable=False)
    is_email_verified = Column(Boolean, default=False, nullable=False)
    is_blocked = Column(Boolean, default=False, nullable=False)
    blocked_reason = Column(String(500), nullable=True)
    role = Column(String(32), default="user", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)
    last_login_at = Column(DateTime(timezone=True), nullable=True)
    ever_logged_in = Column(Boolean, default=False, nullable=False)
    pending_email = Column(String(255), nullable=True)

    profile = relationship("UserProfile", back_populates="user", uselist=False, cascade="all, delete-orphan")
    login_records = relationship("UserLoginRecord", back_populates="user", cascade="all, delete-orphan")
    subscriptions = relationship("Subscription", back_populates="user", cascade="all, delete-orphan")
    payments = relationship("PaymentRecord", back_populates="user", cascade="all, delete-orphan")
    ai_conversations = relationship("AIConversation", back_populates="user", cascade="all, delete-orphan")


class UserProfile(Base):
    __tablename__ = "user_profiles"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    department = Column(String(200), nullable=True)
    designation = Column(String(200), nullable=True)
    bio = Column(Text, nullable=True)
    phone = Column(String(40), nullable=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    user = relationship("User", back_populates="profile")


class UserLoginRecord(Base):
    __tablename__ = "user_login_records"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    user_name = Column(String(200), nullable=False)
    email = Column(String(255), nullable=False, index=True)
    institution = Column(String(255), nullable=False, default="")
    login_date = Column(String(20), nullable=False, index=True)
    time_in = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    time_out = Column(DateTime(timezone=True), nullable=True)
    ip_address = Column(String(64), nullable=True)
    user_agent = Column(String(300), nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)

    user = relationship("User", back_populates="login_records")


class AdminAccount(Base):
    __tablename__ = "admin_accounts"

    id = Column(Integer, primary_key=True, index=True)
    full_name = Column(String(200), nullable=False)
    email = Column(String(255), unique=True, index=True, nullable=False)
    password_hash = Column(String(255), nullable=False)
    admin_role = Column(String(40), default="super_admin", nullable=False)  # super_admin | operations_admin | finance_admin | content_admin | support_admin
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    last_login_at = Column(DateTime(timezone=True), nullable=True)

    login_records = relationship("AdminLoginRecord", back_populates="admin", cascade="all, delete-orphan")


class AdminLoginRecord(Base):
    __tablename__ = "admin_login_records"

    id = Column(Integer, primary_key=True, index=True)
    admin_id = Column(Integer, ForeignKey("admin_accounts.id", ondelete="CASCADE"), nullable=False, index=True)
    admin_name = Column(String(200), nullable=False)
    admin_email = Column(String(255), nullable=False, index=True)
    login_date = Column(String(20), nullable=False, index=True)
    time_in = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    time_out = Column(DateTime(timezone=True), nullable=True)
    ip_address = Column(String(64), nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)

    admin = relationship("AdminAccount", back_populates="login_records")


class EmailVerificationToken(Base):
    __tablename__ = "email_verification_tokens"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash = Column(String(128), unique=True, index=True, nullable=False)
    purpose = Column(String(32), default="signup", nullable=False)  # signup | email_change
    target_email = Column(String(255), nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    used_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class PasswordResetToken(Base):
    __tablename__ = "password_reset_tokens"

    id = Column(Integer, primary_key=True, index=True)
    subject_type = Column(String(16), nullable=False)  # user | admin
    subject_id = Column(Integer, nullable=False, index=True)
    email = Column(String(255), nullable=False, index=True)
    token_hash = Column(String(128), unique=True, index=True, nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    used_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class Feature(Base):
    __tablename__ = "features"

    id = Column(Integer, primary_key=True, index=True)
    slug = Column(String(100), unique=True, index=True, nullable=False)
    name = Column(String(150), nullable=False)
    display_order = Column(Integer, nullable=False, index=True)
    route = Column(String(200), nullable=False)
    icon = Column(String(64), default="FlaskConical", nullable=False)
    is_enabled = Column(Boolean, default=True, nullable=False)
    is_core = Column(Boolean, default=True, nullable=False)
    is_protected = Column(Boolean, default=True, nullable=False)
    daily_limit = Column(Integer, nullable=True)  # NULL or 0 = unlimited per user per day
    category = Column(String(80), default="Scientific Module", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    briefing = relationship("FeatureBriefing", back_populates="feature", uselist=False, cascade="all, delete-orphan")


class FeatureUsageDaily(Base):
    __tablename__ = "feature_usage_daily"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    feature_slug = Column(String(100), nullable=False, index=True)
    usage_date = Column(String(10), nullable=False, index=True)  # YYYY-MM-DD (UTC)
    usage_count = Column(Integer, default=0, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class FeatureBriefing(Base):
    __tablename__ = "feature_briefings"

    id = Column(Integer, primary_key=True, index=True)
    feature_id = Column(Integer, ForeignKey("features.id", ondelete="CASCADE"), unique=True, nullable=False)
    what_it_does = Column(Text, nullable=False, default="")
    scientific_purpose = Column(Text, nullable=False, default="")
    input_requirements = Column(Text, nullable=False, default="")
    output_description = Column(Text, nullable=False, default="")
    research_use_case = Column(Text, nullable=False, default="")
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    feature = relationship("Feature", back_populates="briefing")


class AppConfig(Base):
    __tablename__ = "app_config"

    id = Column(Integer, primary_key=True, index=True)
    key = Column(String(100), unique=True, index=True, nullable=False)
    value_json = Column(JSON, nullable=False, default=dict)
    description = Column(String(300), nullable=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class SoftwareMessage(Base):
    __tablename__ = "software_messages"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(200), nullable=False)
    content = Column(Text, nullable=False)
    message_type = Column(String(40), default="announcement", nullable=False)  # announcement | maintenance | subscription | info
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class DeveloperProfile(Base):
    __tablename__ = "developer_profiles"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(200), nullable=False)
    software_developed = Column(String(200), nullable=False, default="ScienceXpert.AI")
    role_title = Column(String(200), nullable=False, default="Lead Developer & Founder")
    organization = Column(String(255), nullable=True)
    email = Column(String(255), nullable=True)
    bio = Column(Text, nullable=True)
    photo_filename = Column(String(255), nullable=True)
    display_order = Column(Integer, default=1, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class SubscriptionPlan(Base):
    __tablename__ = "subscription_plans"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(40), unique=True, index=True, nullable=False)  # yearly | monthly | weekly | 24h
    name = Column(String(100), nullable=False)
    duration_hours = Column(Integer, nullable=False)
    amount_inr = Column(Float, nullable=False)
    description = Column(String(500), nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    display_order = Column(Integer, default=1, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class Subscription(Base):
    __tablename__ = "subscriptions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    plan_id = Column(Integer, ForeignKey("subscription_plans.id"), nullable=False)
    plan_code = Column(String(40), nullable=False)
    plan_name = Column(String(100), nullable=False)
    amount_inr = Column(Float, nullable=False)
    starts_at = Column(DateTime(timezone=True), nullable=False)
    ends_at = Column(DateTime(timezone=True), nullable=False, index=True)
    status = Column(String(32), default="active", nullable=False, index=True)  # active | expired | cancelled
    payment_status = Column(String(32), default="verified", nullable=False)  # verified | manual_approved | pending
    payment_id = Column(Integer, ForeignKey("payment_records.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    user = relationship("User", back_populates="subscriptions")


class PaymentMethod(Base):
    __tablename__ = "payment_methods"

    id = Column(Integer, primary_key=True, index=True)
    method_type = Column(String(40), nullable=False, default="upi")  # upi | qr | barcode | bank
    label = Column(String(150), nullable=False)
    upi_id = Column(String(200), nullable=True)
    upi_number = Column(String(40), nullable=True)
    account_holder = Column(String(200), nullable=True)
    bank_name = Column(String(200), nullable=True)
    account_number = Column(String(100), nullable=True)
    ifsc_code = Column(String(40), nullable=True)
    image_filename = Column(String(255), nullable=True)  # original uploaded QR/barcode
    notes = Column(Text, nullable=True)
    is_active = Column(Boolean, default=False, nullable=False, index=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class PaymentRecord(Base):
    __tablename__ = "payment_records"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    plan_id = Column(Integer, ForeignKey("subscription_plans.id"), nullable=False)
    plan_name = Column(String(100), nullable=False)
    amount_inr = Column(Float, nullable=False)
    payment_method_used = Column(String(100), nullable=False, default="UPI")
    transaction_reference = Column(String(200), nullable=False, index=True)
    payer_name = Column(String(200), nullable=True)
    payer_upi = Column(String(200), nullable=True)
    notes = Column(Text, nullable=True)
    verification_status = Column(String(32), default="pending", nullable=False, index=True)  # pending | approved | rejected
    admin_remarks = Column(Text, nullable=True)
    verified_by_admin_id = Column(Integer, ForeignKey("admin_accounts.id"), nullable=True)
    verified_at = Column(DateTime(timezone=True), nullable=True)
    gateway_provider = Column(String(40), default="manual", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    user = relationship("User", back_populates="payments")


class HelpDeskQuery(Base):
    __tablename__ = "help_desk_queries"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    name = Column(String(200), nullable=False)
    email = Column(String(255), nullable=False)
    subject = Column(String(255), nullable=False)
    query_category = Column(String(120), nullable=False, default="General")
    message = Column(Text, nullable=False)
    status = Column(String(32), default="open", nullable=False, index=True)  # open | in_progress | resolved
    admin_response = Column(Text, nullable=True)
    email_notification_sent = Column(Boolean, default=False, nullable=False)
    email_notification_note = Column(String(300), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class ReviewComment(Base):
    __tablename__ = "reviews_comments"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    name = Column(String(200), nullable=False)
    email = Column(String(255), nullable=False)
    rating = Column(Integer, default=5, nullable=False)
    review_title = Column(String(200), nullable=True)
    comment = Column(Text, nullable=False)
    feedback_type = Column(String(40), default="review", nullable=False)  # review | comment | feedback
    is_visible = Column(Boolean, default=True, nullable=False)
    email_notification_sent = Column(Boolean, default=False, nullable=False)
    email_notification_note = Column(String(300), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class AIConversation(Base):
    __tablename__ = "ai_conversations"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(200), default="New Conversation", nullable=False)
    active_feature = Column(String(100), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    user = relationship("User", back_populates="ai_conversations")
    messages = relationship("AIMessage", back_populates="conversation", cascade="all, delete-orphan")


class AIMessage(Base):
    __tablename__ = "ai_messages"

    id = Column(Integer, primary_key=True, index=True)
    conversation_id = Column(Integer, ForeignKey("ai_conversations.id", ondelete="CASCADE"), nullable=False, index=True)
    role = Column(String(20), nullable=False)  # user | assistant | system
    content = Column(Text, nullable=False)
    feature_context = Column(String(100), nullable=True)
    tool_calls_json = Column(JSON, nullable=True)
    provider = Column(String(40), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    conversation = relationship("AIConversation", back_populates="messages")


class AIUsageRecord(Base):
    __tablename__ = "ai_usage_records"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    provider = Column(String(40), nullable=False)
    model = Column(String(100), nullable=True)
    feature_context = Column(String(100), nullable=True)
    prompt_chars = Column(Integer, default=0, nullable=False)
    response_chars = Column(Integer, default=0, nullable=False)
    status = Column(String(32), default="ok", nullable=False)
    error_message = Column(String(300), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class Polymer(Base):
    __tablename__ = "polymers"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(200), unique=True, index=True, nullable=False)
    identifier = Column(String(80), unique=True, index=True, nullable=False)
    delta_d = Column(Float, nullable=False)
    delta_p = Column(Float, nullable=False)
    delta_h = Column(Float, nullable=False)
    ro = Column(Float, nullable=True)  # Interaction radius if published
    category = Column(String(120), nullable=True)
    reference_source = Column(String(500), nullable=False)
    is_verified_literature = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class Solvent(Base):
    __tablename__ = "solvents"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(200), unique=True, index=True, nullable=False)
    identifier = Column(String(80), unique=True, index=True, nullable=False)  # CAS or code
    delta_d = Column(Float, nullable=False)
    delta_p = Column(Float, nullable=False)
    delta_h = Column(Float, nullable=False)
    molar_volume = Column(Float, nullable=True)
    boiling_point_c = Column(Float, nullable=True)
    chemical_class = Column(String(120), nullable=True)
    reference_source = Column(String(500), nullable=False)
    is_verified_literature = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class DrugHsp(Base):
    __tablename__ = "drug_hsp"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(200), unique=True, index=True, nullable=False)
    identifier = Column(String(80), unique=True, index=True, nullable=False)
    delta_d = Column(Float, nullable=False)
    delta_p = Column(Float, nullable=False)
    delta_h = Column(Float, nullable=False)
    reference_source = Column(String(500), nullable=False, default="DrugXpert Reference Dataset")
    is_verified_literature = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class SolubilityMaterial(Base):
    __tablename__ = "solubility_materials"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(200), unique=True, index=True, nullable=False)
    log_p = Column(Float, nullable=False)
    mw = Column(Float, nullable=False)
    aromatic_proportion = Column(Float, nullable=False)
    rotatable_bonds = Column(Float, nullable=False)
    notes = Column(String(500), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class ResearchDocument(Base):
    __tablename__ = "research_documents"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    module_name = Column(String(80), nullable=False, index=True)
    title = Column(String(300), nullable=False)
    doc_type = Column(String(40), default="workspace", nullable=False)  # pdf | draft | diagram | paper_set
    content_json = Column(JSON, nullable=True)
    extracted_text = Column(Text, nullable=True)
    file_path = Column(String(500), nullable=True)
    original_filename = Column(String(255), nullable=True)
    file_size = Column(Integer, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class ScientificAnalysisRecord(Base):
    __tablename__ = "scientific_analysis_records"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    module_name = Column(String(80), nullable=False, index=True)
    analysis_type = Column(String(100), nullable=False, index=True)
    title = Column(String(300), nullable=False)
    inputs_json = Column(JSON, nullable=False)
    results_json = Column(JSON, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class ReferenceItem(Base):
    __tablename__ = "reference_items"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(500), nullable=False)
    authors_json = Column(JSON, nullable=False, default=list)
    year = Column(Integer, nullable=True)
    journal = Column(String(300), nullable=True)
    volume = Column(String(40), nullable=True)
    issue = Column(String(40), nullable=True)
    pages = Column(String(60), nullable=True)
    doi = Column(String(200), nullable=True, index=True)
    url = Column(String(500), nullable=True)
    publisher = Column(String(200), nullable=True)
    verification_status = Column(String(40), default="unverified", nullable=False)  # verified_crossref | manual | unverified
    collection_name = Column(String(120), default="General", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    actor_type = Column(String(20), nullable=False)  # user | admin | system
    actor_id = Column(Integer, nullable=True)
    actor_email = Column(String(255), nullable=True)
    action = Column(String(120), nullable=False, index=True)
    target = Column(String(255), nullable=True)
    details = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


Index("ix_user_subs_status_end", Subscription.user_id, Subscription.status, Subscription.ends_at)
Index("ix_feature_usage_unique", FeatureUsageDaily.user_id, FeatureUsageDaily.feature_slug, FeatureUsageDaily.usage_date, unique=True)
