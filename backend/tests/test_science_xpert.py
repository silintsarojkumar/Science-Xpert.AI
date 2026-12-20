"""End-to-end automated test suite for Science Xpert.AI backend."""
import math
import os
import tempfile

# Isolated test DB before importing app
_tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp.close()
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp.name}"
os.environ["APP_ENV"] = "development"
os.environ["SECRET_KEY"] = "test-secret-key-for-science-xpert-32chars"
os.environ["INITIAL_ADMIN_EMAIL"] = "admin-test@sciencexpert.ai"
os.environ["INITIAL_ADMIN_PASSWORD"] = "AdminPass123!"
os.environ["INITIAL_ADMIN_NAME"] = "Test Admin"

import pytest
from fastapi.testclient import TestClient

from app.core.database import SessionLocal
from app.core.seed import init_db_and_seed
from app.main import app
from app.scientific.dilution import (
    calculate_accuracy,
    calculate_lod_loq,
    calculate_precision,
    calculate_robustness,
    calculate_stock_dilution,
    calculate_uv_calibration,
)
from app.scientific.drugxpert import calculate_ra
from app.scientific.text_tools import analyze_writing_and_similarity, format_citation
from app.security.auth import rate_limiter


@pytest.fixture(scope="module")
def client():
    rate_limiter.reset()
    with TestClient(app) as c:
        db = SessionLocal()
        init_db_and_seed(db)
        db.close()
        yield c


def _register_and_verify(client: TestClient, email: str, name: str = "Saroj Researcher", password: str = "StrongPass1"):
    r = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": name,
            "email": email,
            "institution": "Pharma Research Institute",
            "password": password,
            "confirm_password": password,
        },
    )
    assert r.status_code == 201, r.text
    verify_url = r.json().get("dev_verification_url")
    assert verify_url and "token=" in verify_url
    token = verify_url.split("token=")[1]
    vr = client.post("/api/v1/auth/verify-email", json={"token": token})
    assert vr.status_code == 200, vr.text
    return token


def _login_user(client: TestClient, email: str, password: str = "StrongPass1"):
    r = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def _login_admin(client: TestClient):
    r = client.post(
        "/api/v1/auth/admin/login",
        json={"email": "admin-test@sciencexpert.ai", "password": "AdminPass123!"},
    )
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


# ===== Scientific Formula Unit Tests (Independently Checked) =====
def test_dilution_c1v1_c2v2_exact():
    res = calculate_stock_dilution(initial_conc=1000, final_conc=20, final_vol=50)
    assert math.isclose(res["initial_vol"], 1.0, rel_tol=1e-6)
    assert math.isclose(res["diluent_vol"], 49.0, rel_tol=1e-6)
    assert math.isclose(res["dilution_factor"], 50.0, rel_tol=1e-6)


def test_uv_calibration_exact_line():
    # Perfect Beer-Lambert line A = 0.05 * C + 0.01
    c = [2, 4, 6, 8, 10]
    a = [0.05 * x + 0.01 for x in c]
    res = calculate_uv_calibration(c, a, unknown_absorbance=0.36)
    assert math.isclose(res["slope"], 0.05, rel_tol=1e-6)
    assert math.isclose(res["intercept"], 0.01, rel_tol=1e-6)
    assert math.isclose(res["r_squared"], 1.0, rel_tol=1e-6)
    assert math.isclose(res["unknown_concentration"], 7.0, rel_tol=1e-6)


def test_accuracy_precision_lod_loq_robustness():
    acc = calculate_accuracy([{"level_name": "100%", "added": 100.0, "found_values": [99.5, 100.0, 100.5]}])
    assert math.isclose(acc["overall_mean_recovery_pct"], 100.0, rel_tol=1e-6)
    assert acc["meets_98_102_assay_criterion"] is True

    prec = calculate_precision([10.0, 10.1, 9.9, 10.0])
    assert prec["passes_limit"] is True
    assert prec["rsd_pct"] < 1.0

    ll = calculate_lod_loq(sigma=0.002, slope=0.05)
    assert math.isclose(ll["lod"], 0.132, rel_tol=1e-6)
    assert math.isclose(ll["loq"], 0.4, rel_tol=1e-6)

    rob = calculate_robustness(100.0, [{"parameter": "Wavelength", "level": "+2 nm", "measured_value": 101.0}])
    assert rob["is_robust"] is True
    assert math.isclose(rob["conditions"][0]["pct_change"], 1.0, rel_tol=1e-6)


def test_drugxpert_exact_ra_formula():
    # PLGA (17.6, 8.9, 10.7) vs Acetone (15.5, 10.4, 7.0)
    # Ra = sqrt(4*(2.1)^2 + (-1.5)^2 + (3.7)^2) = sqrt(17.64 + 2.25 + 13.69) = sqrt(33.58)
    expected = math.sqrt(4 * (17.6 - 15.5) ** 2 + (8.9 - 10.4) ** 2 + (10.7 - 7.0) ** 2)
    res = calculate_ra(17.6, 8.9, 10.7, 15.5, 10.4, 7.0, ro=9.6)
    assert math.isclose(res["ra"], expected, abs_tol=1e-3)
    assert math.isclose(res["red"], expected / 9.6, abs_tol=1e-3)
    assert res["inside_hansen_sphere"] is True


def test_citation_and_plag_engine():
    ref = {"authors": ["Hansen, C. M."], "year": 2007, "title": "Hansen Solubility Parameters", "journal": "CRC Press"}
    assert "2007" in format_citation(ref, "APA")
    assert "Hansen" in format_citation(ref, "IEEE")
    plag = analyze_writing_and_similarity(
        "Pharmaceutical solubility testing evaluates polymer solvent compatibility across diverse formulations accurately.",
        sources=[{"label": "Ref", "text": "polymer solvent compatibility across diverse formulations is essential."}],
    )
    assert plag["similarity_analysis"]["max_ngram_overlap_pct"] > 0


# ===== End-to-End API Workflows =====
def test_exact_15_sidebar_features_sequence(client: TestClient):
    r = client.get("/api/v1/public/features")
    assert r.status_code == 200
    names = [f["name"] for f in r.json()[:15]]
    assert names == [
        "DilutionXpert",
        "DrugXpert",
        "ReviewWritingXpert",
        "ResearchWritingXpert",
        "Book Chapter Writing Xpert",
        "ThesisWritingXpert",
        "DiagramXpert",
        "ReferenceXpert",
        "AI & Plag Xpert",
        "PaperReadingXpert",
        "PaperSettingXpert",
        "About the developers",
        "Help desk",
        "Reviews & comments",
        "Shree AI Assistant",
    ]


def test_auth_profile_reset_and_blocking(client: TestClient):
    email = "saroj@example.edu"
    verify_token = _register_and_verify(client, email)

    # Verification token must be single-use
    assert client.post("/api/v1/auth/verify-email", json={"token": verify_token}).status_code == 400

    # Wrong password rejected
    assert client.post("/api/v1/auth/login", json={"email": email, "password": "WrongPassword1"}).status_code == 401

    token = _login_user(client, email)
    headers = {"Authorization": f"Bearer {token}"}

    # Profile update
    up = client.put("/api/v1/auth/profile", headers=headers, json={"full_name": "Dr. Saroj", "institution": "NIPER"})
    assert up.status_code == 200
    assert up.json()["user"]["full_name"] == "Dr. Saroj"

    # Forgot & reset password (single-use)
    fp = client.post("/api/v1/auth/forgot-password", json={"email": email})
    assert fp.status_code == 200
    reset_tok = fp.json()["dev_reset_url"].split("token=")[1]
    rp = client.post(
        "/api/v1/auth/reset-password",
        json={"token": reset_tok, "new_password": "NewStrongPass2", "confirm_password": "NewStrongPass2"},
    )
    assert rp.status_code == 200
    assert client.post("/api/v1/auth/reset-password", json={"token": reset_tok, "new_password": "NewStrongPass3", "confirm_password": "NewStrongPass3"}).status_code == 400

    # Admin RBAC check
    assert client.get("/api/v1/admin/dashboard", headers=headers).status_code == 403
    admin_tok = _login_admin(client)
    ah = {"Authorization": f"Bearer {admin_tok}"}
    dash = client.get("/api/v1/admin/dashboard", headers=ah)
    assert dash.status_code == 200
    assert dash.json()["total_registered_users"] >= 1

    # Block user -> login denied -> unblock -> login works
    users = client.get("/api/v1/admin/users", headers=ah).json()["items"]
    uid = next(u["id"] for u in users if u["email"] == email)
    assert client.post(f"/api/v1/admin/users/{uid}/block", headers=ah, json={"reason": "Test block"}).status_code == 200
    assert client.post("/api/v1/auth/login", json={"email": email, "password": "NewStrongPass2"}).status_code == 403
    assert client.post(f"/api/v1/admin/users/{uid}/unblock", headers=ah).status_code == 200
    assert client.post("/api/v1/auth/login", json={"email": email, "password": "NewStrongPass2"}).status_code == 200


def test_subscription_enforcement_payment_approval_and_exports(client: TestClient):
    email = "subuser@example.edu"
    _register_and_verify(client, email)
    utok = _login_user(client, email)
    uh = {"Authorization": f"Bearer {utok}"}
    atok = _login_admin(client)
    ah = {"Authorization": f"Bearer {atok}"}

    # Turn subscription ON -> protected feature blocked (402)
    assert client.put("/api/v1/admin/subscriptions/toggle", headers=ah, json={"enabled": True}).status_code == 200
    blocked = client.post("/api/v1/dilutionxpert/stock-dilution", headers=uh, json={"initial_conc": 100, "final_conc": 10, "final_vol": 50})
    assert blocked.status_code == 402

    # Submit payment -> NOT yet active until admin approves!
    plans = client.get("/api/v1/subscriptions/plans").json()["plans"]
    pay = client.post(
        "/api/v1/subscriptions/submit-payment",
        headers=uh,
        json={"plan_id": plans[0]["id"], "transaction_reference": "UTR123456789012"},
    )
    assert pay.status_code == 201
    pid = pay.json()["payment"]["id"]
    assert client.post("/api/v1/dilutionxpert/stock-dilution", headers=uh, json={"initial_conc": 100, "final_conc": 10, "final_vol": 50}).status_code == 402

    # Admin approves -> access granted!
    assert client.post(f"/api/v1/admin/payments/{pid}/review", headers=ah, json={"action": "approve"}).status_code == 200
    ok = client.post("/api/v1/dilutionxpert/stock-dilution", headers=uh, json={"initial_conc": 100, "final_conc": 10, "final_vol": 50})
    assert ok.status_code == 200
    assert math.isclose(ok.json()["initial_vol"], 5.0, rel_tol=1e-6)

    # Admin PDF exports return real PDF bytes
    for ep in ("/api/v1/admin/login-records/pdf", "/api/v1/admin/admin-login-records/pdf", "/api/v1/admin/subscriptions/records/pdf"):
        r = client.get(ep, headers=ah)
        assert r.status_code == 200
        assert r.content.startswith(b"%PDF")

    # DrugXpert rank & Shree AI local tool
    polys = client.get("/api/v1/drugxpert/polymers").json()
    rank = client.get(f"/api/v1/drugxpert/rank/{polys[0]['id']}", headers=uh)
    assert rank.status_code == 200
    assert rank.json()["total_solvents"] >= 15

    shree = client.post("/api/v1/shree/chat", headers=uh, json={"message": "Open DrugXpert"})
    assert shree.status_code == 200
    assert any(tc["tool"] == "navigate" for tc in shree.json()["tool_calls"])

    # Help Desk & Reviews persisted
    assert client.post("/api/v1/help-desk", json={"name": "Dr. A", "email": "a@b.edu", "subject": "HSP question", "message": "Please add ethyl lactate to DrugXpert."}).status_code == 201
    assert client.post("/api/v1/reviews", json={"name": "Dr. A", "email": "a@b.edu", "rating": 5, "comment": "Great pharmaceutical tool!"}).status_code == 201

    # Turn OFF for convenience
    client.put("/api/v1/admin/subscriptions/toggle", headers=ah, json={"enabled": False})


def test_admin_profile_password_seo_audit_and_csv(client: TestClient):
    atok = _login_admin(client)
    ah = {"Authorization": f"Bearer {atok}"}

    # Profile fetch
    prof = client.get("/api/v1/admin/profile", headers=ah)
    assert prof.status_code == 200
    assert prof.json()["email"] == "admin-test@sciencexpert.ai"

    # Update profile with wrong password -> 400
    assert client.put(
        "/api/v1/admin/profile",
        headers=ah,
        json={"full_name": "Updated Admin", "email": "admin-test@sciencexpert.ai", "current_password": "Wrong!"},
    ).status_code == 400

    # Update profile with right password -> 200
    up = client.put(
        "/api/v1/admin/profile",
        headers=ah,
        json={"full_name": "Lead Admin", "email": "admin-test@sciencexpert.ai", "current_password": "AdminPass123!"},
    )
    assert up.status_code == 200
    assert up.json()["admin"]["full_name"] == "Lead Admin"

    # Change password -> login with new -> revert back for clean state
    cp = client.post(
        "/api/v1/admin/change-password",
        headers=ah,
        json={"current_password": "AdminPass123!", "new_password": "NewAdminPass456!", "confirm_password": "NewAdminPass456!"},
    )
    assert cp.status_code == 200
    assert client.post(
        "/api/v1/auth/admin/login",
        json={"email": "admin-test@sciencexpert.ai", "password": "NewAdminPass456!"},
    ).status_code == 200
    client.post(
        "/api/v1/admin/change-password",
        headers=ah,
        json={"current_password": "NewAdminPass456!", "new_password": "AdminPass123!", "confirm_password": "AdminPass123!"},
    )

    # SEO get/update & public read
    seo_up = client.put(
        "/api/v1/admin/seo",
        headers=ah,
        json={
            "site_title": "Science Xpert.AI — Pharma R&D Suite",
            "title_template": "%s | Science Xpert.AI",
            "meta_description": "Validated pharmaceutical calculations, HSP Ra compatibility screening, UV calibration curves, and research writing tools.",
            "meta_keywords": "pharma, HSP, DilutionXpert, DrugXpert",
            "author": "Anmol Rajan",
            "canonical_base_url": "https://sciencexpert.ai",
            "robots_index": True,
            "robots_follow": True,
        },
    )
    assert seo_up.status_code == 200
    pub_seo = client.get("/api/v1/public/seo")
    assert pub_seo.status_code == 200
    assert pub_seo.json()["canonical_base_url"] == "https://sciencexpert.ai"

    # Audit logs, system health & CSV exports
    logs = client.get("/api/v1/admin/audit-logs", headers=ah)
    assert logs.status_code == 200
    assert any(l["action"] == "seo_settings_updated" for l in logs.json())

    health = client.get("/api/v1/admin/system-health", headers=ah)
    assert health.status_code == 200
    assert health.json()["solvents_count"] >= 15

    ucsv = client.get("/api/v1/admin/users/csv", headers=ah)
    assert ucsv.status_code == 200 and "Email" in ucsv.text
    scsv = client.get("/api/v1/admin/subscriptions/records/csv", headers=ah)
    assert scsv.status_code == 200 and "Plan" in scsv.text


def test_admin_user_details_and_grant_revoke_subscription(client: TestClient):
    email = "grantuser@example.edu"
    _register_and_verify(client, email, name="Priya Sharma")
    utok = _login_user(client, email)
    uh = {"Authorization": f"Bearer {utok}"}
    atok = _login_admin(client)
    ah = {"Authorization": f"Bearer {atok}"}

    # User updates contact info & profile
    up = client.put(
        "/api/v1/auth/profile",
        headers=uh,
        json={
            "full_name": "Dr. Priya Sharma",
            "institution": "BHU Varanasi",
            "department": "Pharmaceutics",
            "designation": "Research Scholar",
            "bio": "Polymer nanoparticle formulation.",
            "phone": "+91 9876543210",
        },
    )
    assert up.status_code == 200

    # Admin inspects full user profile & contact details
    users = client.get("/api/v1/admin/users?search=grantuser", headers=ah).json()["items"]
    assert len(users) == 1
    uid = users[0]["id"]
    assert users[0]["phone"] == "+91 9876543210"

    details = client.get(f"/api/v1/admin/users/{uid}/details", headers=ah)
    assert details.status_code == 200
    d = details.json()
    assert d["user"]["email"] == email
    assert d["user"]["profile"]["phone"] == "+91 9876543210"
    assert d["user"]["profile"]["department"] == "Pharmaceutics"
    assert d["user"]["profile"]["designation"] == "Research Scholar"
    assert d["stats"]["total_logins"] >= 1

    # Turn subscription gate ON -> user blocked (402)
    client.put("/api/v1/admin/subscriptions/toggle", headers=ah, json={"enabled": True})
    assert client.post("/api/v1/dilutionxpert/stock-dilution", headers=uh, json={"initial_conc": 100, "final_conc": 10, "final_vol": 50}).status_code == 402

    # Admin grants subscription directly (custom 30 days)
    plans = client.get("/api/v1/admin/subscriptions/plans", headers=ah).json()
    grant = client.post(
        f"/api/v1/admin/users/{uid}/grant-subscription",
        headers=ah,
        json={"plan_id": plans[2]["id"], "custom_days": 30, "extend_existing": True, "notes": "Complimentary lab license"},
    )
    assert grant.status_code == 201
    assert grant.json()["subscription"]["payment_status"] == "admin_granted"

    # Protected feature immediately works for that user
    ok = client.post("/api/v1/dilutionxpert/stock-dilution", headers=uh, json={"initial_conc": 100, "final_conc": 10, "final_vol": 50})
    assert ok.status_code == 200

    # Admin revokes active subscription -> access drops back to 402
    rev = client.post(f"/api/v1/admin/users/{uid}/revoke-subscription", headers=ah, json={"reason": "Test revoke"})
    assert rev.status_code == 200
    assert client.post("/api/v1/dilutionxpert/stock-dilution", headers=uh, json={"initial_conc": 100, "final_conc": 10, "final_vol": 50}).status_code == 402

    # Audit log contains both actions
    logs = client.get("/api/v1/admin/audit-logs", headers=ah).json()
    actions = {l["action"] for l in logs}
    assert "subscription_granted_by_admin" in actions
    assert "subscription_revoked_by_admin" in actions

    # Reset gate OFF
    client.put("/api/v1/admin/subscriptions/toggle", headers=ah, json={"enabled": False})


def test_admin_encrypted_llm_config_voice_controls_and_prod_headers(client: TestClient):
    atok = _login_admin(client)
    ah = {"Authorization": f"Bearer {atok}"}

    # Save encrypted LLM API key -> MUST return masked key only, NEVER plaintext
    secret_key = "sk-test-secret-value-9876543210"
    r = client.put(
        "/api/v1/admin/ai-config",
        headers=ah,
        json={
            "provider": "openai",
            "model": "gpt-4o-mini",
            "api_key": secret_key,
            "temperature": 0.2,
            "max_tokens": 512,
        },
    )
    assert r.status_code == 200
    assert secret_key not in r.text
    assert r.json()["config"]["api_key_configured"] is True
    assert r.json()["config"]["api_key_masked"].endswith("3210")

    # GET /shree/status reflects DB-configured LLM without exposing key
    st = client.get("/api/v1/shree/status")
    assert st.status_code == 200
    assert st.json()["llm_connected"] is True
    assert st.json()["config_source"] == "admin_db"
    assert secret_key not in st.text

    # Save Groq LLM key -> encrypted & masked, reflected on /shree/status
    groq_key = "gsk_test_groq_ultra_fast_key_4321"
    gr = client.put(
        "/api/v1/admin/ai-config",
        headers=ah,
        json={"provider": "groq", "model": "openai/gpt-oss-120b", "api_key": groq_key},
    )
    assert gr.status_code == 200
    assert groq_key not in gr.text
    assert gr.json()["config"]["provider"] == "groq"
    assert gr.json()["config"]["model"] == "openai/gpt-oss-120b"
    assert gr.json()["config"]["api_key_masked"].endswith("4321")
    gst = client.get("/api/v1/shree/status").json()
    assert gst["ai_provider"] == "groq" and gst["llm_connected"] is True

    # Save OpenRouter LLM gateway key -> encrypted & masked, reflected on /shree/status
    or_key = "sk-or-v1-test-openrouter-key-7788"
    orr = client.put(
        "/api/v1/admin/ai-config",
        headers=ah,
        json={"provider": "openrouter", "model": "openai/gpt-4o-mini", "api_key": or_key},
    )
    assert orr.status_code == 200
    assert or_key not in orr.text
    assert orr.json()["config"]["provider"] == "openrouter"
    assert orr.json()["config"]["base_url"] == "https://openrouter.ai/api/v1"
    assert orr.json()["config"]["api_key_masked"].endswith("7788")
    orst = client.get("/api/v1/shree/status").json()
    assert orst["ai_provider"] == "openrouter" and orst["llm_connected"] is True

    # Clear key -> reverts to local_deterministic
    clr = client.put(
        "/api/v1/admin/ai-config",
        headers=ah,
        json={"provider": "none", "clear_api_key": True},
    )
    assert clr.status_code == 200
    assert clr.json()["config"]["api_key_configured"] is False

    # Voice ON/OFF master controls
    vs = client.put(
        "/api/v1/admin/voice-settings",
        headers=ah,
        json={
            "voice_enabled": False,
            "welcome_voice_enabled": False,
            "wake_word_enabled": False,
            "spoken_replies_enabled": False,
            "welcome_template": "Hello {name}",
            "speech_rate": 1.0,
            "speech_pitch": 1.0,
        },
    )
    assert vs.status_code == 200
    pub_v = client.get("/api/v1/public/voice-settings")
    assert pub_v.status_code == 200 and pub_v.json()["voice_enabled"] is False
    assert client.get("/api/v1/shree/status").json()["voice_enabled"] is False

    # Restore Voice ON
    client.put(
        "/api/v1/admin/voice-settings",
        headers=ah,
        json={"voice_enabled": True, "welcome_voice_enabled": True, "wake_word_enabled": True, "spoken_replies_enabled": True},
    )

    # Readiness endpoint & production security headers
    ready = client.get("/ready")
    assert ready.status_code == 200
    assert ready.json()["database"] == "connected"
    assert ready.headers.get("x-content-type-options") == "nosniff"
    assert ready.headers.get("x-frame-options") == "DENY"


def test_super_admin_team_management_and_rbac(client: TestClient):
    atok = _login_admin(client)
    ah = {"Authorization": f"Bearer {atok}"}

    # Super Admin lists team + role definitions
    team = client.get("/api/v1/admin/team", headers=ah)
    assert team.status_code == 200
    role_codes = {r["code"] for r in team.json()["roles"]}
    assert {"super_admin", "operations_admin", "finance_admin", "content_admin", "support_admin"}.issubset(role_codes)

    # Create a Support Admin
    cr = client.post(
        "/api/v1/admin/team",
        headers=ah,
        json={
            "full_name": "Neha Support",
            "email": "support-admin@sciencexpert.ai",
            "password": "SupportPass123",
            "admin_role": "support_admin",
        },
    )
    assert cr.status_code == 201
    sid = cr.json()["member"]["id"]

    # Log in as Support Admin -> verify role returned
    sl = client.post("/api/v1/auth/admin/login", json={"email": "support-admin@sciencexpert.ai", "password": "SupportPass123"})
    assert sl.status_code == 200
    assert sl.json()["admin"]["admin_role"] == "support_admin"
    sh = {"Authorization": f"Bearer {sl.json()['access_token']}"}

    # Support Admin CAN view dashboard & helpdesk, CANNOT manage team or LLM keys or SEO!
    assert client.get("/api/v1/admin/dashboard", headers=sh).status_code == 200
    assert client.get("/api/v1/admin/help-desk", headers=sh).status_code == 200
    assert client.get("/api/v1/admin/team", headers=sh).status_code == 403
    assert client.put("/api/v1/admin/ai-config", headers=sh, json={"provider": "none"}).status_code == 403
    assert client.put("/api/v1/admin/voice-settings", headers=sh, json={"voice_enabled": False}).status_code == 403

    # Super Admin promotes to finance_admin -> then deletes cleanly
    assert client.put(f"/api/v1/admin/team/{sid}", headers=ah, json={"admin_role": "finance_admin"}).status_code == 200
    assert client.delete(f"/api/v1/admin/team/{sid}", headers=ah).status_code == 200

    # Super Admin cannot delete self
    my_id = client.get("/api/v1/admin/profile", headers=ah).json()["id"]
    assert client.delete(f"/api/v1/admin/team/{my_id}", headers=ah).status_code == 400


def test_user_shree_conversation_history_and_delete(client: TestClient):
    _register_and_verify(client, "conv1@example.edu", name="User One")
    _register_and_verify(client, "conv2@example.edu", name="User Two")
    u1h = {"Authorization": f"Bearer {_login_user(client, 'conv1@example.edu')}"}
    u2h = {"Authorization": f"Bearer {_login_user(client, 'conv2@example.edu')}"}

    # User 1 creates two conversations
    c1 = client.post("/api/v1/shree/chat", headers=u1h, json={"message": "Explain LOD and LOQ", "feature_context": "dilutionxpert"})
    assert c1.status_code == 200
    cid1 = c1.json()["conversation_id"]
    c2 = client.post("/api/v1/shree/chat", headers=u1h, json={"message": "Open DrugXpert"})
    assert c2.status_code == 200
    cid2 = c2.json()["conversation_id"]

    # List shows both with message_count >= 2
    lst = client.get("/api/v1/shree/conversations", headers=u1h).json()
    assert len(lst) == 2
    assert all(item["message_count"] >= 2 for item in lst)

    # User 1 can read full messages
    msgs = client.get(f"/api/v1/shree/conversations/{cid1}/messages", headers=u1h)
    assert msgs.status_code == 200 and len(msgs.json()) >= 2

    # User 2 CANNOT read or delete User 1's conversation (404 ownership isolation)
    assert client.get(f"/api/v1/shree/conversations/{cid1}/messages", headers=u2h).status_code == 404
    assert client.delete(f"/api/v1/shree/conversations/{cid1}", headers=u2h).status_code == 404

    # User 1 deletes cid1 -> gone
    assert client.delete(f"/api/v1/shree/conversations/{cid1}", headers=u1h).status_code == 200
    assert client.get(f"/api/v1/shree/conversations/{cid1}/messages", headers=u1h).status_code == 404

    # User 1 clears all remaining
    clr = client.delete("/api/v1/shree/conversations", headers=u1h)
    assert clr.status_code == 200 and clr.json()["deleted_count"] == 1
    assert client.get("/api/v1/shree/conversations", headers=u1h).json() == []


def test_review_writing_10_stage_endpoints(client: TestClient):
    _register_and_verify(client, "revauthor@example.edu", name="Review Author")
    hdr = {"Authorization": f"Bearer {_login_user(client, 'revauthor@example.edu')}"}

    # Sample illustrative papers endpoint
    samp = client.get("/api/v1/review-writing/sample-papers", headers=hdr)
    assert samp.status_code == 200 and len(samp.json()["papers"]) >= 3

    papers = samp.json()["papers"]

    # Research gaps (local structured when no LLM connected; only gaps + novelty returned)
    gaps = client.post("/api/v1/review-writing/gaps", headers=hdr, json={"title": "Drug Solubility Enhancement", "papers": papers})
    assert gaps.status_code == 200
    gdata = gaps.json()
    assert gdata["identified_gaps"] and gdata["novelty_opportunities"]
    assert "supporting_evidence" not in gdata and "conclusion" not in gdata

    # Paper-driven Table of Contents generator
    toc_res = client.post(
        "/api/v1/review-writing/toc",
        headers=hdr,
        json={
            "title": "Drug Solubility Enhancement",
            "papers": papers,
            "identified_gaps": gdata["identified_gaps"],
            "novelty_opportunities": gdata["novelty_opportunities"],
        },
    )
    assert toc_res.status_code == 200
    assert len(toc_res.json()["toc"]) >= 6

    # Manuscript scaffold
    ms = client.post(
        "/api/v1/review-writing/manuscript",
        headers=hdr,
        json={"title": "Drug Solubility Enhancement", "toc": ["1. Introduction", "2. Mechanisms"], "papers": papers},
    )
    assert ms.status_code == 200
    assert "1. Introduction" in ms.json()["manuscript"]

    # Reference formatter (all 9 styles accepted)
    for st in ("Vancouver", "APA 7th Edition", "Harvard", "ACS", "RSC", "IEEE", "Nature", "MDPI", "Custom Style"):
        rf = client.post("/api/v1/review-writing/references/format", headers=hdr, json={"papers": papers, "style": st})
        assert rf.status_code == 200 and rf.json()["count"] == len(papers)

    # Trust Audit
    ta = client.post(
        "/api/v1/review-writing/trust-audit",
        headers=hdr,
        json={
            "manuscript": "Cyclodextrin complexes improve drug solubility significantly [1].\n\nFurther clinical studies are still needed in formulation stability.",
            "papers": papers,
            "figures_count": 1,
            "tables_count": 1,
            "flowcharts_count": 0,
        },
    )
    assert ta.status_code == 200
    assert ta.json()["paragraphs_audited"] == 2
    assert len(ta.json()["rows"]) == 2

    # Real DOCX (PK zip header) & PDF exports
    dx = client.post(
        "/api/v1/review-writing/export/docx",
        headers=hdr,
        json={"title": "Test Review", "toc": ["1. Intro"], "manuscript": "## 1. Intro\nContent.", "references": ["[1] Sample"]},
    )
    assert dx.status_code == 200 and dx.content.startswith(b"PK")

    pdf = client.post(
        "/api/v1/review-writing/export/pdf",
        headers=hdr,
        json={"title": "Test Review", "toc": ["1. Intro"], "manuscript": "Sample text."},
    )
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")


def test_academic_search_keys_and_manual_pdf_upload(client: TestClient):
    atok = _login_admin(client)
    ah = {"Authorization": f"Bearer {atok}"}

    # Save academic connector keys -> encrypted & masked, NEVER plaintext
    els_key = "elsevier-secret-key-9988"
    sr = client.put(
        "/api/v1/admin/academic-search-config",
        headers=ah,
        json={"elsevier_api_key": els_key, "serpapi_key": "serp-secret-1122"},
    )
    assert sr.status_code == 200
    assert els_key not in sr.text
    assert "serp-secret-1122" not in sr.text
    assert sr.json()["config"]["elsevier_api_key_configured"] is True
    assert sr.json()["config"]["elsevier_api_key_masked"].endswith("9988")
    assert sr.json()["config"]["serpapi_key_configured"] is True

    # Clear test connector keys
    clr = client.put(
        "/api/v1/admin/academic-search-config",
        headers=ah,
        json={"clear_keys": ["elsevier_api_key", "serpapi_key"]},
    )
    assert clr.status_code == 200
    assert clr.json()["config"]["elsevier_api_key_configured"] is False
    assert clr.json()["config"]["serpapi_key_configured"] is False

    # Manual PDF upload -> builds a real PDF with ReportLab & uploads to /papers/upload-pdf
    _register_and_verify(client, "pdfupload@example.edu", name="PDF Uploader")
    hdr = {"Authorization": f"Bearer {_login_user(client, 'pdfupload@example.edu')}"}

    from app.services.export_service import build_document_pdf
    sample_pdf = build_document_pdf(
        "Pharmacosomes Delivery Systems Study",
        "Abstract: Pharmacosomes are amphiphilic lipid-drug conjugates designed to enhance solubility and bioavailability of BCS Class II drugs.",
        [{"heading": "Overview", "content": "Novel vesicular formulations improve stability and controlled release."}],
    )
    up = client.post(
        "/api/v1/review-writing/papers/upload-pdf",
        headers=hdr,
        files=[("files", ("pharmacosomes_2025.pdf", sample_pdf, "application/pdf"))],
    )
    assert up.status_code == 200
    body = up.json()
    assert body["uploaded_count"] == 1
    p = body["papers"][0]
    assert p["source"] == "Uploaded PDF"
    assert "Uploaded PDF" in p["sources_found"]
    assert p["pdf_filename"] == "pharmacosomes_2025.pdf"
    assert p["page_count"] >= 1
    assert p["is_sample"] is False


def test_source_files_extract_and_writing_studio_options(client: TestClient):
    import io
    import zipfile
    from app.api.review_writing import _build_minimal_docx
    from app.services.export_service import build_document_pdf

    _register_and_verify(client, "studio@example.edu", name="Studio Author")
    hdr = {"Authorization": f"Bearer {_login_user(client, 'studio@example.edu')}"}

    docx_bytes = _build_minimal_docx(
        "Thesis Preliminary Data",
        ["Lipid nanoparticle encapsulation efficiency observed with DOI 10.1016/j.jconrel.2024.0001."],
    )
    pdf_bytes = build_document_pdf(
        "Research Protocol Notes",
        "Curcumin solubility characterization notes.",
        [{"heading": "Methods", "content": "Dynamic light scattering particle size analysis."}],
    )
    pptx_buf = io.BytesIO()
    with zipfile.ZipFile(pptx_buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            "ppt/slides/slide1.xml",
            '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
            'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
            "<p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Targeted polymeric nanoparticles presentation slide</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>",
        )
    pptx_bytes = pptx_buf.getvalue()

    res = client.post(
        "/api/v1/review-writing/source-files/extract",
        headers=hdr,
        files=[
            ("files", ("draft.docx", docx_bytes, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")),
            ("files", ("notes.pdf", pdf_bytes, "application/pdf")),
            ("files", ("deck.pptx", pptx_bytes, "application/vnd.openxmlformats-officedocument.presentationml.presentation")),
            ("files", ("legacy.ppt", b"fake", "application/vnd.ms-powerpoint")),
        ],
    )
    assert res.status_code == 200
    body = res.json()
    assert body["uploaded_count"] == 3
    types = {f["file_type"] for f in body["files"]}
    assert types == {"DOCX", "PDF", "PPTX"}
    assert any("legacy.ppt" in e for e in body["errors"])
    combined = "\n".join(f["extracted_text"] for f in body["files"])

    # TOC honors doc_type, word_limit, page_count, source_context
    toc_r = client.post(
        "/api/v1/review-writing/toc",
        headers=hdr,
        json={
            "title": "Targeted Polymeric Nanoparticles",
            "papers": [],
            "doc_type": "thesis",
            "word_limit": 25000,
            "page_count": 80,
            "source_context": combined,
        },
    )
    assert toc_r.status_code == 200
    assert any("Chapter" in h for h in toc_r.json()["toc"])

    # Manuscript scaffold includes length metadata
    ms_r = client.post(
        "/api/v1/review-writing/manuscript",
        headers=hdr,
        json={
            "title": "Curcumin Lipid Nanoparticles",
            "toc": ["1. Introduction", "2. Methodology"],
            "papers": [],
            "doc_type": "research",
            "word_limit": 3500,
            "page_count": 10,
            "source_context": combined,
        },
    )
    assert ms_r.status_code == 200
    assert "3500" in ms_r.json()["manuscript"]

    # Trust Audit matches uploaded source_context keywords even without paper rows
    tr = client.post(
        "/api/v1/review-writing/trust-audit",
        headers=hdr,
        json={
            "manuscript": "Targeted polymeric nanoparticles lipid encapsulation efficiency dynamic light scattering particle size analysis.",
            "papers": [],
            "source_context": combined,
        },
    )
    assert tr.status_code == 200
    assert tr.json()["trace_matched_count"] >= 1

    # DiagramXpert concept endpoint
    dc = client.post(
        "/api/v1/review-writing/diagram/concept",
        headers=hdr,
        json={"title": "Nanoparticle Synthesis", "instructions": "Weigh Polymer -> Dissolve Drug -> Stable? -> Sonicate -> Final Yield"},
    )
    assert dc.status_code == 200
    assert len(dc.json()["nodes"]) >= 4


def test_referencexpert_upload_analyze_and_export(client: TestClient):
    from app.api.review_writing import _build_minimal_docx

    _register_and_verify(client, "refx@example.edu", name="Ref Author")
    hdr = {"Authorization": f"Bearer {_login_user(client, 'refx@example.edu')}"}

    docx_bytes = _build_minimal_docx(
        "Cyclodextrin Formulation Manuscript",
        [
            "Solubility enhancement reviewed previously [1].",
            "References",
            "[1] Sharma, A. (2023). Cyclodextrin nanoparticles in drug delivery. Pharmaceutics.",
            "[2] Patel, R. (2022). Host guest inclusion complexes for BCS Class II drugs. J Pharm Sci.",
        ],
    )
    res = client.post(
        "/api/v1/modules/references/analyze-file",
        headers=hdr,
        data={"style": "Vancouver", "collect_related": "false"},
        files={"file": ("manuscript.docx", docx_bytes, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["file_type"] == "DOCX"
    assert body["in_text_numeric_citations"] >= 1

    # Export Word (.docx) & PDF from ReferenceXpert table
    sample_items = [
        {"title": "Cyclodextrin nanoparticles", "authors": ["Sharma, A."], "year": 2023, "journal": "Pharmaceutics", "doi": "10.3390/test123", "verification_status": "verified_crossref"},
    ]
    dx = client.post("/api/v1/modules/references/export", headers=hdr, json={"title": "My Refs", "style": "Vancouver", "format": "docx", "items": sample_items})
    assert dx.status_code == 200 and dx.content.startswith(b"PK")

    pf = client.post("/api/v1/modules/references/export", headers=hdr, json={"title": "My Refs", "style": "Vancouver", "format": "pdf", "items": sample_items})
    assert pf.status_code == 200 and pf.content.startswith(b"%PDF")

    # Legacy .doc rejected honestly
    bad = client.post(
        "/api/v1/modules/references/analyze-file",
        headers=hdr,
        files={"file": ("old.doc", b"fake", "application/msword")},
    )
    assert bad.status_code == 400


def test_auto_cite_manuscript_and_docx_table_export(client: TestClient, monkeypatch):
    import io
    import zipfile
    import app.api.modules as mod_api
    from app.api.review_writing import _build_minimal_docx

    async def fake_openalex(client_obj, query, limit, api_key=""):
        return ([{
            "title": "Cyclodextrin Nanoparticles for Solubility Enhancement of Curcumin",
            "authors": ["Sharma, Ananya", "Patel, Rohan"],
            "year": 2024,
            "journal": "International Journal of Pharmaceutics",
            "publisher": "Elsevier",
            "doi": "10.1016/j.ijpharm.2024.999001",
            "url": "https://doi.org/10.1016/j.ijpharm.2024.999001",
            "source": "OpenAlex",
            "abstract": "Cyclodextrin inclusion complexes markedly improve aqueous solubility and dissolution of poorly soluble curcumin.",
        }], None)

    async def fake_empty(*args, **kwargs):
        return ([], None)

    monkeypatch.setattr(mod_api, "_search_openalex", fake_openalex)
    monkeypatch.setattr(mod_api, "_search_europepmc", fake_empty)
    monkeypatch.setattr(mod_api, "_search_pubmed", fake_empty)
    monkeypatch.setattr(mod_api, "_search_crossref", fake_empty)
    monkeypatch.setattr(mod_api, "_search_scopus", fake_empty)
    monkeypatch.setattr(mod_api, "_search_sciencedirect", fake_empty)
    monkeypatch.setattr(mod_api, "_search_wos", fake_empty)
    monkeypatch.setattr(mod_api, "_search_google_scholar_serpapi", fake_empty)

    _register_and_verify(client, "autocite@example.edu", name="Cite Author")
    hdr = {"Authorization": f"Bearer {_login_user(client, 'autocite@example.edu')}"}

    docx_in = _build_minimal_docx(
        "Cyclodextrin Formulations for Curcumin Solubility",
        [
            "Curcumin displays poor aqueous solubility which limits oral bioavailability; cyclodextrin inclusion complexes enhance dissolution behavior in pharmaceutical formulations.",
            "Optimizing nanoparticle preparation parameters supports stable cyclodextrin curcumin delivery systems.",
        ],
    )

    res = client.post(
        "/api/v1/modules/references/auto-cite-manuscript",
        headers=hdr,
        data={"style": "Vancouver", "max_papers": "10"},
        files={"file": ("curcumin_ms.docx", docx_in, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["cited_count"] >= 1
    assert "[1]" in body["cited_manuscript"]
    tbl = body["cited_references_table"]
    assert tbl[0]["doi"] == "10.1016/j.ijpharm.2024.999001"
    assert tbl[0]["journal_publisher"] == "International Journal of Pharmaceutics / Elsevier"
    assert tbl[0]["year"] == 2024
    assert tbl[0]["download_link"].startswith("https://doi.org/")

    # APA author-year check
    res_apa = client.post(
        "/api/v1/modules/references/auto-cite-manuscript",
        headers=hdr,
        data={"style": "APA 7th Edition", "max_papers": "10"},
        files={"file": ("curcumin_ms.docx", docx_in, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
    )
    assert res_apa.status_code == 200
    assert "(Sharma & Patel, 2024)" in res_apa.json()["cited_manuscript"]

    # Export real .docx containing bordered Word table (<w:tbl>)
    dx = client.post(
        "/api/v1/modules/references/export-cited-docx",
        headers=hdr,
        json={
            "title": body["detected_title"],
            "style": "Vancouver",
            "cited_manuscript": body["cited_manuscript"],
            "cited_table": tbl,
        },
    )
    assert dx.status_code == 200 and dx.content.startswith(b"PK")
    with zipfile.ZipFile(io.BytesIO(dx.content)) as zf:
        xml = zf.read("word/document.xml").decode("utf-8")
        assert "<w:tbl>" in xml
        assert "Journal / Publisher" in xml
        assert "Download Link" in xml
        assert "10.1016/j.ijpharm.2024.999001" in xml


def test_ai_plag_dual_file_reports_and_pdfs(client: TestClient):
    from app.api.review_writing import _build_minimal_docx

    _register_and_verify(client, "aiplag@example.edu", name="Plag Author")
    hdr = {"Authorization": f"Bearer {_login_user(client, 'aiplag@example.edu')}"}

    docx_in = _build_minimal_docx(
        "Targeted Drug Delivery Manuscript",
        [
            "Furthermore, nanoparticle encapsulation plays a crucial role in modern drug delivery. It is worth noting that this multifaceted holistic approach demonstrates remarkable potential.",
            "Cyclodextrin complexes significantly increase aqueous solubility and oral bioavailability of poorly water soluble drugs in preclinical models.",
            "Cyclodextrin complexes significantly increase aqueous solubility and oral bioavailability of poorly water soluble drugs in preclinical models.",
            "References",
            "[1] Sample Reference (2024).",
        ],
    )

    res = client.post(
        "/api/v1/modules/ai-plag/analyze-file",
        headers=hdr,
        data={
            "check_open_web": "false",
            "exclude_quotes": "true",
            "exclude_bibliography": "true",
            "comparison_source_label": "Known Journal Excerpt",
            "comparison_source_text": "Cyclodextrin complexes significantly increase aqueous solubility and oral bioavailability of poorly water soluble drugs in preclinical models.",
        },
        files={"file": ("manuscript.docx", docx_in, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["excluded_bibliography_paragraphs"] >= 1

    ai_rep = body["ai_report"]
    assert ai_rep["total_sentences"] >= 3
    assert ai_rep["metrics"]["ai_phrase_hits"] >= 3
    assert ai_rep["flagged_sentences_count"] >= 1
    assert len(ai_rep["paragraphs"]) >= 2

    plag_rep = body["plag_report"]
    assert plag_rep["overall_similarity_pct"] > 0
    assert plag_rep["internal_duplicate_count"] >= 1
    assert len(plag_rep["matched_sources"]) == 1
    assert plag_rep["matched_sources"][0]["label"] == "Known Journal Excerpt"
    assert any(s["match_type"] == "Exact phrase match" for s in plag_rep["sentences"])
    assert any(s["match_type"] == "Internal duplicate" for s in plag_rep["sentences"])

    # Separate downloadable AI Report PDF & Plagiarism Report PDF
    ai_pdf = client.post(
        "/api/v1/modules/ai-plag/export-ai-pdf",
        headers=hdr,
        json={"filename": "manuscript.docx", "report": ai_rep},
    )
    assert ai_pdf.status_code == 200 and ai_pdf.content.startswith(b"%PDF")

    plag_pdf = client.post(
        "/api/v1/modules/ai-plag/export-plag-pdf",
        headers=hdr,
        json={"filename": "manuscript.docx", "report": plag_rep},
    )
    assert plag_pdf.status_code == 200 and plag_pdf.content.startswith(b"%PDF")

    # Legacy binary .doc rejected honestly
    bad = client.post(
        "/api/v1/modules/ai-plag/analyze-file",
        headers=hdr,
        files={"file": ("old.doc", b"fake", "application/msword")},
    )
    assert bad.status_code == 400


def test_paper_setting_journal_formatter_and_trust_report(client: TestClient):
    import io
    import zipfile
    from app.api.review_writing import _build_minimal_docx
    from app.services.export_service import build_document_pdf

    _register_and_verify(client, "pset@example.edu", name="Formatter Author")
    hdr = {"Authorization": f"Bearer {_login_user(client, 'pset@example.edu')}"}

    ms_docx = _build_minimal_docx(
        "Solid Lipid Nanoparticles Review",
        [
            "Abstract",
            "This brief abstract summarizes solid lipid nanoparticles for enhanced oral bioavailability.",
            "Introduction",
            "Poor solubility limits therapeutic performance of BCS Class II compounds.",
            "Conclusion",
            "Further clinical translation studies remain essential.",
        ],
    )
    gl_pdf = build_document_pdf(
        "Journal of Pharmaceutical Sciences — Author Guidelines",
        "Official formatting specification for submissions",
        [
            {
                "heading": "Manuscript Formatting",
                "content": (
                    "Use Arial 11 pt font throughout the manuscript with double spacing and margins of 1 inch on A4 paper. "
                    "Body text should be justified. Include page numbers and continuous line numbers for peer review."
                ),
            },
            {
                "heading": "Structure & Limits",
                "content": (
                    "Abstract must not exceed 200 words. Provide 4 to 6 keywords. Required sections include Abstract, "
                    "Introduction, Materials and Methods, Results, Discussion, Conclusion, Data Availability, Conflict of Interest, and References. "
                    "Use Vancouver citation style. Submit figures at 300 dpi."
                ),
            },
        ],
    )

    res = client.post(
        "/api/v1/paper-setting/format",
        headers=hdr,
        files={
            "manuscript_file": ("my_paper.docx", ms_docx, "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
            "guidelines_file": ("journal_guidelines.pdf", gl_pdf, "application/pdf"),
        },
    )
    assert res.status_code == 200
    body = res.json()
    gs = body["guideline_summary"]
    assert gs["pages_read"] == gs["total_pages"] and gs["coverage_pct"] == 100.0
    st = body["applied_settings"]
    assert st["font_family"] == "Arial"
    assert st["font_size_pt"] == 11.0
    assert st["line_spacing"] == "double"
    assert st["page_size"] == "A4"
    assert st["alignment"] == "Justified"
    assert st["page_numbers"] is True
    assert st["line_numbers"] is True
    assert "Data Availability" in st["missing_sections_added"]
    assert body["trust_report"]["total_guidelines"] >= 10

    # Export formatted Word (.docx) and verify real OOXML tags written!
    dx = client.post(
        "/api/v1/paper-setting/export-docx",
        headers=hdr,
        json={
            "title": body["manuscript_summary"]["detected_title"],
            "formatted_paragraphs": body["formatted_paragraphs"],
            "applied_settings": st,
        },
    )
    assert dx.status_code == 200 and dx.content.startswith(b"PK")
    with zipfile.ZipFile(io.BytesIO(dx.content)) as zf:
        xml = zf.read("word/document.xml").decode("utf-8")
        assert 'w:ascii="Arial"' in xml
        assert 'w:val="22"' in xml
        assert 'w:line="480"' in xml
        assert "w:lnNumType" in xml
        assert "word/footer1.xml" in zf.namelist()
        assert "Data Availability" in xml

    # Export Trust Report PDF & DOCX
    tpdf = client.post(
        "/api/v1/paper-setting/export-trust-pdf",
        headers=hdr,
        json={
            "manuscript_filename": "my_paper.docx",
            "guidelines_filename": "journal_guidelines.pdf",
            "guideline_summary": gs,
            "trust_report": body["trust_report"],
        },
    )
    assert tpdf.status_code == 200 and tpdf.content.startswith(b"%PDF")

    tdocx = client.post(
        "/api/v1/paper-setting/export-trust-docx",
        headers=hdr,
        json={
            "manuscript_filename": "my_paper.docx",
            "guidelines_filename": "journal_guidelines.pdf",
            "guideline_summary": gs,
            "trust_report": body["trust_report"],
        },
    )
    assert tdocx.status_code == 200 and tdocx.content.startswith(b"PK")
    with zipfile.ZipFile(io.BytesIO(tdocx.content)) as zf:
        assert "<w:tbl>" in zf.read("word/document.xml").decode("utf-8")


def test_diagram_image_config_and_generation(client: TestClient, monkeypatch):
    import app.api.review_writing as rw_api

    atok = _login_admin(client)
    ah = {"Authorization": f"Bearer {atok}"}

    # Default free provider ready out of the box
    _register_and_verify(client, "imguser@example.edu", name="Image User")
    uh = {"Authorization": f"Bearer {_login_user(client, 'imguser@example.edu')}"}

    st = client.get("/api/v1/review-writing/diagram/image-status", headers=uh)
    assert st.status_code == 200 and st.json()["provider"] == "pollinations_free" and st.json()["ready"] is True

    # Admin encrypted image key update -> NEVER returned plaintext
    img_key = "hf_secret_token_test_1234"
    upd = client.put(
        "/api/v1/admin/image-config",
        headers=ah,
        json={"provider": "huggingface", "model": "black-forest-labs/FLUX.1-schnell", "api_key": img_key},
    )
    assert upd.status_code == 200 and img_key not in upd.text
    assert upd.json()["config"]["api_key_masked"].endswith("1234")

    # Reset back to free Pollinations Flux
    client.put("/api/v1/admin/image-config", headers=ah, json={"provider": "pollinations_free", "model": "flux", "clear_api_key": True})

    # Mock outbound HTTP image bytes for offline pytest verification
    class FakeResp:
        status_code = 200
        headers = {"content-type": "image/jpeg"}
        content = b"\xff\xd8\xff\xe0" + b"0" * 1500
        def raise_for_status(self):
            pass

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass
        async def __aenter__(self):
            return self
        async def __aexit__(self, *args):
            pass
        async def get(self, *args, **kwargs):
            return FakeResp()

    monkeypatch.setattr(rw_api.httpx, "AsyncClient", FakeAsyncClient)

    gen = client.post(
        "/api/v1/review-writing/diagram/generate-image",
        headers=uh,
        json={
            "title": "Lipid Nanoparticle",
            "prompt": "Cross-section of spherical solid lipid nanoparticle encapsulating hydrophobic drug.",
            "diagram_style": "Molecular / Nanocarrier",
            "background": "White journal background",
            "aspect_ratio": "16:9",
        },
    )
    assert gen.status_code == 200
    g = gen.json()
    assert g["mime_type"] == "image/jpeg"
    assert g["provider"] == "pollinations_free"
    assert len(g["image_base64"]) > 100


def test_paper_reading_rag_docx_pdf_and_chat(client: TestClient):
    from app.api.review_writing import _build_minimal_docx
    from app.services.export_service import build_document_pdf

    _register_and_verify(client, "raguser1@example.edu", name="RAG Owner")
    _register_and_verify(client, "raguser2@example.edu", name="RAG Stranger")
    hdr1 = {"Authorization": f"Bearer {_login_user(client, 'raguser1@example.edu')}"}
    hdr2 = {"Authorization": f"Bearer {_login_user(client, 'raguser2@example.edu')}"}

    # Legacy .doc rejected with 400
    bad = client.post(
        "/api/v1/modules/paper-reading/upload",
        headers=hdr1,
        files={"file": ("legacy.doc", b"fake", "application/msword")},
    )
    assert bad.status_code == 400

    # Upload real DOCX
    docx_bytes = _build_minimal_docx(
        "Curcumin Lipid Nanoparticles Evaluation",
        [
            "Introduction",
            "Curcumin encapsulation efficiency reached 92.4% using glyceryl monostearate lipid nanoparticles prepared via hot homogenization.",
            "Limitations",
            "Long-term stability beyond 6 months under tropical humidity requires additional evaluation.",
        ],
    )
    up_docx = client.post(
        "/api/v1/modules/paper-reading/upload",
        headers=hdr1,
        files={"file": ("curcumin_rag.docx", docx_bytes, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
    )
    assert up_docx.status_code == 201
    d_docx = up_docx.json()
    assert d_docx["doc_type"] == "docx"
    assert "chunks" not in d_docx["analysis"]
    assert d_docx["analysis"]["chunk_count"] >= 1

    # Upload real PDF
    pdf_bytes = build_document_pdf(
        "Paracetamol UV Spectroscopy Validation",
        "Analytical method validation report",
        [
            {"heading": "Results", "content": "Absorbance linearity at 243 nm produced R2 of 0.9992 over 2 to 10 ug/mL."},
            {"heading": "Conclusion", "content": "The spectrophotometric method is simple, accurate, and reproducible."},
        ],
    )
    up_pdf = client.post(
        "/api/v1/modules/paper-reading/upload",
        headers=hdr1,
        files={"file": ("paracetamol_uv.pdf", pdf_bytes, "application/pdf")},
    )
    assert up_pdf.status_code == 201
    d_pdf = up_pdf.json()
    pdf_id = d_pdf["id"]
    assert d_pdf["doc_type"] == "pdf"
    assert d_pdf["analysis"]["page_count"] >= 1

    # List saved RAG documents
    listing = client.get("/api/v1/modules/paper-reading/documents", headers=hdr1)
    assert listing.status_code == 200
    assert len(listing.json()) >= 2

    # Get single document details
    detail = client.get(f"/api/v1/modules/paper-reading/{pdf_id}", headers=hdr1)
    assert detail.status_code == 200
    assert detail.json()["original_filename"] == "paracetamol_uv.pdf"

    # Stream original PDF file inline
    file_resp = client.get(f"/api/v1/modules/paper-reading/{pdf_id}/file", headers=hdr1)
    assert file_resp.status_code == 200
    assert file_resp.content.startswith(b"%PDF")

    # RAG chat grounded with citations
    chat = client.post(
        f"/api/v1/modules/paper-reading/{pdf_id}/chat",
        headers=hdr1,
        json={"question": "What wavelength and R2 linearity were reported?", "history": []},
    )
    assert chat.status_code == 200
    cb = chat.json()
    assert cb["mode"] in {"rag_extractive", "rag_llm"}
    assert len(cb["citations"]) >= 1
    assert cb["citations"][0]["page_no"] >= 1
    assert "243" in cb["answer"] or "243" in cb["citations"][0]["excerpt"]

    # Cross-user ownership isolation -> 404
    assert client.get(f"/api/v1/modules/paper-reading/{pdf_id}", headers=hdr2).status_code == 404
    assert client.get(f"/api/v1/modules/paper-reading/{pdf_id}/file", headers=hdr2).status_code == 404
    assert client.post(
        f"/api/v1/modules/paper-reading/{pdf_id}/chat",
        headers=hdr2,
        json={"question": "leak?", "history": []},
    ).status_code == 404


def test_dilutionxpert_import_uv_file(client: TestClient):
    from app.services.export_service import build_document_pdf

    _register_and_verify(client, "diluv@example.edu", name="UV Analyst")
    hdr = {"Authorization": f"Bearer {_login_user(client, 'diluv@example.edu')}"}

    csv_bytes = (
        "Concentration,Abs 1,Abs 2,Abs 3\n"
        "2,0.112,0.114,0.111\n"
        "4,0.214,0.216,0.212\n"
        "6,0.318,0.320,0.317\n"
    ).encode("utf-8")
    r_csv = client.post(
        "/api/v1/dilutionxpert/import-uv-file",
        headers=hdr,
        files={"file": ("uv_data.csv", csv_bytes, "text/csv")},
    )
    assert r_csv.status_code == 200
    cb = r_csv.json()
    assert cb["count"] == 3
    assert cb["rows"][0]["concentration"] == 2.0
    assert len(cb["rows"][0]["readings"]) == 3

    pdf_bytes = build_document_pdf(
        "UV Absorbance Report",
        "Instrument printout",
        [
            {
                "heading": "Calibration Data",
                "content": "2 0.110 0.112 0.111\n4 0.215 0.218 0.216\n6 0.320 0.322 0.319",
            }
        ],
    )
    r_pdf = client.post(
        "/api/v1/dilutionxpert/import-uv-file",
        headers=hdr,
        files={"file": ("uv_report.pdf", pdf_bytes, "application/pdf")},
    )
    assert r_pdf.status_code == 200
    pb = r_pdf.json()
    assert pb["count"] >= 2
    assert len(pb["rows"][0]["readings"]) >= 2


def test_drugxpert_drugs_ranking_combined_solubility_and_admin_crud(client: TestClient):
    _register_and_verify(client, "dxuser@example.edu", name="DrugXpert Scientist")
    uh = {"Authorization": f"Bearer {_login_user(client, 'dxuser@example.edu')}"}
    ah = {"Authorization": f"Bearer {_login_admin(client)}"}

    # Public seeded datasets from index.html & combined-solubility.html
    drugs = client.get("/api/v1/drugxpert/drugs").json()
    assert any(d["name"] == "Deflazacort" for d in drugs)
    def_id = next(d["id"] for d in drugs if d["name"] == "Deflazacort")

    polys = client.get("/api/v1/drugxpert/polymers").json()
    assert any(p["name"] == "PVP K30" for p in polys)
    assert any(p["name"] == "Soluplus" for p in polys)
    pvp_id = next(p["id"] for p in polys if p["name"] == "PVP K30")

    mats = client.get("/api/v1/drugxpert/solubility-materials").json()
    assert len(mats) >= 3

    # Drug-Polymer exact Ra calculation: Deflazacort (18.2, 7.1, 9.6) vs PVP K30 (17.8, 12.2, 10.8)
    expected_ra = math.sqrt(4 * (18.2 - 17.8) ** 2 + (7.1 - 12.2) ** 2 + (9.6 - 10.8) ** 2)
    dp_calc = client.post(
        "/api/v1/drugxpert/drug-polymer/calculate",
        headers=uh,
        json={"drug_id": def_id, "polymer_id": pvp_id},
    )
    assert dp_calc.status_code == 200
    assert math.isclose(dp_calc.json()["ra"], expected_ra, rel_tol=1e-4)

    # Ranking sorted ascending by Ra
    dp_rank = client.get(f"/api/v1/drugxpert/drug-polymer/rank/{def_id}", headers=uh)
    assert dp_rank.status_code == 200
    ras = [r["ra"] for r in dp_rank.json()["ranked_polymers"]]
    assert ras == sorted(ras) and len(ras) >= 15

    # Combined Solubility Predictor exact math (2 DB materials, 1:2 ratio)
    m0 = mats[0]
    m1 = mats[1]
    comb = client.post(
        "/api/v1/drugxpert/combined-solubility",
        headers=uh,
        json={"materials": [{"material_id": m0["id"]}, {"material_id": m1["id"]}], "ratios": [1, 2]},
    )
    assert comb.status_code == 200
    cb = comb.json()
    ls0 = 0.16 - 1.5 * m0["log_p"] - 0.01 * (m0["mw"] - 40) + 0.066 * m0["rotatable_bonds"] + 0.066 * m0["aromatic_proportion"]
    ls1 = 0.16 - 1.5 * m1["log_p"] - 0.01 * (m1["mw"] - 40) + 0.066 * m1["rotatable_bonds"] + 0.066 * m1["aromatic_proportion"]
    exp_mix = (1 / 3) * ls0 + (2 / 3) * ls1
    assert math.isclose(cb["combined_log_s"], exp_mix, rel_tol=1e-5, abs_tol=1e-5)
    assert math.isclose(cb["combined_solubility_mol_l"], 10 ** exp_mix, rel_tol=1e-5)

    # 3-material custom descriptor entry
    comb3 = client.post(
        "/api/v1/drugxpert/combined-solubility",
        headers=uh,
        json={
            "materials": [
                {"name": "Mat1", "log_p": 2.0, "mw": 250, "aromatic_proportion": 0.3, "rotatable_bonds": 2},
                {"name": "Mat2", "log_p": 1.0, "mw": 400, "aromatic_proportion": 0.1, "rotatable_bonds": 5},
                {"name": "Mat3", "log_p": 3.0, "mw": 350, "aromatic_proportion": 0.5, "rotatable_bonds": 4},
            ],
            "ratios": [1, 2, 1],
        },
    )
    assert comb3.status_code == 200 and comb3.json()["material_count"] == 3

    # Admin RBAC & CRUD
    assert client.post(
        "/api/v1/drugxpert/admin/drugs",
        headers=uh,
        json={"name": "BlockedDrug", "delta_d": 17, "delta_p": 6, "delta_h": 8},
    ).status_code in (401, 403)

    add_d = client.post(
        "/api/v1/drugxpert/admin/drugs",
        headers=ah,
        json={"name": "Ibuprofen Test", "delta_d": 17.5, "delta_p": 6.8, "delta_h": 9.2},
    )
    assert add_d.status_code == 201
    did = add_d.json()["id"]
    assert client.delete(f"/api/v1/drugxpert/admin/drugs/{did}", headers=ah).status_code == 200

    add_m = client.post(
        "/api/v1/drugxpert/admin/solubility-materials",
        headers=ah,
        json={"name": "Test Excipient X", "log_p": 1.5, "mw": 500, "aromatic_proportion": 0.2, "rotatable_bonds": 6},
    )
    assert add_m.status_code == 201
    mid = add_m.json()["id"]
    assert client.delete(f"/api/v1/drugxpert/admin/solubility-materials/{mid}", headers=ah).status_code == 200


def test_cloudflare_workers_ai_image_provider(client: TestClient, monkeypatch):
    import base64
    import app.api.review_writing as rw_api

    rate_limiter.reset()
    ah = {"Authorization": f"Bearer {_login_admin(client)}"}
    _register_and_verify(client, "cfimg@example.edu", name="CF User")
    uh = {"Authorization": f"Bearer {_login_user(client, 'cfimg@example.edu')}"}

    cf_tok = "cf_workers_ai_secret_token_9876"
    cf_acc = "0123456789abcdef0123456789abcdef"

    # Global API Key (cfk_...) must be rejected clearly before saving
    bad_global = client.put(
        "/api/v1/admin/image-config",
        headers=ah,
        json={"provider": "cloudflare", "model": "@cf/black-forest-labs/flux-1-schnell", "account_id": cf_acc, "api_key": "cfk_fakeglobalkey12345678901234567890"},
    )
    assert bad_global.status_code == 400
    assert "Global API Key" in bad_global.json()["detail"]

    upd = client.put(
        "/api/v1/admin/image-config",
        headers=ah,
        json={
            "provider": "cloudflare",
            "model": "@cf/black-forest-labs/flux-1-schnell",
            "account_id": cf_acc,
            "api_key": cf_tok,
        },
    )
    assert upd.status_code == 200
    assert cf_tok not in upd.text
    assert upd.json()["config"]["account_id"] == cf_acc
    assert upd.json()["config"]["api_key_masked"].endswith("9876")

    st = client.get("/api/v1/review-writing/diagram/image-status", headers=uh)
    assert st.status_code == 200
    sb = st.json()
    assert sb["provider"] == "cloudflare"
    assert sb["ready"] is True
    assert sb["model"] == "@cf/black-forest-labs/flux-1-schnell"

    raw_jpeg = b"\xff\xd8\xff\xe0" + b"X" * 1200
    captured = {}

    class FakeResp:
        status_code = 200
        headers = {"content-type": "application/json"}

        def raise_for_status(self):
            pass

        def json(self):
            return {"success": True, "result": {"image": base64.b64encode(raw_jpeg).decode("ascii")}}

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

        async def post(self, url, headers=None, json=None):
            captured["url"] = url
            captured["auth"] = (headers or {}).get("Authorization")
            captured["payload"] = json
            return FakeResp()

    monkeypatch.setattr(rw_api.httpx, "AsyncClient", FakeAsyncClient)

    gen = client.post(
        "/api/v1/review-writing/diagram/generate-image",
        headers=uh,
        json={
            "title": "Solid Lipid Nanoparticle",
            "prompt": "Cross-section of spherical SLN encapsulating curcumin.",
            "diagram_style": "Molecular / Nanocarrier",
            "background": "White journal background",
            "aspect_ratio": "16:9",
        },
    )
    assert gen.status_code == 200
    gb = gen.json()
    assert gb["provider"] == "cloudflare"
    assert gb["mime_type"] == "image/jpeg"
    assert base64.b64decode(gb["image_base64"]) == raw_jpeg
    assert captured["url"].endswith(f"/accounts/{cf_acc}/ai/run/@cf/black-forest-labs/flux-1-schnell")
    assert captured["auth"] == f"Bearer {cf_tok}"
    assert captured["payload"]["steps"] == 4

    # Reset back to pollinations_free so default state remains untouched
    client.put("/api/v1/admin/image-config", headers=ah, json={"provider": "pollinations_free", "model": "", "account_id": "", "clear_api_key": True})


def test_admin_module_access_daily_limit_disable_and_developers(client: TestClient):
    rate_limiter.reset()
    ah = {"Authorization": f"Bearer {_login_admin(client)}"}
    _register_and_verify(client, "limituser@example.edu", name="Quota Researcher")
    uh = {"Authorization": f"Bearer {_login_user(client, 'limituser@example.edu')}"}

    # 1. Seeded developer profiles include Prof. (Dr.) Ashish Baldi & Anmol Rajan
    devs = client.get("/api/v1/public/developers").json()
    names = [d["name"] for d in devs]
    assert "Prof. (Dr.) Ashish Baldi" in names
    assert "Anmol Rajan" in names

    # Admin can add, edit, and delete developer profiles
    add_dev = client.post(
        "/api/v1/admin/developers",
        headers=ah,
        json={"name": "Dr. Test Collaborator", "role_title": "Advisor", "software_developed": "ScienceXpert.AI", "bio": "Testing CRUD"},
    )
    assert add_dev.status_code == 201
    new_dev_id = add_dev.json()["id"]
    assert client.put(
        f"/api/v1/admin/developers/{new_dev_id}",
        headers=ah,
        json={"name": "Dr. Test Collaborator Jr", "role_title": "Senior Advisor", "software_developed": "ScienceXpert.AI", "bio": "Updated"},
    ).status_code == 200
    assert client.delete(f"/api/v1/admin/developers/{new_dev_id}", headers=ah).status_code == 200

    # Find DilutionXpert feature id
    feats = client.get("/api/v1/public/features").json()
    dx = next(f for f in feats if f["slug"] == "dilutionxpert")
    dx_id = dx["id"]

    # Turn global subscription enforcement ON
    assert client.put("/api/v1/admin/subscriptions/toggle", headers=ah, json={"enabled": True, "message": "Sub required"}).status_code == 200

    # 2. Protected module -> 402 without subscription
    assert client.post("/api/v1/dilutionxpert/stock-dilution", headers=uh, json={"initial_conc": 1000, "final_conc": 20, "final_vol": 50}).status_code == 402
    assert client.get("/api/v1/modules/access-status/dilutionxpert", headers=uh).json()["reason"] == "subscription"

    # 3. Admin sets DilutionXpert FREE + daily_limit=2
    upd = client.put(f"/api/v1/admin/features/{dx_id}", headers=ah, json={"is_protected": False, "is_enabled": True, "daily_limit": 2})
    assert upd.status_code == 200
    assert upd.json()["is_protected"] is False
    assert upd.json()["daily_limit"] == 2

    # First 2 calls succeed even without subscription
    assert client.post("/api/v1/dilutionxpert/stock-dilution", headers=uh, json={"initial_conc": 1000, "final_conc": 20, "final_vol": 50}).status_code == 200
    assert client.post("/api/v1/dilutionxpert/stock-dilution", headers=uh, json={"initial_conc": 500, "final_conc": 10, "final_vol": 25}).status_code == 200

    # 3rd call hits daily limit -> 429
    r3 = client.post("/api/v1/dilutionxpert/stock-dilution", headers=uh, json={"initial_conc": 100, "final_conc": 10, "final_vol": 10})
    assert r3.status_code == 429
    assert "Daily usage limit" in r3.json()["detail"]

    st_lim = client.get("/api/v1/modules/access-status/dilutionxpert", headers=uh).json()
    assert st_lim["has_access"] is False and st_lim["reason"] == "daily_limit" and st_lim["used_today"] == 2

    summary = client.get("/api/v1/admin/usage/daily-summary", headers=ah).json()
    assert summary["by_slug"].get("dilutionxpert", 0) >= 2

    # 4. Admin disables DilutionXpert -> 503
    client.put(f"/api/v1/admin/features/{dx_id}", headers=ah, json={"is_enabled": False})
    r_dis = client.post("/api/v1/dilutionxpert/stock-dilution", headers=uh, json={"initial_conc": 1000, "final_conc": 20, "final_vol": 50})
    assert r_dis.status_code == 503
    assert client.get("/api/v1/modules/access-status/dilutionxpert", headers=uh).json()["reason"] == "disabled"

    # Restore clean defaults
    client.put(f"/api/v1/admin/features/{dx_id}", headers=ah, json={"is_enabled": True, "is_protected": True, "daily_limit": 0})
    client.put("/api/v1/admin/subscriptions/toggle", headers=ah, json={"enabled": False, "message": "Upgrade to unlock."})


def test_kroki_diagram_render_and_ai_draft(client: TestClient, monkeypatch):
    import base64
    import app.api.review_writing as rw_api

    rate_limiter.reset()
    _register_and_verify(client, "kroki@example.edu", name="Diagram Author")
    uh = {"Authorization": f"Bearer {_login_user(client, 'kroki@example.edu')}"}

    # Engines list
    eng = client.get("/api/v1/review-writing/diagram/kroki-engines", headers=uh)
    assert eng.status_code == 200
    assert any(e["id"] == "mermaid" for e in eng.json()["engines"])

    # Invalid engine rejected cleanly
    assert client.post(
        "/api/v1/review-writing/diagram/kroki-render",
        headers=uh,
        json={"diagram_type": "invalid_engine", "source": "a->b", "output_format": "svg"},
    ).status_code == 400

    # Mock outbound Kroki POST for offline pytest
    fake_svg = b"<svg xmlns='http://www.w3.org/2000/svg'><rect width='10' height='10'/></svg>"

    class FakeResp:
        status_code = 200
        content = fake_svg
        text = fake_svg.decode("utf-8")

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

        async def post(self, url, content=None, headers=None):
            assert url.endswith("/mermaid/svg")
            return FakeResp()

    monkeypatch.setattr(rw_api.httpx, "AsyncClient", FakeAsyncClient)

    rr = client.post(
        "/api/v1/review-writing/diagram/kroki-render",
        headers=uh,
        json={"diagram_type": "mermaid", "source": "graph LR; A-->B;", "output_format": "svg"},
    )
    assert rr.status_code == 200
    rb = rr.json()
    assert rb["mime_type"] == "image/svg+xml"
    assert base64.b64decode(rb["base64"]) == fake_svg

    # AI draft falls back honestly to starter template when no LLM key configured
    dr = client.post(
        "/api/v1/review-writing/diagram/kroki-ai-draft",
        headers=uh,
        json={"title": "SLN Workflow", "prompt": "Solid lipid nanoparticle preparation", "diagram_type": "mermaid"},
    )
    assert dr.status_code == 200
    assert dr.json()["diagram_type"] == "mermaid"
    assert len(dr.json()["source"]) > 10
