"""/branding/: an institute's logo files from BRANDING_DIR (images only, nothing outside the folder)."""

from pathlib import Path


def test_serves_a_logo_from_the_branding_folder(make_client, tmp_path: Path):
    (tmp_path / "logo.svg").write_text('<svg xmlns="http://www.w3.org/2000/svg"/>')
    client = make_client(BRANDING_DIR=str(tmp_path))
    r = client.get("/branding/logo.svg")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("image/svg+xml")
    assert "default-src 'none'" in r.headers["content-security-policy"]  # an SVG opened on its own runs no script


def test_only_images_directly_in_the_folder(make_client, tmp_path: Path):
    folder = tmp_path / "branding"
    folder.mkdir()
    (folder / "page.html").write_text("<script>alert(1)</script>")
    (folder / "app.js").write_text("alert(1)")
    (folder / ".hidden.png").write_bytes(b"x")
    (tmp_path / "secret.png").write_bytes(b"x")
    client = make_client(BRANDING_DIR=str(folder))
    for path in ["page.html", "app.js", ".hidden.png", "..%2Fsecret.png", "../secret.png", "missing.svg"]:
        assert client.get(f"/branding/{path}").status_code == 404, path


def test_no_branding_folder(make_client):
    assert make_client().get("/branding/logo.svg").status_code == 404
