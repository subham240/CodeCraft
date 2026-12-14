from __future__ import annotations

from pathlib import Path
import pytest

from app.utils.path_security import safe_join_repo_path
from app.utils.secret_filter import (
    is_excluded_dir,
    is_lock_or_bulk_data_file,
    is_sensitive_or_binary_file,
    redact_inline_secrets,
)
from app.utils.url_validator import validate_github_url


def test_github_url_validator_valid_and_invalid():
    parsed = validate_github_url("https://github.com/tiangolo/fastapi.git")
    assert parsed.owner == "tiangolo"
    assert parsed.repo == "fastapi"
    assert parsed.normalized_url == "https://github.com/tiangolo/fastapi"

    bad_urls = [
        "http://github.com/tiangolo/fastapi",
        "https://127.0.0.1/owner/repo",
        "https://localhost/owner/repo",
        "https://evil.com/owner/repo",
        "https://github.com/owner/repo;rm -rf /",
        "https://user:pass@github.com/owner/repo",
        "https://github.com/owner/repo?foo=bar",
        "https://github.com/owner",
    ]
    for bad in bad_urls:
        with pytest.raises(ValueError):
            validate_github_url(bad)


def test_path_traversal_blocked(tmp_path: Path):
    repo_root = tmp_path / "repo"
    repo_root.mkdir()
    (repo_root / "src").mkdir()
    (repo_root / "src" / "main.py").write_text("print('hi')", encoding="utf-8")

    ok = safe_join_repo_path(repo_root, "src/main.py")
    assert ok.name == "main.py"

    for bad in ["../secret.txt", "src/../../etc/passwd", "C:\\Windows\\win.ini", "src/a\x00b.py"]:
        with pytest.raises(ValueError):
            safe_join_repo_path(repo_root, bad)


def test_secret_and_directory_filters():
    assert is_excluded_dir(".git") is True
    assert is_excluded_dir("node_modules") is True
    assert is_excluded_dir(".venv") is True
    assert is_excluded_dir("src") is False

    assert is_sensitive_or_binary_file(Path(".env")) is True
    assert is_sensitive_or_binary_file(Path(".env.production")) is True
    assert is_sensitive_or_binary_file(Path(".env.example")) is False
    assert is_sensitive_or_binary_file(Path("private.pem")) is True
    assert is_sensitive_or_binary_file(Path("logo.png")) is True
    assert is_sensitive_or_binary_file(Path("lstm.pt")) is True
    assert is_sensitive_or_binary_file(Path("xgboost.joblib")) is True
    assert is_sensitive_or_binary_file(Path("app.py")) is False

    assert is_lock_or_bulk_data_file(Path("package-lock.json"), 1024) is True
    assert is_lock_or_bulk_data_file(Path("mouse_movement_samples.json"), 350_000) is True
    assert is_lock_or_bulk_data_file(Path("package.json"), 1500) is False

    redacted = redact_inline_secrets("key = 'nvapi-abcdef1234567890abcdef'")
    assert "nvapi-" not in redacted
    assert "[REDACTED_NVIDIA_KEY]" in redacted


def test_auth_register_login_logout_and_reset(client):
    tc, _Session, _repos_dir = client

    reg = tc.post(
        "/api/auth/register",
        json={"full_name": "Alex Tester", "email": "alex@codecraft.dev", "password": "StrongPass!123"},
    )
    assert reg.status_code == 201
    token = reg.json()["access_token"]

    me = tc.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["email"] == "alex@codecraft.dev"

    # Logout revokes JWT
    out = tc.post("/api/auth/logout", headers={"Authorization": f"Bearer {token}"})
    assert out.status_code == 200
    me_after = tc.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_after.status_code == 401

    # Forgot + reset password flow
    forgot = tc.post("/api/auth/forgot-password", json={"email": "alex@codecraft.dev"})
    assert forgot.status_code == 200
    reset_tok = forgot.json()["dev_reset_token"]
    assert reset_tok

    rst = tc.post(
        "/api/auth/reset-password",
        json={"token": reset_tok, "new_password": "NewStrongPass!456"},
    )
    assert rst.status_code == 200

    login_old = tc.post("/api/auth/login", json={"email": "alex@codecraft.dev", "password": "StrongPass!123"})
    assert login_old.status_code == 401

    login_new = tc.post("/api/auth/login", json={"email": "alex@codecraft.dev", "password": "NewStrongPass!456"})
    assert login_new.status_code == 200


def test_auth_validation_profile_change_password_and_invalid_reset(client):
    tc, _Session, _repos_dir = client

    # Unauthenticated protected access fails with 401
    assert tc.get("/api/auth/me").status_code == 401
    assert tc.get("/api/repositories").status_code == 401

    # Invalid registration data rejected (422)
    bad_reg = tc.post(
        "/api/auth/register",
        json={"full_name": "A", "email": "not-an-email", "password": "123"},
    )
    assert bad_reg.status_code == 422

    # Register valid account
    reg = tc.post(
        "/api/auth/register",
        json={"full_name": "Jordan Dev", "email": "jordan@codecraft.dev", "password": "Password!123"},
    )
    assert reg.status_code == 201
    token = reg.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    # Duplicate registration rejected (409)
    dup = tc.post(
        "/api/auth/register",
        json={"full_name": "Jordan Two", "email": "jordan@codecraft.dev", "password": "Password!123"},
    )
    assert dup.status_code == 409

    # Profile update
    prof = tc.put("/api/auth/profile", json={"full_name": "Jordan Senior"}, headers=headers)
    assert prof.status_code == 200
    assert prof.json()["full_name"] == "Jordan Senior"

    # Change password with wrong current fails (400), right current succeeds (200)
    bad_cp = tc.post(
        "/api/auth/change-password",
        json={"current_password": "WrongPassword!", "new_password": "UpdatedPass!789"},
        headers=headers,
    )
    assert bad_cp.status_code == 400

    ok_cp = tc.post(
        "/api/auth/change-password",
        json={"current_password": "Password!123", "new_password": "UpdatedPass!789"},
        headers=headers,
    )
    assert ok_cp.status_code == 200

    assert tc.post("/api/auth/login", json={"email": "jordan@codecraft.dev", "password": "Password!123"}).status_code == 401
    assert tc.post("/api/auth/login", json={"email": "jordan@codecraft.dev", "password": "UpdatedPass!789"}).status_code == 200

    # Bogus reset token fails (400)
    bad_rst = tc.post(
        "/api/auth/reset-password",
        json={"token": "completely-invalid-reset-token-value", "new_password": "AnotherPass!999"},
    )
    assert bad_rst.status_code == 400
