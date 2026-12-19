# Infrastructure & Deployment (`LessonAI-5512`)

This directory documents the deployment model, environment configuration, and continuous integration pipeline for LessonAI-5512.

---

## 1. Local Single-Process Execution Model

LessonAI-5512 is designed as a **local single-process teaching studio** (ADR-002).
- **Backend Host & Port:** Defaults to `127.0.0.1:8000`. Managed via `make backend`.
- **Frontend Dev Host & Port:** Defaults to `127.0.0.1:5173`. Managed via `make frontend`.
- **Production Build:** Frontend builds into static assets at `app/frontend/dist/` via `make build`.
- **Security Boundary:** Bound to localhost (`127.0.0.1`), enforces strict local origin checks (`LESSONAI_LOCAL_ORIGINS`), and uses in-memory cookie sessions (`lessonai_owner`) with a 24-hour TTL. It is not designed for public multi-tenant cloud hosting without adding an external authentication and durable persistence layer.

---

## 2. Configuration (`app/backend/.env`)

Runtime configuration is loaded from `app/backend/.env` using `python-dotenv` in `lessonai/core/config.py`. A documented template is provided at [`infra/env.example`](env.example).

| Variable | Description | Default |
|---|---|---|
| `GEMINI_API_KEY` | Google Gemini API key for structured generation & chat | *(empty)* |
| `GROQ_API_KEY` | Groq API key for low-latency Llama fallback | *(empty)* |
| `OPENROUTER_API_KEY` | OpenRouter API key for multi-provider routing | *(empty)* |
| `LESSONAI_DATA_DIR` | Absolute path to the canonical runtime data directory | `app/backend/data` |
| `LESSONAI_OUTPUT_DIR` | Absolute path to generated output directory | `app/backend/output` |
| `LESSONAI_LOG_LEVEL` | Python standard logging level (`DEBUG`, `INFO`, `WARNING`, `ERROR`) | `INFO` |
| `LESSONAI_LOCAL_ORIGINS`| Comma-separated list of allowed HTTP origins for CORS | `http://localhost:5173,http://127.0.0.1:5173,http://localhost:8000,http://127.0.0.1:8000` |

---

## 3. Continuous Integration (`.github/workflows/ci.yml`)

The repository includes a GitHub Actions workflow at [`.github/workflows/ci.yml`](../.github/workflows/ci.yml). It runs on every push and pull request, on Ubuntu runners, as three independent jobs:

- **`backend`** (Python 3.13, `requirements-lock.txt`): `make lint` (the import-linter layering contract), then `make test-backend` with `-m 'not corpus_integration'` and a JUnit report. Two steps then only read and measure; they run even when pytest fails:
  - `scripts/quality/ac8_report.py` reads the JUnit and answers AC8 of #99 as `VERIFIED` (exit 0), `FAILED` (exit 1, a required case failed) or `NOT VERIFIED` (exit 3, nothing failed but a required case was skipped or missing). The step is red for the last two. It also lists the Linux-only reference cases (J2, J5, J6 and the three real server-death cases C3a to C3c).
  - `scripts/quality/job_memory_probe.py` measures worker memory with `spawn` and with `forkserver`. It has no threshold: it is red only when the measurement itself is invalid.
- **`frontend`** (Node 26, `package-lock.json`): `make test-frontend`, then `make build`.
- **`e2e`** (Python 3.13, Node 26): installs LibreOffice from apt (the backend renders DOCX and PPTX pages with `soffice`) and Playwright's Chromium, runs `make build`, then `npm --prefix app/frontend run test:e2e` against a real `uvicorn` backend with the fake self-study LLM provider, blank API keys and throwaway `LESSONAI_CONFIG_DIR`, `LESSONAI_DATA_DIR` and `LESSONAI_OUTPUT_DIR`. There are no retries and no case is skipped to make the job green.

Artifacts: `backend-test-results` (`backend-tests.xml`), `linux-verification` (`ac8-report.txt`, `memory-probe.json`) and `e2e-report` (`playwright-report/`, plus `test-results/` with the trace and screenshot of every failed case). The AC8 and memory results are also written to the Summary page of the run. How to read them: [`project-management/handoffs/self-study-99-d6-ci-e2e-2026-12-19.md`](../project-management/handoffs/self-study-99-d6-ci-e2e-2026-12-19.md).
