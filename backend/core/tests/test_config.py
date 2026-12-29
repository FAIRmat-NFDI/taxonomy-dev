import pytest

from app.config import load_config


def test_production_requires_a_strong_session_secret():
    with pytest.raises(ValueError, match="SESSION_SECRET"):
        load_config({"APP_ENV": "production"})
    with pytest.raises(ValueError, match="SESSION_SECRET"):
        load_config({"APP_ENV": "production", "SESSION_SECRET": "short"})
    load_config({"APP_ENV": "production", "SESSION_SECRET": "x" * 64, "GITHUB_PROXY_REPOS": "a/b"})


def test_frontend_origins_are_case_insensitive():
    config = load_config({"FRONTEND_ORIGINS": "https://FAIRmat-NFDI.github.io/", "GITHUB_PROXY_REPOS": "a/b"})
    assert config.frontend_origins == ["https://fairmat-nfdi.github.io"]


def test_serving_the_app_adds_its_own_origin_only():
    config = load_config({"STATIC_DIR": "/x", "PUBLIC_URL": "https://Taxonomy.example.org/", "GITHUB_PROXY_REPOS": "a/b"})
    assert config.frontend_origins == ["https://taxonomy.example.org"]
    assert config.app_runtime["VITE_API_BASE_URL"] == "/"


def test_the_preset_switch_reaches_the_served_app():
    config = load_config({"VITE_USE_DEFAULT_PRESET": "true", "GITHUB_PROXY_REPOS": "a/b"})
    assert config.app_runtime["VITE_USE_DEFAULT_PRESET"] == "true"
