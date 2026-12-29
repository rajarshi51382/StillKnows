"""End to end: the real server process, the real content and web app, over HTTP.

The other server tests use small fixture content in-process. These start
`python -m stillknows.server` the way the run scripts do and play whole sessions.
"""
import contextlib
import json
import os
import re
import socket
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pytest

ROOT = Path(__file__).resolve().parents[2]
QUESTIONS = {q["id"]: q for q in
             json.loads((ROOT / "content" / "questions.json").read_text(encoding="utf-8"))}
SKILLS = [s["id"] for s in json.loads((ROOT / "content" / "skills.json").read_text(encoding="utf-8"))]


@contextlib.contextmanager
def running(db_path, demo=True):
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    env = {k: v for k, v in os.environ.items()
           if not k.startswith("STILLKNOWS_") and k != "ANTHROPIC_API_KEY"}
    env.update(STILLKNOWS_DB=str(db_path), PYTHONUTF8="1")
    if demo:
        env["STILLKNOWS_DEMO"] = "1"
    log = db_path.with_suffix(".log")
    with log.open("ab") as out:
        process = subprocess.Popen(
            [sys.executable, "-m", "stillknows.server", "--port", str(port)],
            cwd=ROOT, env=env, stdout=out, stderr=subprocess.STDOUT)
    try:
        with httpx.Client(base_url=f"http://127.0.0.1:{port}", timeout=10,
                          trust_env=False) as client:
            deadline = time.monotonic() + 30
            while True:
                try:
                    client.get("/api/config")
                    break
                except httpx.TransportError:
                    if process.poll() is not None or time.monotonic() > deadline:
                        pytest.fail("server did not start:\n" + log.read_text(errors="replace"))
                    time.sleep(0.05)
            yield client
    finally:
        process.terminate()
        try:
            process.wait(10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


@pytest.fixture(scope="module")
def demo_server(tmp_path_factory):
    with running(tmp_path_factory.mktemp("e2e") / "demo.db") as client:
        yield client


def sign_up(client):
    r = client.post("/api/students", json={"age_13_or_over": True})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


def get(client, path, auth):
    r = client.get(path, headers=auth)
    assert r.status_code == 200, r.text
    return r.json()


def answer(client, auth, question_id, given=None, confidence=0.75):
    """Submit `given`, or the right answer when it is None."""
    given = QUESTIONS[question_id]["answer"] if given is None else given
    r = client.post("/api/attempts", headers=auth, json={
        "question_id": question_id, "answer": given, "confidence": confidence,
        "jol": 0.5, "response_s": 12})
    assert r.status_code == 200, r.text
    return r.json()


def finish_practice(client, auth):
    """Answer everything offered correctly until nothing is due; returns what was served."""
    served = []
    while not (data := get(client, "/api/next", auth))["done"]:
        served.append((data["mode"], data["question"]["id"]))
        assert len(served) < 60, "practice never finishes"
        answer(client, auth, data["question"]["id"])
    return served


def test_a_student_goes_from_first_answer_to_both_checks_and_deletes_everything(demo_server):
    client, auth = demo_server, sign_up(demo_server)

    # A confident wrong answer names the misconception, then opens a hint and one retry.
    data = get(client, "/api/next", auth)
    question = QUESTIONS[data["question"]["id"]]
    assert data["mode"] == "practice" and not question["holdout"]
    assert set(data["question"]) == {"id", "skill_id", "skill_name", "kind", "prompt", "choices", "brain"}
    assert all(set(c) == {"id", "text"} for c in data["question"]["choices"])
    assert client.post("/api/hint", headers=auth,
                       json={"question_id": question["id"]}).status_code == 409
    wrong = next(c for c in question["choices"] if c["misconception"])
    result = answer(client, auth, question["id"], wrong["id"], confidence=1)
    assert result["correct"] == 0 and result["can_hint"]
    assert result["misconception"]["id"] == wrong["misconception"]
    hint = client.post("/api/hint", headers=auth, json={"question_id": question["id"]})
    assert hint.json()["hint"] == question["hints"][0]
    assert answer(client, auth, question["id"])["correct"] == 1
    listed = get(client, "/api/dashboard", auth)["misconceptions"]
    assert wrong["misconception"] in {m["id"] for m in listed}

    # Practice covers every skill and never shows a held-back question.
    practised = finish_practice(client, auth)
    assert {mode for mode, _ in practised} == {"practice"}
    assert not any(QUESTIONS[q]["holdout"] for _, q in practised)
    forecast = get(client, "/api/dashboard", auth)
    assert [s["id"] for s in forecast["skills"]] == SKILLS
    assert all(1 >= s["recall_now"] >= s["recall_7"] >= s["recall_28"] >= 0
               for s in forecast["skills"])
    assert forecast["brain"] and forecast["brain_in_forecast"] is False

    # Each delayed check asks one unseen held-back question per skill, with all help off.
    seen = {q for _, q in practised}
    for days, mode in ((7, "check7"), (21, "check28")):
        assert client.post("/api/demo/advance", json={"days": days}).status_code == 200
        checked = []
        while (data := get(client, "/api/next", auth)).get("mode") == mode:
            qid = data["question"]["id"]
            assert QUESTIONS[qid]["holdout"] and qid not in seen
            seen.add(qid)
            checked.append(data["question"]["skill_id"])
            assert get(client, "/api/dashboard", auth)["misconceptions"] == []
            result = answer(client, auth, qid, "a" if QUESTIONS[qid]["kind"] == "mc" else "No idea")
            assert result["explanation"] is result["misconception"] is None
            assert result["can_hint"] is False
            assert client.post("/api/hint", headers=auth,
                               json={"question_id": qid}).status_code == 409
        assert sorted(checked) == sorted(SKILLS)
        finish_practice(client, auth)

    assert client.delete("/api/students/me", headers=auth).json() == {"deleted": True}
    assert client.get("/api/dashboard", headers=auth).status_code == 401


def test_records_survive_a_restart_and_deletion_leaves_no_rows(tmp_path):
    import sqlite3
    db = tmp_path / "restart.db"
    with running(db, demo=False) as client:
        auth = sign_up(client)
        answer(client, auth, get(client, "/api/next", auth)["question"]["id"])
        assert client.get("/api/config").json() == {"demo": False}
        assert client.post("/api/demo/advance", json={"days": 7}).status_code == 404
    with running(db, demo=False) as client:
        assert len(get(client, "/api/dashboard", auth)["skills"]) == 1
        assert client.delete("/api/students/me", headers=auth).status_code == 200
    with contextlib.closing(sqlite3.connect(db)) as conn:
        tables = [t for (t,) in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")]
        with_student = [t for t in tables if any(
            c[1] == "student_id" for c in conn.execute(f"PRAGMA table_info({t})"))]
        assert len(with_student) >= 3
        for table in (*with_student, "students"):
            assert conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] == 0, table


def test_every_file_the_web_app_refers_to_is_served(demo_server):
    """Follows script, style, font and import links from the page. A missing one is a blank app."""
    queue, seen = ["/"], set()
    while queue:
        path = queue.pop()
        if path in seen:
            continue
        seen.add(path)
        r = demo_server.get(path)
        assert r.status_code == 200, path
        kind = r.headers["content-type"]
        if path.endswith(".js"):
            assert "javascript" in kind, f"{path} is served as {kind}"
        if not re.search(r"html|javascript|css", kind):
            continue
        links = re.findall(r'(?:src|href)="(/[^"#]+)"', r.text) if "html" in kind else []
        if "javascript" in kind:
            links = re.findall(r'(?:from|import)\s*\(?\s*["\']([./][^"\']+\.m?js)["\']', r.text)
        if "css" in kind:
            links = re.findall(r'url\(["\']?([^"\')]+)["\']?\)', r.text)
        base = httpx.URL("http://x" + path)
        queue += [base.join(link).path for link in links if not link.startswith("data:")]
    assert {"/app.js", "/practice.js", "/dashboard.js", "/demo.js", "/brain/viewer.js",
            "/brain/assets/ATTRIBUTION.txt"} <= seen


def test_answers_and_server_files_are_not_public(demo_server):
    for path in ("/content/questions.json", "/questions.json", "/../content/questions.json",
                 "/%2e%2e/content/questions.json", "/stillknows.db", "/brain/%2e%2e/%2e%2e/README.md"):
        assert demo_server.get(path).status_code == 404, path


# The teacher view reads the student's own forecast.

def test_teacher_page_files_are_served(demo_server):
    for name, kind in (("teacher.js", "javascript"), ("teacher.css", "css")):
        r = demo_server.get(f"/{name}")
        assert r.status_code == 200 and kind in r.headers["content-type"]


def test_a_confident_wrong_answer_gives_the_teacher_something_to_do(demo_server):
    client, auth = demo_server, sign_up(demo_server)
    empty = get(client, "/api/dashboard", auth)
    assert empty["skills"] == [] and empty["misconceptions"] == []

    question = get(client, "/api/next", auth)["question"]
    assert question["id"] == "inertia_1"
    answer(client, auth, "inertia_1", given="a", confidence=1)

    data = get(client, "/api/dashboard", auth)
    [idea] = data["misconceptions"]
    assert idea["count"] == 1 and idea["name"] and idea["confrontation"]
    [skill] = data["skills"]
    assert idea["skill_name"] == skill["name"]  # the table joins on it
    assert {"next_review_days", "recall_now", "recall_7"} <= skill.keys()
    assert skill["action"]["kind"] == "fix" and data["next_steps"][0]["skill_id"] == skill["id"]
    assert data["confidence"]["kind"] == "too_few"  # one answer says nothing about sureness

    # Once time passes the review falls due, which is what puts it first in the list.
    assert client.post("/api/demo/advance", json={"days": 7}).status_code == 200
    [skill] = get(client, "/api/dashboard", auth)["skills"]
    assert skill["next_review_days"] == 0


def test_the_teacher_view_shows_only_this_browsers_student(demo_server):
    assert demo_server.get("/api/dashboard").status_code == 401
    assert get(demo_server, "/api/dashboard", sign_up(demo_server))["skills"] == []
