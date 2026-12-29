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


def test_branding_values_reach_the_app_at_runtime():
    env = {"GITHUB_PROXY_REPOS": "a/b", "VITE_APP_TITLE": "Ontology X", "VITE_LOGO_URL": "/branding/logo.svg", "VITE_ABOUT_URL": "https://x.org",
           "VITE_PRIMARY_COLOR": "#123456", "VITE_SECONDARY_COLOR": "#654321", "VITE_FONT_FAMILY": "Arial", "BRANDING_DIR": "/srv/branding"}
    config = load_config(env)
    assert {k: config.app_runtime[k] for k in env if k.startswith("VITE_")} == {k: v for k, v in env.items() if k.startswith("VITE_")}
    assert config.branding_dir == "/srv/branding"
    assert "BRANDING_DIR" not in config.app_runtime


def test_the_preset_switch_reaches_the_served_app():
    config = load_config({"VITE_USE_DEFAULT_PRESET": "true", "GITHUB_PROXY_REPOS": "a/b"})
    assert config.app_runtime["VITE_USE_DEFAULT_PRESET"] == "true"
