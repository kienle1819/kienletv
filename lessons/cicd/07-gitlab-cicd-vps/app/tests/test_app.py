from app import app


def test_index():
    r = app.test_client().get("/")
    assert r.status_code == 200
    assert r.get_json()["message"] == "Xin chào từ GitLab CI/CD 2026"


def test_healthz():
    assert app.test_client().get("/healthz").get_json() == {"status": "ok"}
