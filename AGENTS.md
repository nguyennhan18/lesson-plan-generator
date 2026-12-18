# AGENTS.md — AI Agent Working Handbook (`LessonAI-5512`)

> **Baseline:** branch `main`, code baseline `5bec533` merged into `main`, updated 2026-11-26 (after the whole Bàn làm việc series `#36–#59` and Cổng toán `#20–#24` landed on `main`).
> Anything marked **[VERIFY]** was carried over without being re-checked against the repo. Verify it before relying on it, and fix this file in the same PR when it is wrong.
> Run `git rev-parse --short HEAD` at the start of every session. The baseline identifies the code reviewed for this handbook. If HEAD differs, check the diff against the baseline, trust the current code, and report the drift.

## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues for `nguyennhan18/lesson-plan-generator`. Before reading or publishing tickets through an engineering skill, consult `docs/agents/issue-tracker.md` if present in the local workspace.

### Triage labels

This repository uses the five canonical triage labels. Before classifying or labeling issues, consult the local `docs/agents/triage-labels.md` if present. Check the live repository labels before applying them.

### Domain docs

Single-context layout with root `GLOSSARY.md` and `docs/adr/`. Before exploring domain terminology or architectural decisions, read `GLOSSARY.md` and the relevant ADR. Consult `docs/agents/domain.md` if present in the local workspace.

## 1. Project Overview
`LessonAI-5512` is a local, single-process teaching studio for Vietnamese high school teachers (Grade 12 Mathematics, GDPT 2018 / Công văn 5512) to author, edit, validate, present, and export lesson plans and slide decks (`DOCX`, `PPTX`, and synchronized dual-package `ZIP`). AI outputs are unverified drafts that need explicit teacher review. The system enforces a **zero-fallback policy**: when AI providers, parsers, or exporters fail, it returns structured errors and preserves the teacher's active draft. It never injects sample lessons, fake images, or placeholder pixels.

## 2. Current Status and Milestones
- Handover is **not yet signed off**: M1–M4 are open, M5 is open. Green automated tests do not replace the human gates below.
- For versioned test evidence and open gates, see Current Status and Blockers in `project-management/PROGRESS.md`.
- Acceptance gate (5 points, local source: `project-management/release-gates/remediation-acceptance-2026-11-03.md`):

| Gate | Evidence required | Who can close it |
|---|---|---|
| Automated tests | Full-suite CI evidence for the release snapshot | Agent can show evidence; owner confirms |
| RAG source | `reviewed_sources.json` non-empty, reviewer record, `hash_version: 2` | **Human reviewer only** |
| Math expertise | Teacher sign-off on `math12_benchmark_suite.json` | **Human teacher only** |
| Device acceptance | Signed record from real projector + real Office | **Human only** |
| Docs/Repo | Clean working tree, `PROGRESS.md` matches HEAD | Agent can do; owner confirms |

- **Agents never mark a human-gated item PASS, never fill reviewer/sign-off fields on their own, and never close M1–M5.** Report it as `MISSING` with the evidence path that would be needed.

## 3. Session Protocol (read this first, every session)
1. One session = one task. Do only what the task prompt names. Record anything else under "Out-of-scope findings" and do not act on it.
2. Before editing: read this file, then the Current Status, Known Issues and Update Log sections of `project-management/PROGRESS.md`. Run `git status --short`, `git log --oneline -5`, `git rev-parse --short HEAD`.
3. State which files you will change and which you will not touch. If the prompt and the repo disagree, stop and ask.
4. If a task says "WAIT FOR CONFIRMATION", present the plan or design and stop until the owner replies.
5. Stop and ask if you need more than 15 files, a new dependency, a design decision, or if a failing test would only pass by changing product behavior.
6. Every "done" claim carries the command you ran and its real result. If you did not run it, say "not run". Never invent numbers.
7. Finish with a report: task and verdict, files changed, commits, evidence per acceptance criterion, tests run (passed/failed/skipped), out-of-scope findings, decisions needed from a human, and which `PROGRESS.md` / `AGENTS.md` lines were updated.
8. One commit per topic. Never `git add -A` or `git add .`; add named files. Do not change branch, rebase, or force-push.

## 4. Tech Stack & Versions
- **Backend (`app/backend/pyproject.toml`, `app/backend/requirements.txt`):** Python `>=3.11` (CI/venv runs `3.13`), `lessonai-backend` `0.2.0`, FastAPI `>=0.100.0`, Uvicorn `>=0.20.0`, Pydantic `>=2.0.0`, SymPy `>=1.13.0`, NumPy `>=2.0.0`, Matplotlib `>=3.10.0`, `python-docx` `>=1.0.0`, `pypdfium2` `>=5.15.2` (render/đọc PDF của nhập nguồn tự học), `python-pptx` `>=0.6.21`, `latex2mathml` `>=3.80.0`, `mathml2omml` `>=0.0.2`, `openpyxl` `>=3.1.0`, `pillow` `>=13.0.0`, `google-genai` `>=0.1.0`, `openai` `>=1.50.0`, `httpx` `>=0.27.0`, `python-dotenv` `>=1.0.0`, `python-multipart` `>=0.0.9`, `cryptography` `>=50.0.1` (chữ ký Ed25519 của Xác nhận chuyên môn tự học, #71), `packaging` `>=25.0`, `langfuse` `>=5.0.0`, security floors `certifi>=2026.10.18`, `pyasn1>=0.6.5`, `urllib3>=2.8.0`. Exact pins: `app/backend/requirements-lock.txt`.
- **Frontend (`app/frontend/package.json`):** React `^19.0.0`, Vite `^6.0.0`, `@vitejs/plugin-react` `^4.3.4`, Tailwind CSS `^3.4.15`, PostCSS `^8.4.49`, Autoprefixer `^10.4.20`, Three.js `^0.170.0`, MathLive `0.111.4`, KaTeX `^0.18.10`, Lucide React `^0.460.0`. Exact pins: `app/frontend/package-lock.json`.
- **Testing:** `pytest` `>=8.0.0`, Node native test runner (`node --test`), Playwright `1.64.1`.
- **Lint:** `import-linter` `2.17` enforces the layering contract. It is a CI/dev tool, not a runtime dependency, so it is pinned in `app/backend/requirements-dev.txt` and kept out of `requirements.txt` (which `pyproject.toml` uses as `install_requires`).
- **Storage:** browser `IndexedDB` (`lessonai-projects`) holding `schema_version: 2` projects of the old studio and `schema_version: 3` Bài giảng of the Bàn làm việc, plus JSON backup files; server side holds owner session/copilot state **in memory** (see Gotchas) and a local filesystem corpus (`app/backend/data` or `LESSONAI_DATA_DIR`).

## 5. Directory Structure
```text
.
├── GLOSSARY.md                     # Domain terms for multi-role generation
├── .github/workflows/ci.yml        # CI on Ubuntu: backend tests (portable filter), frontend tests, build
├── Makefile                        # backend, frontend, test-backend, test-frontend, test, build
├── app/
│   ├── backend/                    # FastAPI backend (`lessonai-backend`)
│   │   ├── pyproject.toml          # Package metadata + pytest config
│   │   ├── requirements-lock.txt   # Exact runtime pins
│   │   ├── requirements-dev.txt    # CI/dev tools (import-linter)
│   │   ├── data/                   # Runtime curriculum, RAG corpus, reviewed_sources.json
│   │   ├── output/                 # Runtime export workspace
│   │   ├── src/lessonai/
│   │   │   ├── main.py             # App factory, CORS, local origin & error middlewares
│   │   │   ├── core/               # config, ingress (16 MiB limit), ownership, render_runtime (Matplotlib lock), signing (confirmation key); imports nothing above it
│   │   │   ├── api/routes/         # chat, curriculum, exports, geometry, ingest, lesson_plan, math_spec, presentation, quality, slides, system, validation, visuals, web
│   │   │   ├── services/           # business logic in five groups plus jobs.py (one process per job: spawn, or a SymPy-preloaded forkserver for math.*), uploads.py, analytics.py:
│   │   │   │   ├── generation/     #   lesson_plan, outline, outline_contract, slides + the workbench_* variants
│   │   │   │   ├── quality/        #   content_quality, lesson_quality, validation (5512), visual_requirements, expert_confirmation, workbench_quality, acceptance.check_deck, artifact_provenance, content_blocks
│   │   │   │   ├── visuals/        #   graph_generator, latex_render, geometry_scene (3D + Oxyz), workbench_visuals, rendering
│   │   │   │   ├── math/           #   math_expression (AST + budget), math_worker (spawn proofs), math_spec (verify contract)
│   │   │   │   └── assistant/      #   copilot, workbench_assistant
│   │   │   ├── llm/gateway.py      # Multi-provider LLM router (Gemini, Groq, OpenRouter) with fallback
│   │   │   ├── rag/                # CurriculumRegistry, Math12HybridRetriever, content_units, context_builder
│   │   │   ├── parsers/ exporters/ # DOCX/PPTX ingestion; DOCX/PPTX/Dual-ZIP export (including the canvas PPTX exporter)
│   │   │   └── schemas/ prompts/   # Pydantic v2 contracts, including math_spec_schema.py, workbench_outline.py, workbench_slides.py, and system prompts
│   │   └── tests/                  # Pytest suite + `fixtures/api_contract.json`
│   └── frontend/
│       ├── src/App.jsx             # Top-level Bàn làm việc session state container
│       ├── src/features/           # workbench (Bàn làm việc 3 cột, Canvas 1600x900, Trình chiếu, Đồ thị/BBT/3D, Trợ giảng AI, KHBD 5512, packaged fonts) is the only UI; analytics/ and lesson-plan/ keep one reachable file each. The old studio's 21 orphaned files were deleted after #59
│       ├── src/shared/             # api/client.js, storage/projectStore.js (IndexedDB + v2 preservation), storage/lessonProject.js (Bài giảng bản 3 + chuyển v2->v3), math/, validation/, components/
│       ├── tests/                  # Node unit/contract tests (`*.test.js`)
│       └── e2e/                    # Playwright real-backend tests (`ban-lam-viec.spec.js`)
├── docs/                           # adr/ (decisions), agents/, architecture/ (repository.md maps the repo), design/, rag/; requirements/ stays local (ADR 0012)
├── project-management/             # PROGRESS.md and archived update log
├── reports/                        # Immutable evidence; ignored except directories an ADR or issue cites (ADR 0012)
├── data/                           # Datasets, fixtures (`golden_set.json`), raw corpora
├── scripts/quality/                # Benchmark, source review, RAG triage and latency CLIs; `ac8_report.py` (reads CI junit, #99 AC8) and `job_memory_probe.py` (Linux job memory)
└── infra/                          # Deployment docs, `env.example`
```
- `src/lessonai/tooling/` holds the offline tools (`retrieval_fixture`, `retrieval_fixture_runner`, `manifest_corpus_check`, `rag_question_triage`, `deck_lint`, `slide_remediation`); only `scripts/` and the test suite import them, never runtime code. `office_math.py` lives under `parsers/`, and `clean_xml_string` lives in `utils/xml_text.py` (both exporters share it). `services/jobs.py` runs the `spawn` workers; it sits in `services/` rather than `core/` because it imports them.
- The tree includes local-only paths: `app/backend/data/`, `app/backend/output/`, `data/raw/` and `docs/requirements/` stay out of Git (ADR 0012). Use `git ls-files` to verify what a checkout contains. CI (`.github/workflows/ci.yml`) runs `make test-backend` with `-m 'not corpus_integration'` on Python 3.13, then `make test-frontend` and `make build` on Node 26.
- `docs/architecture/repository.md` is the navigation map: it lists every backend package with what it owns, and has a symptom-to-file table for finding the right module fast.
- See `docs/architecture/multi-role-generation-decisions.md` and `docs/adr/0008-verified-chi-do-may-chung-minh.md` before changing the multi-role contracts. Issue #19 records the approved API scope. At the baseline, issue #20 implements only `POST /api/v1/math-spec/verify` in `api/routes/math_spec.py`, backed by `services/math/math_spec.py`. The evaluate, approve, and orchestrator endpoints remain planned.

## 6. Common Commands
Run from the repository root. For PowerShell, use `app/backend/venv/Scripts/python.exe`, set the three API key variables to empty and point `LESSONAI_CONFIG_DIR` at a new temp dir before running tests.

- **Install**
  ```bash
  python3.13 -m venv app/backend/venv
  app/backend/venv/bin/python -m pip install -r app/backend/requirements-lock.txt
  app/backend/venv/bin/python -m pip install --no-deps -e app/backend
  app/backend/venv/bin/python -m pip install -r app/backend/requirements-dev.txt
  npm --prefix app/frontend ci
  ```
- **Run** the backend on port 8000 and the frontend on port 5173.
  ```bash
  app/backend/venv/bin/python -m uvicorn lessonai.main:app --app-dir app/backend/src --reload --reload-dir app/backend/src --host 127.0.0.1 --port 8000
  npm --prefix app/frontend run dev
  ```
- **Backend with the portable marker filter** and **frontend build**.
  ```bash
  GEMINI_API_KEY= GROQ_API_KEY= OPENROUTER_API_KEY= LESSONAI_CONFIG_DIR="$(mktemp -d)" PYTHONPATH=app/backend/src app/backend/venv/bin/python -m pytest -c app/backend/pyproject.toml app/backend/tests -m 'not corpus_integration'
  npm --prefix app/frontend run build
  ```
- The four retriever tests in `test_phase3_pedagogical_rag.py` carry the `corpus_integration` marker because they need the local corpus; run them with `LESSONAI_DATA_DIR` pointing at a test copy of it. The **full local backend** suite uses the same pytest command without `-m 'not corpus_integration'` and requires local tests and corpus. For **critical backend** use `-m critical_regressions`. Frontend commands are `npm --prefix app/frontend test`, `npm --prefix app/frontend run test:critical`, and `npm --prefix app/frontend run test:e2e`. Frontend tests and Playwright configuration require the corresponding local files. Prefix the E2E command with `LESSONAI_CONFIG_DIR="$(mktemp -d)"` so its backend signs with a throwaway key, and with `LESSONAI_TEST_PORT=18080` when the port is busy. The E2E backend serves `app/frontend/dist`, so run the frontend build first. `playwright.config.js` launches the local Google Chrome when it is installed; Playwright's own browser (Chromium build 1248 for Playwright 1.64.1) installs with `npm --prefix app/frontend exec -- playwright install chromium`.
- **Math 12 benchmark (15 cases)**. Use a fresh output path for each run.
  ```bash
  GEMINI_API_KEY= GROQ_API_KEY= OPENROUTER_API_KEY= LESSONAI_CONFIG_DIR="$(mktemp -d)" PYTHONPATH=app/backend/src app/backend/venv/bin/python scripts/quality/run_benchmark_suite.py --output /tmp/lessonai-math12-UNIQUE.json
  ```
  Replace `UNIQUE` with a run identifier before using the command.
- **Makefile** (tracked, run from the repository root) defines `backend`, `frontend`, `test-backend`, `test-frontend`, `test`, `lint` and `build`. `test-backend` blanks the three API keys and uses a throwaway `LESSONAI_CONFIG_DIR`; override `PYTHON`, `NPM` or `PYTEST_ARGS`, for example `make test-backend PYTEST_ARGS="-m 'not corpus_integration'"`. `make lint` runs the layering contract through the `lint-imports` console script (`LINT_IMPORTS` overrides its path; CI passes `LINT_IMPORTS=lint-imports`). Never invoke it as `python -m importlinter.cli`: that only imports the module and exits 0, so the gate would always pass. Run E2E and the benchmark with the commands above. For source review use `PYTHONPATH=app/backend/src app/backend/venv/bin/python scripts/quality/prepare-source-review.py --output /tmp/lessonai-source-review-UNIQUE.json` with a fresh path and the local corpus.
- **Pre-PR verification** covers the available portable, critical, frontend, build, and E2E checks. Record unavailable suites and their missing inputs.
- **Database migrations:** none server side. Client projects use `IndexedDB` (`lessonai-projects`). Bài giảng bản 3 (`schema_version: 3`) are validated by `normalizeLesson()` in `app/frontend/src/shared/storage/lessonProject.js`. Legacy `schema_version: 2` projects are automatically converted to a new `schema_version: 3` Bài giảng via `convertLegacyProjectToV3()` on open or JSON import while preserving the original v2 record in IndexedDB (#58).

## 7. Code Conventions
- **Imports:** import backend modules as `lessonai.*`. Never mutate `sys.path` in application code or `scripts/`.
- **Layering:** `api | tooling -> exporters -> services -> llm | rag | parsers | prompts -> schemas -> core | utils`, where the arrow means "may import". `make lint` enforces it on CI via the `[tool.importlinter]` contract in `app/backend/pyproject.toml`. `docs/adr/0011-luat-tang-do-may-cuong-che.md` records why the order is this way and why `services/` is grouped by job; read it before moving a module between layers. That contract has exactly one entry under `ignore_imports` (`schemas.schemas -> rag.curriculum_registry`, the `infer_lesson_id` validator); do not add entries there without approval. `exporters` sits above `services` because an exporter runs the quality gates and draws the figures before writing a file. The frontend keeps shared deck/slide/3D/presentation state in `app/frontend/src/App.jsx` and passes state plus updater callbacks into feature actions. Do not create a second state store in `src/features/*`. Splitting state is a pending design decision (see Boundaries, Ask first).
- **Error contract:** errors return `{"detail": {"code": "<snake_case>", "message": "<Vietnamese user message>", "request_id": "<uuid>"}}` plus header `X-Request-ID`. Keep this envelope. Adding fields inside `detail` needs approval because it touches `api_contract.json`.
- **Generation failures:** Routes such as `presentation.py` return HTTP 503 with a classified error code from `classify_generation_error`. Preserve the locked error envelope.
- **Request models:** prefer Pydantic request models in route signatures over `dict`. New endpoints must not accept raw `dict`.
- **Safe math execution:** never use `eval()` or `new Function()` in Python or JS. Parse via `lessonai/services/math/math_expression.py` (`ExpressionBudget`) and evaluate in bounded subprocesses, one per call (`lessonai/services/jobs.py` -> `lessonai/services/math/math_worker.py`; `spawn` by default, the forkserver of #99 only when `LESSONAI_JOB_START=forkserver`, see Gotchas).
- **Deterministic tests:** always run pytest with `GEMINI_API_KEY= GROQ_API_KEY= OPENROUTER_API_KEY=` so tests never call live LLM APIs, and with `LESSONAI_CONFIG_DIR` set to a temp dir so they sign with a throwaway key instead of the teacher's.
- **Test hygiene:** do not delete, skip, or weaken tests to get green. A skip or marker (for example `windows_only`, `office_required`) needs a written reason next to it.

## 8. Git Workflow
- Branches: `feature/<name>` or `fix/<name>`.
- Conventional Commits (`feat(scope):`, `fix(scope):`, `refactor(scope):`, `test(scope):`, `docs:`). History is mostly Vietnamese.
- Every PR that fixes a bug or closes a gotcha updates `PROGRESS.md` (Known Issues / Update Log) and, if it changes a rule here, this file.

## 9. Boundaries
- ✅ **Always:**
  - Preserve the teacher's active draft on any error.
  - Use `Depends(require_owner)` on stateful/mutating session endpoints (`/api/v1/chat`, `/api/v1/quality`, `/api/v1/visuals`).
  - Call the API from the frontend through `postJson` in `app/frontend/src/shared/api/client.js` so owner cookies are initialized.
  - Use a new `REVIEW_OUTPUT` path for every probe/review run.
  - Write new evidence to new, uniquely named files (under `reports/` or `/tmp`).
- ⚠️ **Ask first (stop and get approval):**
  - Changing OpenAPI routes/schemas locked in `app/backend/tests/fixtures/api_contract.json`, including adding fields to the error `detail`.
  - Bumping `schema_version` in `projectStore.js`.
  - Adding Python/npm dependencies.
  - Editing or adding GitHub Actions workflows (the task prompt must say it is allowed).
  - Changing upload/worker limits in `ingress.py`, `jobs.py`, `uploads.py`.
  - Changing `.gitignore` tracking rules.
  - Design choices for: persistent owner-session storage, circuit breaker, splitting `App.jsx` state, extending 3D solids beyond the three supported, camera sync rules.
- 🚫 **Never:**
  - Commit `.env`, API keys, signing keys, local DBs, or large corpus files.
  - Bulk-set `"status": "approved"` in `reviewed_sources.json`, or write any reviewer/approval entry without a human decision file attached to the task.
  - Edit reviewer or sign-off fields in `math12_benchmark_suite.json` or acceptance records without a signed document attached.
  - Mark a human-gated acceptance item PASS (see section 2).
  - Re-enable retired `410 Gone` endpoints (`/api/v1/rag/preview`, `/api/v1/geometry/*`, `/api/v1/test-cases`, `/api/v1/presentation/outline`, `/api/presentation/outline`, `/api/v1/slide/generate`, `/api/v1/validation/audit-deck`).
  - Inject fallback sample lessons or transparent placeholder pixels when rendering fails.
  - Overwrite existing evidence files in `reports/`.
  - Delete, skip without reason, or loosen tests to make a run green.

## 10. Gotchas
When you resolve an item, update or remove it here.

- **Config and secrets.** Pytest is configured in `[tool.pytest.ini_options]` of `app/backend/pyproject.toml` (`pythonpath = ["src"]`, `testpaths = ["tests"]`); run with `-c app/backend/pyproject.toml`. Runtime secrets/paths come from `app/backend/.env` (loaded by `lessonai/core/config.py`): `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `LESSONAI_DATA_DIR`, `LESSONAI_OUTPUT_DIR`, `LESSONAI_CONFIG_DIR`, `LESSONAI_LOG_LEVEL`, `LESSONAI_LOCAL_ORIGINS`, `LESSONAI_JOB_START` (optional, read by `services/jobs.py`), and the optional Langfuse tracing keys `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL`, `LANGFUSE_TRACING_ENABLED`. Template: `infra/env.example`.
- **Gemini failover.** `LLMGateway` has a 45 s generation deadline. Provider and model ordering depend on the task and provider preference.
- **Cách khởi động worker của Cổng toán (#99, `services/jobs.py`).** Mỗi lượt vẫn là một tiến trình riêng, có hạn 5 s, giết được, có trần `RLIMIT_AS`/`RLIMIT_CPU` trên Linux; số chỗ (2), hàng đợi (10), mã lỗi và bộ nhớ đệm `_PROVEN` không đổi. Mặc định `spawn` (≈ 0,24–0,36 s mỗi lượt tùy tải máy, gần hết là `import sympy`). `LESSONAI_JOB_START=forkserver` (hoặc `JobRunner(start="forkserver")`) cho **chỉ tác vụ `math.*`** fork từ một server đã nạp sẵn `math_worker` và `sympy` (≈ 0,03 s mỗi lượt, đo cạnh nhau trên macOS; kết luận giữ nguyên trên 40 mệnh đề đối chiếu hai cách); `ingest.*` luôn `spawn` vì con của server thừa kế môi trường **lúc server khởi động**, còn `spawn` thừa kế môi trường hiện tại. Giá trị lạ hoặc nền tảng không có `forkserver` (Windows) → `spawn` kèm cảnh báo. Chỉ khi `start()` của forkserver lỗi thì lượt đó và mọi lượt sau của runner dùng `spawn` (kèm cảnh báo); server chậm quá hạn là `job_timeout` (không dự phòng); lượt đã timeout hay crash không bao giờ được chạy lại. **Cổng "lượt khởi động bỏ dở chưa được trả lời"** (mức module vì forkserver là của cả tiến trình; ngưỡng 1): từ khi một lượt bỏ cuộc vì quá hạn đến khi server trả lời nó, các lượt `math.*` mới dùng `spawn` thay vì hỏi lại, nên phần tồn đọng cố định ở một luồng `job-start` và một cặp ống (server thật bị `SIGSTOP`: 7 descriptor ở macOS, Linux chưa đo) thay vì tăng theo số lượt, và `OSError` thô hết xuất hiện dưới `ulimit -n` thấp; một cảnh báo mỗi lần cổng mở (ở lượt đầu bị chuyển sang `spawn`), một dòng thông tin khi nó đóng; khi server trả lời, worker đến muộn bị dừng và đóng, cổng đóng, lượt kế dùng lại forkserver. **Lúc thoát** (`_settle_starts`, `atexit`): lượt bỏ dở vẫn chưa được trả lời sau 2 s kiên nhẫn thì server bị `SIGKILL`, vì server đang dừng giữ ống của resource tracker làm tiến trình treo mãi; chỉ dừng khi `_our_forkserver()` chứng minh pid là con đang chạy của chính tiến trình (int > 1, khác tiến trình này, `waitpid(WNOHANG)` chấp nhận; thuộc tính riêng `multiprocessing.forkserver._forkserver._forkserver_pid` mất hoặc đổi kiểu thì không dừng gì và không lỗi; `tests/test_jobs_stalled_forkserver.py` giữ hợp đồng này). Còn nợ (đã hoãn, không làm ở đây): `run()` giữ `self._lock` suốt `_launch` nên một lượt `math.*` đang chờ server làm lượt khác, kể cả `ingest.*`, chờ tối đa một hạn (5 s) ở lần bỏ cuộc đầu tiên, và ở hạn mặc định chính lượt chờ khóa cũng kết thúc `job_timeout` (khi có được khóa thì hạn tính từ lúc vào đã hết: 8 yêu cầu đồng thời đo ra 2 `job_timeout` và 6 `job_busy`, không lượt nào được phục vụ trong 5 s đầu; macOS, Linux chưa đo); `OSError` do hết descriptor vì lý do khác vẫn hạ forkserver vĩnh viễn và không ra mã tác vụ có cấu trúc. Server bị giết thì lượt kế dựng lại. Không khởi động trước server (không sửa `main.py`), nên lượt `math.*` đầu tiên của tiến trình tốn ≈ 0,2 s (dựng server và nạp sẵn), các lượt sau ≈ 0,03 s. **Còn chờ CI Ubuntu:** `test_on_linux_a_worker_still_gets_its_memory_and_cpu_ceilings` (trần tài nguyên trong con forkserver) và bộ nhớ của server trên Linux chưa đo; mặc định chỉ được đổi sau khi hai điều đó đạt (`auto` chưa tồn tại: hiện là giá trị lạ, nghĩa là `spawn` kèm cảnh báo). Chạy bằng script có import nặng ở đầu tệp (không phải `python -m uvicorn`) khiến mọi tiến trình con nạp lại `__main__` dù cách khởi động nào.
- **Gemini schema cleaning.** `google-genai` rejects `additionalProperties: true` (`ConfigDict(extra="allow")` on `SlideDeckSchema` and `LessonPlanSchema`) with a client-side `ValueError`. The cleaner `_clean_gemini_schema_node` currently strips `additionalProperties`/`discriminator` keys from the whole tree regardless of context and merges `oneOf` into `anyOf` without checking broken or circular `$ref`.
- **Uvicorn reload.** `make backend` starts from the repository root with `--app-dir app/backend/src --reload --reload-dir app/backend/src`, so file watching stays inside backend source.
- **Port `8000` conflict.** `[Errno 48] Address already in use`: inspect with `lsof -i :8000` or run E2E with `LESSONAI_TEST_PORT=18080`.
- **Ephemeral sessions.** Owner sessions have a 24-hour TTL. Copilot sessions expire after 1 hour and proposals after 15 minutes, subject to their parent session. All live in memory, so restarting the backend clears them.
- **Persistent confirmation key (ADR 0005).** Figure confirmations and Expert Confirmations (deck and lesson-plan review tokens) are signed with `signing.key` in the per-user config dir from `config_dir()` in `lessonai/core/signing.py` (override: `LESSONAI_CONFIG_DIR`). Tokens never expire and survive restarts. A token dies when its fingerprint changes; one signed by a key this machine lacks (key file deleted or replaced, or a token from another machine) fails with `confirmation_key_changed`. A corrupt or unreadable key file returns 503 `signing_key_unavailable` and stays untouched for recovery.
- **Exclusive file creation.** `prepare-source-review.py` and `build_packaged_data.py` fail if the output path exists. Pass a fresh `/tmp/` path.
- **Manual keyword unpacking in routes.** `lesson_plan.py`, `presentation.py`, `slides.py` unpack request attributes by hand (`topic=req.topic, ...`). Adding a field to `LessonRequest` or `OutlineRequest` means passing it explicitly in the route, in `services/generation/*.py`, and in the caller on the frontend. Some routes still accept raw `dict`, including `chat.py`.
- **Slide field fingerprinting and math scanning.** When adding a field to `SlideSchema` or `SlideDeckSchema`: (a) if it is a derived/ephemeral render field, add it to the ignore list in both `content_snapshot()` in `services/quality/content_quality.py` and `mutateDeck()` in `app/frontend/src/shared/storage/projectStore.js`; (b) if it is authored math/problem text, add it to `math_fields()` in `services/quality/content_quality.py` and `SOURCE_FIELDS` in `services/quality/visual_requirements.py`.
- **3D & Oxyz limits.** `geometry_scene.py` supports three polyhedra (`cube`, `square_pyramid_regular`, `square_pyramid_at_a` with net unfolding `#53`) and `oxyz` scenes (`point`, `vector`, `line`, `plane`, `sphere` with non-degeneracy checks `#54`). Legacy non-Grade-12 visuals (`arithmetic_sequence`, `inequality_system`) are retired (`#59`).
- **Frontend storage and build.** `projectStore.js` checks storage revisions during writes. Record evidence for quota exhaustion, concurrent tabs, and migration with real legacy teacher projects before closing M2. Previous builds reported a large `mathlive` chunk.
- **Bàn làm việc là giao diện duy nhất (#58, #59).** `src/features/workbench/` là giao diện mặc định và duy nhất của ứng dụng (bỏ công tắc chuyển giao diện cũ và các màn hình Studio bản 2 cũ). Khi mở hoặc nhập tệp JSON dự án bản 2 (`schema_version: 2`), `convertLegacyProjectToV3()` chuyển đổi sang Bài giảng bản 3 (`schema_version: 3`) với mọi hình ở trạng thái chờ xác nhận lại và giữ nguyên bản ghi bản 2 gốc trong IndexedDB. Nhãn "Đã xác nhận chuyên môn" phản ánh `deck.review_token` đã lưu; máy chủ kiểm tra lại chữ ký `signing.key` mỗi khi dùng tới.
- **Packaged fonts.** `src/features/workbench/fonts/` holds unmodified WOFF wrappers of the upstream Google Fonts TTFs (provenance and licence in `OFL.txt`). Do not subset or otherwise modify Source Serif 4: its copyright record reserves the font name "Source", so a modified copy could not keep that name.
- **MVP tự học (spec #62, tickets T04–T14 trên `feature/self-study-mvp`).** Giao diện `app/frontend/src/features/self-study/` (điểm vào nút "Soạn Dàn ý tự học"), kho IndexedDB riêng `lessonai-self-study` (nội dung) và `lessonai-self-study-history` (lịch sử học); không đụng `lessonai-projects` (chỉ đọc khi chuyển Bài giảng cũ). Backend `/api/v1/self-study/*` (`api/routes/self_study.py`, `self_study_sources.py`): tác vụ bền trên SQLite (`core/task_store.py`, `services/self_study/tasks.py`; owner bằng cookie phục hồi `Path=/api/v1/self-study`), Cảnh, kiểm chứng đáp án, Xác nhận chuyên môn theo Cảnh, nhập nguồn DOCX/PPTX/PDF-có-chữ lưu ở `config_dir()/self_study_sources/<owner>/<source_id>/`. Xác nhận chuyên môn tự học (#71) không dùng `signing.key`. Đó là chữ ký Ed25519 của khóa giáo viên. Danh sách khóa công khai nằm trong `config_dir()/self_study_teacher_keys.json`, chỉ chủ dự án sửa. Khóa bí mật nằm ở `self_study_teacher_signing/<key_id>.pem` và được tạo bằng `scripts/self_study/teacher_key.py`; CLI này không tự ghi danh sách. `self_study_revocations.json` chỉ ghi thêm. Test sinh khóa trong thư mục tạm. Không commit khóa. Hợp đồng: `docs/architecture/self-study-mvp-t03.md`; nghiệm thu và bảng US: `docs/architecture/self-study-mvp-acceptance.md`. Nhập DOCX/PPTX (cả luồng `ingest` của Bàn làm việc) giữ số mũ/chỉ số dưới thành `x$^{2}$`/`u$_{1}$` (`parsers/office_math.py`): PPTX theo `baseline` của run; DOCX theo `DocxStyles` (run → `rStyle` → `pStyle` hoặc style đoạn mặc định, mỗi style theo `basedOn`, rồi `docDefaults`; `docx_parser.document_styles` đọc styles một lần mỗi part). Nguồn tự học đánh `unclear`, không đoán LaTeX, khi: trang PDF có ký tự nâng/hạ bị làm phẳng; đoạn DOCX có run chữ bị dời bằng `w:position` khác 0; bảng có style nâng/hạ/dời chữ (`parsers/source_extract.py`). `nearby_text` của hình: DOCX là chữ đoạn đọc đủ, PPTX là toàn bộ chữ slide, `None` khi chữ đó chưa rõ; PDF luôn `None`. Thiếu chữ quanh hình không có nghĩa hình không có điều kiện: prompt nhận `"nội dung": null` kèm ghi chú, UI nói rõ. `EXTRACTION_VERSION = 3`. Nguồn lưu ở bản cũ được trích xuất lại khi nhập lại đúng tệp **và** ngay lần đầu máy chủ kiểm dữ kiện của nó (`sources.stored_source`, đọc tệp gốc đã lưu theo `original_asset_id`, kiểm SHA-256); không được thì từ chối `source_outdated`, chữ cũ không bao giờ vào prompt. Quy tắc ghép hình #95 "tất cả hoặc không" giữ nguyên: lên bản mới mà chữ lân cận đổi thì mọi hình đã đối chiếu của nguồn đó phải đối chiếu lại. Mỗi bước tác vụ kiểm lại `source_facts` trước khi giữ lượt gọi và chạy với bản chuẩn của máy chủ; không khớp (hoặc lượt kiểm lỗi: `source_check_failed`) thì bước đó thất bại, các bước khác của tác vụ vẫn chạy (FF2) và tác vụ `paused` với `pause_reason = "source_changed"` khi không còn bước để chạy, Retry kiểm trước mọi bước chưa xong và trả `409 source_changed` khi còn bước không khớp. Test cần "bản kế tiếp" dùng `EXTRACTION_VERSION + 1`; test cần nguồn "lưu bởi bản cũ" dựng Dàn ý khi bản đó còn là bản hiện hành rồi mới hạ `extraction_version`. Dựng trang DOCX/slide cần `soffice` (LibreOffice); thiếu thì chữ vẫn nhập được, hình thành "vị trí chưa rõ" kèm cảnh báo `source_renderer_unavailable`. Test/E2E không gọi LLM: `LESSONAI_SELF_STUDY_PROVIDER=fake` (cùng `LESSONAI_SELF_STUDY_FAKE_DELAY` cho bước Dàn ý, `LESSONAI_SELF_STUDY_FAKE_SCENE_DELAY` cho bước Cảnh, giây); khi chạy Playwright truyền `LESSONAI_TEST_PYTHON` nếu worktree không có `app/backend/venv`. Learn dựng đồ thị, bảng biến thiên, ba khối và Oxyz qua `/api/v1/self-study/visuals/*` (#89/#90; `SelfStudyVisual.jsx`, các Figure của Bàn làm việc nhận prop `source`; `#80` còn mở đến khi đủ AC tích hợp). Khóa học có mô hình thứ tự/tiên quyết (#81), UI thứ tự và phạm vi tạo (#74); gói JSON đã sao lưu Khóa học/lịch sử (#83). Dàn ý nhận `source_facts` (#82) và bước Cảnh nhận dữ kiện theo từng Mục qua `item_id` (#86): dữ kiện là phần máy chủ dựng lại giống hệt từ nguồn đã lưu của owner (`services/self_study/source_facts.py`, dạng ở T03), vào prompt như dữ liệu trích dẫn và không bao giờ tạo bằng chứng chấm điểm. Sao lưu nguồn (#84) dùng kho IndexedDB `source_assets` (`selfStudyDb.js`, `selfStudySources.js`; DB `lessonai-self-study` bản 3, chỉ thêm kho): đừng mở DB này với số bản thấp hơn 3. Gói sao lưu có trần theo byte thật: 24 MiB mỗi nguồn (tổng mọi học liệu của nguồn) và 48 MiB toàn gói (`MAX_SOURCE_BYTES`, `MAX_PACK_BYTES` ở `selfStudySources.js`); nguồn vượt trần không vào gói và được báo qua `missing` với `reason: 'too_large'`, nhập kiểm độ dài base64 trước khi giải mã và mặc định từ chối cả gói (`SelfStudyOversizedPackError` kèm `leftOut`); sau khi người dùng xác nhận trong `SelfStudyImportConfirm.jsx`, `importSelfStudyBackup(text, { leaveOutOversizedSources: true })` nhập phần còn lại và bỏ nguồn vượt trần (FF2: byte của chúng không được giải mã hay kiểm hash, chỉ kiểm điều tệp khai; không đổi trần), còn xuất thiếu nguồn (`not_stored`, `incomplete`, `too_large`) hỏi trong hộp thoại ứng dụng trước khi ghi tệp (`SelfStudyBackupConfirm.jsx`; Hủy hoặc Escape không ghi tệp nào). Có "Cập nhật dữ kiện từ nguồn" (chữ cũ cạnh chữ mới, chỉ ghi điều người dùng chọn), "Gỡ nguồn khỏi Mục" và danh sách Mục bị `rejected_items` (W9, `features/self-study/SelfStudyItemSources.jsx`): đổi nguồn của Mục không đổi Cảnh hay xác nhận chuyên môn, chỉ "Tạo lại" mới thay Cảnh. Chưa làm: UI sửa tiên quyết, AC05 của #75 (dữ liệu giáo viên thật ẩn danh). Khối `user_image` (#75) giữ raster khi chuyển v2/v3: giới hạn và kiểm tra ở `shared/storage/userImage.js`, hợp đồng ở mục Ảnh di trú của T03. Lượt gọi tác vụ đã lưu bền; #76 phải kiểm zero lượt ảnh AI trên mọi đường tự học, không đặt thêm bộ đếm ảnh bền độc lập theo T03/ADR 0016.
- **Khắc phục sau Final Code Review của MVP tự học (S1–S7.1; hợp đồng đầy đủ ở `docs/architecture/self-study-mvp-t03.md`, mục "Khắc phục sau Final Code Review").** `source_id` là `uuid5` của SHA-256 tệp (không có owner; thư mục id cũ có owner vẫn đọc được), `fact_id` là `uuid5(source_id, địa chỉ cấu trúc)` và `fact_aliases` trong `meta.json` nối id cũ với id mới sau mỗi lần trích xuất lại; tra cứu luôn trong thư mục của owner hiện tại, khóa theo `(owner, source_id)`. Bước Cảnh từ chối dữ kiện **theo Mục** (`rejected_items` trong target; mọi Mục bị từ chối thì `422`), bước Dàn ý vẫn từ chối cả yêu cầu. Câu `blocked` không gỡ được ở client (chỉ "Tạo lại Cảnh"); phương án nhiễu được xét theo **điều nó hiển thị** (có hay không có claim, FF1): chỉ một công thức đứng một mình giữa `$…$`/`$$…$$`/`\(…\)`/`\[…\]` được thử qua Cổng toán trên hàm và loại của đáp án (đúng: chặn câu "nhiều hơn một đáp án đúng"; sai: giữ bằng chứng; không kiểm chứng được: Luyện tập); Toán ngoài dấu phân cách, lời quanh công thức, bất đẳng thức hay vế trái khác biến (Cổng toán bỏ qua vế trái: `y=0` "là" điểm dừng 0) không bao giờ chặn và không cấp bằng chứng (`assessment._shown`, `_reads_as_asked` theo loại mệnh đề: tiệm cận đọc cả `y=`). Bằng chứng máy của đáp án (FF1.1, `binding_problem`) còn cần thêm: đề theo danh sách trắng toàn đề (chỉ hàm số trong dấu phân cách và cụm hỏi đúng loại cùng từ trung tính; `tập xác định`, `đồng biến`, `bậc hai`, `tại`, `số` hay tên Mục đều làm câu xuống Luyện tập), và đáp án là một công thức đọc đúng đại lượng; thứ tự Cổng toán trước binding không đổi. Từ FF1.2, `POST /assessment/verify` nhận thêm `question` (tùy chọn; giới hạn của bản nháp Cảnh) và là nơi **duy nhất** quyết bằng chứng máy đã lưu còn thuộc về câu của nó (`assessment._belongs_to_question`: `binding_problem` cộng `_distractor_verdict`, nhãn A–D vì `option_id` nháp đã thành UUID). Không có `question` hoặc vân tay không khớp nội dung thì `unknown`; frontend không còn bản sao quy tắc (`acceptedEvidence` chỉ đếm khi máy chủ trả `valid`), nên không được thêm lại; nhãn máy ở Bàn làm việc cũng chỉ hiện khi máy chủ trả `valid` cho Cảnh đang mở (`features/self-study/machineEvidence.js`, #98). Việc mở Cảnh được ghi bằng `openedRef`/`checkerRef` trong `useMachineChecks` nên không mất khi workspace vừa gắn vào, và đoạn "Căn cứ đáp án" (`BasisLine` trong `SelfStudyScenes.jsx`) luôn đúng hai dòng (`min-height` và `max-height: 3em`, `overflow: hidden`) dù máy chủ trả lời gì và lúc nào, để mở Cảnh không làm trang dịch giữa nhấn và thả; phần bị cắt đọc được bằng nút "Xem đầy đủ" (chuột, bàn phím, chạm) nằm đè trong chính hộp đó nên không thêm chiều cao, chỉ hiện khi chữ thật sự bị cắt, và mở ra thì đoạn dài theo chữ (lúc đó các nút bên dưới bị đẩy xuống vì người dùng chủ động mở) (`e2e/self-study-scene-open.spec.js`; E2E không chạy trong CI). Kiểm lại tốn thêm lượt Cổng toán cho mỗi phương án nhiễu (cache lạnh ~7 s mỗi câu). `y'=…` và `f'(x)=…` chỉ được hiểu là vế phải cho loại đạo hàm (`_value_of`); claim phương án nhiễu chỉ chặn khi đề, hàm số, điều kiện và hiển thị cùng khớp (`_is_an_answer`). Đề câu có bằng chứng của provider giả là "Đạo hàm của hàm số $y=x^2$ là"; E2E dựa vào câu Đánh giá đó. Áp dụng kết quả nhận `expectedKind` và từ chối kết quả khác loại bước (`wrong_kind`). Gói sao lưu có trần theo byte thật 24 MiB mỗi nguồn và 48 MiB toàn gói (`too_large` qua `missing`, hộp thoại xác nhận trước khi ghi gói thiếu). Màn hình danh sách đọc lại nhiều lần: `refresh()` không bao giờ ghi vào cảnh báo của thao tác khác (`readError` riêng) và chỉ lượt đọc mới nhất được áp dụng (`listRead.js`, #97). E2E: assertion chờ hình **do máy chủ dựng** (Bảng biến thiên) dùng `SERVER_FIGURE_TIMEOUT` ở `e2e/serverFigure.js` (25 s, cận trên 5 tiến trình `spawn` × hạn 5 s), không nới timeout toàn bộ; ca hai tab #87 giữ biên nhận tới khi một tab bị từ chối khi ghi. Nguyên nhân lượt đỏ S1 của `self-study-render.spec.js:140` chưa xác minh (xem PROGRESS).
- **RAG runtime is empty until a human approves sources.** `reviewed_sources.json` has `"sources": []`; `approved_units()` quarantines unapproved units, so `/api/v1/curriculum/math12` and RAG return empty context. This is expected until the reviewer finishes a batch with `hash_version: 2`.

## 11. Keeping This File Honest
- A line here that disagrees with the code is a bug. Fix it in the same PR as the code change.
- Prefer function or symbol names over line numbers; line numbers rot.
- Do not add history ("this file used to exist"). Add only what an agent needs to act correctly now.
- Use verified GitHub issue numbers when linking gotchas to tracked work.
