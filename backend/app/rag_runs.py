"""Single local synthetic evaluation run, separate from HTTP request and document worker.
Persist measured progress and outcomes in Settings; retain last completed metrics on failure.
"""

import json, logging, os, subprocess, sys, tempfile, threading, time
from pathlib import Path
from .db import Session, Setting, Event, begin_write, uid, now

logger = logging.getLogger(__name__)
KEY = "rag_evaluation_run"
ROOT = Path(__file__).resolve().parents[1]
_stop = threading.Event()
_thread = None


def _write(run, **changes):
    with Session() as s:
        begin_write(s)
        row = s.get(Setting, KEY)
        if not row or row.payload.get("runId") != run["runId"]:
            return
        row.payload = dict(row.payload, **changes)
        s.commit()


def recover_interrupted():
    with Session() as s:
        begin_write(s)
        row = s.get(Setting, KEY)
        if row and row.payload.get("status") in ("queued", "running"):
            row.payload = dict(
                row.payload,
                status="interrupted",
                finishedAt=now(),
                error="Server restarted before evaluation finished. Start a new run.",
            )
        s.commit()


def reset_stop():
    _stop.clear()


def shutdown():
    _stop.set()
    if _thread and _thread.is_alive():
        _thread.join(6)


def _fixture_count():
    return sum(
        len(json.loads((ROOT / "evaluation" / name).read_text(encoding="utf-8")))
        for name in ("release7_rag_cases.json", "release11_rag_cases.json")
    )


def start_run(s, u, lock):
    global _thread
    run = dict(
        runId=uid(),
        status="queued",
        completed=0,
        total=_fixture_count(),
        startedAt=now(),
        finishedAt=None,
        error=None,
        currentScenario=None,
        actorId=u.id,
        actorName=u.name,
    )
    s.merge(Setting(id=KEY, payload=run))
    s.add(
        Event(
            actor=u.name,
            action="rag_evaluation_started",
            payload={"actor_id": u.id, "run_id": run["runId"]},
        )
    )
    s.commit()
    _thread = threading.Thread(
        target=_execute, args=(run, lock), daemon=True, name="local-rag-evaluation"
    )
    try:
        _thread.start()
    except Exception:
        _write(
            run,
            status="failed",
            finishedAt=now(),
            error="Could not start local evaluation worker.",
        )
        raise
    return run


def _execute(run, lock):
    try:
        _write(run, status="running")
        report = _run_subprocess(run)
        with Session() as s:
            begin_write(s)
            row = s.get(Setting, KEY)
            if not row or row.payload.get("runId") != run["runId"]:
                return
            report["timestamp"] = now()
            report["runId"] = run["runId"]
            s.merge(Setting(id="rag_evaluation", payload=report))
            row.payload = dict(
                row.payload,
                status="completed",
                completed=run["total"],
                currentScenario=None,
                finishedAt=now(),
                error=None,
            )
            s.add(
                Event(
                    actor=run["actorName"],
                    action="rag_evaluation_completed",
                    payload={
                        "actor_id": run["actorId"],
                        "run_id": run["runId"],
                        "evaluation_status": "passed"
                        if report["passed"]
                        else "gates_failed",
                        "result": report,
                    },
                )
            )
            s.commit()
    except Exception as exc:
        # Only bounded, operator-safe diagnostics; do not expose raw process output or env.
        logger.warning(
            "Local synthetic RAG run %s failed: %s",
            run["runId"],
            str(exc) if isinstance(exc, EvaluationFailure) else type(exc).__name__,
        )
        error = (
            str(exc)
            if isinstance(exc, EvaluationFailure)
            else "Local evaluation worker failed. Check backend logs and local model availability."
        )
        status = "interrupted" if _stop.is_set() else "failed"
        _write(run, status=status, finishedAt=now(), error=error, currentScenario=None)
        with Session() as s:
            begin_write(s)
            s.add(
                Event(
                    actor=run["actorName"],
                    action="rag_evaluation_failed",
                    payload={
                        "actor_id": run["actorId"],
                        "run_id": run["runId"],
                        "evaluation_status": status,
                    },
                )
            )
            s.commit()
    finally:
        lock.release()


class EvaluationFailure(Exception):
    pass


def _run_subprocess(run):
    # 16 fixtures can each take up to the configured local inference budget.
    timeout = max(
        60, min(3600, int(os.getenv("MEDAUDIT_RAG_EVAL_TIMEOUT_SECONDS", "3300")))
    )
    with tempfile.TemporaryDirectory(prefix="medaudit-eval-run-") as temp:
        root = Path(temp)
        progress = root / "progress.json"
        result = root / "result.json"
        env = dict(
            os.environ,
            MEDAUDIT_EVAL_PROGRESS=str(progress),
            MEDAUDIT_EVAL_RESULT=str(result),
        )
        last = None
        with (
            (root / "out.json").open("w+b") as out,
            (root / "stderr.log").open("w+b") as err,
        ):
            try:
                proc = subprocess.Popen(
                    [sys.executable, "-m", "scripts.evaluate_local_rag"],
                    cwd=ROOT,
                    env=env,
                    stdout=out,
                    stderr=err,
                )
            except OSError:
                raise EvaluationFailure(
                    "Could not launch the local evaluation process."
                )
            deadline = time.monotonic() + timeout
            try:
                while proc.poll() is None:
                    if _stop.wait(0.5):
                        raise EvaluationFailure(
                            "Server stopped during evaluation. Start a new run."
                        )
                    if time.monotonic() > deadline:
                        raise EvaluationFailure(
                            f"Evaluation exceeded the {timeout}-second total budget. Check local resources and model diagnostics."
                        )
                    try:
                        data = json.loads(progress.read_text(encoding="utf-8"))
                        if data != last:
                            _write(
                                run,
                                completed=max(
                                    0, min(run["total"], int(data["completed"]))
                                ),
                                currentScenario=data.get("currentScenario"),
                            )
                            last = data
                    except (OSError, ValueError, KeyError):
                        pass
            finally:
                if proc.poll() is None:
                    proc.kill()
                    proc.wait(timeout=5)
            try:
                report = json.loads(result.read_text(encoding="utf-8"))
            except (OSError, ValueError, UnicodeError):
                raise EvaluationFailure(
                    "Evaluation returned no valid result. Check local Ollama and FAISS diagnostics."
                )
            if (
                proc.returncode not in (0, 1)
                or not isinstance(report, dict)
                or report.get("cases") != run["total"]
                or len(report.get("results", [])) != run["total"]
            ):
                raise EvaluationFailure(
                    "Evaluation did not finish all synthetic fixtures."
                )
            report["passed"] = proc.returncode == 0
            return report
