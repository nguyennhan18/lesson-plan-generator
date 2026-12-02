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
- **Backend (`app/backend/pyproject.toml`, `app/backend/requirements.txt`):** Python `>=3.11` (CI/venv runs `3.13`), `lessonai-backend` `0.2.0`, FastAPI `>=0.100.0`, Uvicorn `>=0.20.0`, Pydantic `>=2.0.0`, SymPy `>=1.13.0`, NumPy `>=2.0.0`, Matplotlib `>=3.10.0`, `python-docx` `>=1.0.0`, `python-pptx` `>=0.6.21`, `latex2mathml` `>=3.80.0`, `mathml2omml` `>=0.0.2`, `openpyxl` `>=3.1.0`, `pillow` `>=13.0.0`, `google-genai` `>=0.1.0`, `openai` `>=1.50.0`, `httpx` `>=0.27.0`, `python-dotenv` `>=1.0.0`, `python-multipart` `>=0.0.9`, `packaging` `>=25.0`, `langfuse` `>=5.0.0`, security floors `certifi>=2026.10.18`, `pyasn1>=0.6.5`, `urllib3>=2.8.0`. Exact pins: `app/backend/requirements-lock.txt`.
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
│   │   │   ├── services/           # business logic in five groups plus jobs.py (spawn workers), uploads.py, analytics.py:
│   │   │   │   ├── generation/     #   lesson_plan, outline, outline_contract, slides + the workbench_* variants, content_deepen (ADR 0014)
│   │   │   │   ├── quality/        #   content_quality, lesson_quality, validation (5512), visual_requirements, expert_confirmation, workbench_quality, acceptance.check_deck, artifact_provenance, content_blocks
│   │   │   │   ├── visuals/        #   graph_generator, latex_render, geometry_scene (3D + Oxyz), workbench_visuals, rendering
│   │   │   │   ├── math/           #   math_expression (AST + budget), math_worker (spawn proofs), math_spec (verify contract)
│   │   │   │   └── assistant/      #   copilot, workbench_assistant
│   │   │   ├── llm/gateway.py      # Multi-provider LLM router (Gemini, Groq) with fallback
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
├── scripts/quality/                # Benchmark, source review, RAG triage and latency CLIs
└── infra/                          # Deployment docs, `env.example`
```
- `src/lessonai/tooling/` holds the offline tools (`retrieval_fixture`, `retrieval_fixture_runner`, `manifest_corpus_check`, `rag_question_triage`, `deck_lint`, `slide_remediation`); only `scripts/` and the test suite import them, never runtime code. `office_math.py` lives under `parsers/`, and `clean_xml_string` lives in `utils/xml_text.py` (both exporters share it). `services/jobs.py` runs the `spawn` workers; it sits in `services/` rather than `core/` because it imports them.
- The tree includes local-only paths: `app/backend/data/`, `app/backend/output/`, `data/raw/` and `docs/requirements/` stay out of Git (ADR 0012). Use `git ls-files` to verify what a checkout contains. CI (`.github/workflows/ci.yml`) runs `make test-backend` with `-m 'not corpus_integration'` on Python 3.13, then `make test-frontend` and `make build` on Node 26.
- `docs/architecture/repository.md` is the navigation map: it lists every backend package with what it owns, and has a symptom-to-file table for finding the right module fast.
- See `docs/architecture/multi-role-generation-decisions.md` and `docs/adr/0008-verified-chi-do-may-chung-minh.md` before changing the multi-role contracts. Issue #19 records the approved API scope. At the baseline, issue #20 implements only `POST /api/v1/math-spec/verify` in `api/routes/math_spec.py`, backed by `services/math/math_spec.py`. The evaluate, approve, and orchestrator endpoints remain planned.

## 6. Common Commands
Run from the repository root. For PowerShell, use `app/backend/venv/Scripts/python.exe`, set the two API key variables to empty and point `LESSONAI_CONFIG_DIR` at a new temp dir before running tests.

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
  GEMINI_API_KEY= GROQ_API_KEY= LESSONAI_CONFIG_DIR="$(mktemp -d)" PYTHONPATH=app/backend/src app/backend/venv/bin/python -m pytest -c app/backend/pyproject.toml app/backend/tests -m 'not corpus_integration'
  npm --prefix app/frontend run build
  ```
- The four retriever tests in `test_phase3_pedagogical_rag.py` carry the `corpus_integration` marker because they need the local corpus; run them with `LESSONAI_DATA_DIR` pointing at a test copy of it. The **full local backend** suite uses the same pytest command without `-m 'not corpus_integration'` and requires local tests and corpus. For **critical backend** use `-m critical_regressions`. Frontend commands are `npm --prefix app/frontend test`, `npm --prefix app/frontend run test:critical`, and `npm --prefix app/frontend run test:e2e`. Frontend tests and Playwright configuration require the corresponding local files. Prefix the E2E command with `LESSONAI_CONFIG_DIR="$(mktemp -d)"` so its backend signs with a throwaway key, and with `LESSONAI_TEST_PORT=18080` when the port is busy. The E2E backend serves `app/frontend/dist`, so run the frontend build first. `playwright.config.js` launches the local Google Chrome when it is installed; Playwright's own browser (Chromium build 1248 for Playwright 1.64.1) installs with `npm --prefix app/frontend exec -- playwright install chromium`.
- **Math 12 benchmark (15 cases)**. Use a fresh output path for each run.
  ```bash
  GEMINI_API_KEY= GROQ_API_KEY= LESSONAI_CONFIG_DIR="$(mktemp -d)" PYTHONPATH=app/backend/src app/backend/venv/bin/python scripts/quality/run_benchmark_suite.py --output /tmp/lessonai-math12-UNIQUE.json
  ```
  Replace `UNIQUE` with a run identifier before using the command.
- **Makefile** (tracked, run from the repository root) defines `backend`, `frontend`, `test-backend`, `test-frontend`, `test`, `lint` and `build`. `test-backend` blanks the two API keys and uses a throwaway `LESSONAI_CONFIG_DIR`; override `PYTHON`, `NPM` or `PYTEST_ARGS`, for example `make test-backend PYTEST_ARGS="-m 'not corpus_integration'"`. `make lint` runs the layering contract through the `lint-imports` console script (`LINT_IMPORTS` overrides its path; CI passes `LINT_IMPORTS=lint-imports`). Never invoke it as `python -m importlinter.cli`: that only imports the module and exits 0, so the gate would always pass. Run E2E and the benchmark with the commands above. For source review use `PYTHONPATH=app/backend/src app/backend/venv/bin/python scripts/quality/prepare-source-review.py --output /tmp/lessonai-source-review-UNIQUE.json` with a fresh path and the local corpus.
- **Pre-PR verification** covers the available portable, critical, frontend, build, and E2E checks. Record unavailable suites and their missing inputs.
- **Database migrations:** none server side. Client projects use `IndexedDB` (`lessonai-projects`). Bài giảng bản 3 (`schema_version: 3`) are validated by `normalizeLesson()` in `app/frontend/src/shared/storage/lessonProject.js`. Legacy `schema_version: 2` projects are automatically converted to a new `schema_version: 3` Bài giảng via `convertLegacyProjectToV3()` on open or JSON import while preserving the original v2 record in IndexedDB (#58).

## 7. Code Conventions
- **Imports:** import backend modules as `lessonai.*`. Never mutate `sys.path` in application code or `scripts/`.
- **Layering:** `api | tooling -> exporters -> services -> llm | rag | parsers | prompts -> schemas -> core | utils`, where the arrow means "may import". `make lint` enforces it on CI via the `[tool.importlinter]` contract in `app/backend/pyproject.toml`. `docs/adr/0011-luat-tang-do-may-cuong-che.md` records why the order is this way and why `services/` is grouped by job; read it before moving a module between layers. That contract has exactly one entry under `ignore_imports` (`schemas.schemas -> rag.curriculum_registry`, the `infer_lesson_id` validator); do not add entries there without approval. `exporters` sits above `services` because an exporter runs the quality gates and draws the figures before writing a file. The frontend keeps shared deck/slide/3D/presentation state in `app/frontend/src/App.jsx` and passes state plus updater callbacks into feature actions. Do not create a second state store in `src/features/*`. Splitting state is a pending design decision (see Boundaries, Ask first).
- **Error contract:** errors return `{"detail": {"code": "<snake_case>", "message": "<Vietnamese user message>", "request_id": "<uuid>"}}` plus header `X-Request-ID`. Keep this envelope. Adding fields inside `detail` needs approval because it touches `api_contract.json`.
- **Generation failures:** Routes such as `presentation.py` return HTTP 503 with a classified error code from `classify_generation_error`. Preserve the locked error envelope.
- **Request models:** prefer Pydantic request models in route signatures over `dict`. New endpoints must not accept raw `dict`.
- **Safe math execution:** never use `eval()` or `new Function()` in Python or JS. Parse via `lessonai/services/math/math_expression.py` (`ExpressionBudget`) and evaluate in bounded `spawn` subprocesses (`lessonai/services/jobs.py` -> `lessonai/services/math/math_worker.py`).
- **Deterministic tests:** always run pytest with `GEMINI_API_KEY= GROQ_API_KEY=` so tests never call live LLM APIs, and with `LESSONAI_CONFIG_DIR` set to a temp dir so they sign with a throwaway key instead of the teacher's.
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

- **Config and secrets.** Pytest is configured in `[tool.pytest.ini_options]` of `app/backend/pyproject.toml` (`pythonpath = ["src"]`, `testpaths = ["tests"]`); run with `-c app/backend/pyproject.toml`. Runtime secrets/paths come from `app/backend/.env` (loaded by `lessonai/core/config.py`): `GEMINI_API_KEY`, `GROQ_API_KEY`, `LESSONAI_DATA_DIR`, `LESSONAI_OUTPUT_DIR`, `LESSONAI_CONFIG_DIR`, `LESSONAI_LOG_LEVEL`, `LESSONAI_LOCAL_ORIGINS`, and the optional Langfuse tracing keys `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL`, `LANGFUSE_TRACING_ENABLED`. Template: `infra/env.example`.
- **Gemini failover.** `generate_structured` has a `GENERATION_DEADLINE_SEC` (90 s) deadline and gives each Gemini call up to `GEMINI_CALL_TIMEOUT_SEC` (45 s; thinking models measured up to ~37 s on the free tier); Groq calls keep 20 s. Provider and model ordering depend on the task and provider preference.
- **Gemini schema cleaning.** `google-genai` rejects `additionalProperties: true` (`ConfigDict(extra="allow")` on `SlideDeckSchema` and `LessonPlanSchema`) with a client-side `ValueError`. The cleaner `_clean_gemini_schema_node` currently strips `additionalProperties`/`discriminator` keys from the whole tree regardless of context and merges `oneOf` into `anyOf` without checking broken or circular `$ref`.
- **Uvicorn reload.** `make backend` starts from the repository root with `--app-dir app/backend/src --reload --reload-dir app/backend/src`, so file watching stays inside backend source.
- **Port `8000` conflict.** `[Errno 48] Address already in use`: inspect with `lsof -i :8000` or run E2E with `LESSONAI_TEST_PORT=18080`.
- **Ephemeral sessions.** Owner sessions have a 24-hour TTL. Copilot sessions expire after 1 hour and proposals after 15 minutes, subject to their parent session. All live in memory, so restarting the backend clears them.
- **Persistent confirmation key (ADR 0005).** Figure confirmations and Expert Confirmations (deck and lesson-plan review tokens) are signed with `signing.key` in the per-user config dir from `config_dir()` in `lessonai/core/signing.py` (override: `LESSONAI_CONFIG_DIR`). Tokens never expire and survive restarts. A token dies when its fingerprint changes; one signed by a key this machine lacks (key file deleted or replaced, or a token from another machine) fails with `confirmation_key_changed`. A corrupt or unreadable key file returns 503 `signing_key_unavailable` and stays untouched for recovery.
- **Exclusive file creation.** `prepare-source-review.py` and `build_packaged_data.py` fail if the output path exists. Pass a fresh `/tmp/` path.
- **Content deepening before the final build (ADR 0014).** `workbench_slides` and `workbench_lesson_plan` call `deepen_outline()` (`services/generation/content_deepen.py`) first: one Gemini call (`task_type="content_deepen"`) that writes up to 3 extra theory points per Mục of `kind` in `ONLY_DEEPEN_KINDS` (only "Kiến thức trọng tâm") as `EnrichedOutline.items[].new_points`; code keeps every original point, appends only deduplicated, length-capped new ones, and raises `ValueError` when the returned Mục set differs from the one sent. **These new points have no source and no verification module yet** (owner accepted this temporarily on 2026-11-29; Python verification modules are planned, see ADR 0014). Google Search grounding was removed on 2026-11-29 (free-tier 429 on Grounding, see ADR 0013/0014): there is no `research_*` method, no `web_sources` field and no `WebSourceRef`; do not re-add them without a decision.
- **Two Gemini steps, each with a main and a fallback model (ADR 0014).** `_GEMINI_STEP_ROUTES` in `llm/gateway.py`: `content_deepen` = `gemini-3.1-flash-lite` then `gemini-4-hydrogen`; `content_build` = `gemini-4-hydrogen` then `gemini-3.1-flash-lite`. Hydrogen goes to the build step because its free tier allows only 20 requests/day per model (measured 2026-11-29). The build step gets its gateway kwargs from `build_call_options()`: with no model chosen in Cài đặt it uses `task_type="content_build"` (retry + fallback); a teacher-chosen model keeps `task_type` `slide`/`lesson_plan` with `single_attempt=True` and is never swapped. `generate_structured` retries a Google 503/504 or per-minute 429 once after 4 s; a **daily-quota** 429 (`quotaId` contains `PerDay`) is not retried: the model is skipped until Google's `retryDelay` passes (`_exhausted_until`, in memory, cleared by a restart). Only when every route ran out of daily quota does it raise `DailyQuotaExhaustedError`, which `classify_generation_error` maps to `generation_quota_exhausted` with the reopen time. A success on a fallback route logs a warning on `lessonai.llm` naming each failed route with `describe_llm_error()` (exception type, HTTP code and status, e.g. `ServerError 503 UNAVAILABLE`). Pass `route_used=[]` to `generate_structured` to get back `{provider, model, fallback}` of the route that answered; the slides responses expose it as `built_with` (`WorkbenchBuildModel`, `None` when a mocked gateway reports nothing). The UI does not show it yet. `classify_generation_error` logs the real exception server-side. Tests that mock `llm_gateway.generate_structured` for the build step must answer `task_type == "content_deepen"` too (see `no_new_points` in `tests/test_workbench_slides.py`); patch `llm_gateway` at instance level, because a class-level patch is shadowed after any instance-level `monkeypatch` is undone.
- **Manual keyword unpacking in routes.** `lesson_plan.py`, `presentation.py`, `slides.py` unpack request attributes by hand (`topic=req.topic, ...`). Adding a field to `LessonRequest` or `OutlineRequest` means passing it explicitly in the route, in `services/generation/*.py`, and in the caller on the frontend. Some routes still accept raw `dict`, including `chat.py`.
- **Slide field fingerprinting and math scanning.** When adding a field to `SlideSchema` or `SlideDeckSchema`: (a) if it is a derived/ephemeral render field, add it to the ignore list in both `content_snapshot()` in `services/quality/content_quality.py` and `mutateDeck()` in `app/frontend/src/shared/storage/projectStore.js`; (b) if it is authored math/problem text, add it to `math_fields()` in `services/quality/content_quality.py` and `SOURCE_FIELDS` in `services/quality/visual_requirements.py`.
- **3D & Oxyz limits.** `geometry_scene.py` supports three polyhedra (`cube`, `square_pyramid_regular`, `square_pyramid_at_a` with net unfolding `#53`) and `oxyz` scenes (`point`, `vector`, `line`, `plane`, `sphere` with non-degeneracy checks `#54`). Legacy non-Grade-12 visuals (`arithmetic_sequence`, `inequality_system`) are retired (`#59`).
- **Frontend storage and build.** `projectStore.js` checks storage revisions during writes. Record evidence for quota exhaustion, concurrent tabs, and migration with real legacy teacher projects before closing M2. Previous builds reported a large `mathlive` chunk.
- **Bàn làm việc là giao diện duy nhất (#58, #59).** `src/features/workbench/` là giao diện mặc định và duy nhất của ứng dụng (bỏ công tắc chuyển giao diện cũ và các màn hình Studio bản 2 cũ). Khi mở hoặc nhập tệp JSON dự án bản 2 (`schema_version: 2`), `convertLegacyProjectToV3()` chuyển đổi sang Bài giảng bản 3 (`schema_version: 3`) với mọi hình ở trạng thái chờ xác nhận lại và giữ nguyên bản ghi bản 2 gốc trong IndexedDB. Nhãn "Đã xác nhận chuyên môn" phản ánh `deck.review_token` đã lưu; máy chủ kiểm tra lại chữ ký `signing.key` mỗi khi dùng tới.
- **Packaged fonts.** `src/features/workbench/fonts/` holds unmodified WOFF wrappers of the upstream Google Fonts TTFs (provenance and licence in `OFL.txt`). Do not subset or otherwise modify Source Serif 4: its copyright record reserves the font name "Source", so a modified copy could not keep that name.
- **Provider catalog is metadata-only so far (ADR 0015; no tracking issue — `#62` is the unrelated self-study MVP spec, do not cite it here again).** `core/provider_catalog.py` lists the 44 presets from `docs/architecture/provider-expansion-2026-12-02.md` plus `groq`, served read-only at `GET /api/v1/providers/catalog`. Most entries are `support_status: "planned"` or `"blocked-design"` — do not treat a listed preset as a working integration; only `google` and `groq` are `"existing"`. There is no `Connection`/`Assignment`, no `POST /providers/config`, no `secret_ref` storage. `llm/provider_errors.py` (`classify()`, `ErrorKind`) and `llm/retry_policy.py` (`decide()`) exist as standalone, fully tested decision logic but are **not wired into `llm/gateway.py` yet** — `generate_structured` still uses its own inline backoff/fallback heuristics from ADR 0014, unchanged; do not assume a 429/503 in the live gateway goes through `retry_policy.decide()`. The Google call itself IS extracted: `llm/adapters/gemini.py:call_gemini()` makes the one `generate_content` call and parses JSON (raises the SDK's own exception unchanged); `llm/gateway.py` still owns the retry loop, deadline, backoff `time.sleep`, tracing and `generation_metadata`. `llm/text_cleanup.py` holds `fix_latex_backslashes`/`strip_markdown_json_fence`, shared by the Gemini adapter and the still-inline Groq call path. `gateway.py` re-exports `to_gemini_response_schema`/`fix_latex_backslashes`/`strip_markdown_json_fence`/`call_gemini` for compatibility — import them from the new modules in new code. `llm/adapters/openai_chat.py:call_openai_chat()` exists and is contract-tested (fake client, `app/backend/tests/test_openai_chat_adapter.py`), but **not** live-verified: the one real call made (2026-12-03, `gpt-4o-mini`) hit `credit_balance_exhausted` on the key provided, not an adapter bug — `core/provider_catalog.py`'s `openai` preset stays `"contract-tested"` until a key with credit succeeds. Neither adapter is wired into `llm/gateway.py`'s routing (`get_active_routes`) yet — `openai` is not a selectable route for any `task_type`. `Connection`/`Assignment` config now exists (`core/provider_settings.py`, `GET`/`POST /api/v1/providers/config`, owner-gated, atomic file in `config_dir()` next to `signing.key`, with a `revision` that 409s on a stale write), and `llm/gateway.py:get_active_routes()` DOES read it now via `_assigned_routes()` — but only for the 4 assignable tasks (`outline`, `content_deepen`, `content_build`, `chat`; see `LLMGateway._ASSIGNABLE_TASKS`) and only when the Assignment resolves to a `google`/`groq` connection (`LLMGateway._DISPATCHABLE_PRESETS` — `openai` has no dispatch branch in `generate_structured` yet, so an Assignment pointing at it resolves to zero routes, not a hang). No Assignment row for a task, or `enabled: false`, falls through to the exact hardcoded table unchanged (every pre-existing test proves this — none needed a line changed). An Assignment that resolves to no usable route (secret env var unset, dead model) returns `[]`, which `generate_structured` turns into a clear "no route" error — it never silently falls back to the hardcoded table once a teacher has an enabled Assignment. `POST /api/v1/providers/check` only supports `mode="config_only"` (no network call ever); `mode="live"` is not implemented. `secret_ref` must be an env-var-shaped name (`^[A-Z_][A-Z0-9_]*$`) — the schema validator rejects a pasted API key outright. The UI panel exists now: `app/frontend/src/features/workbench/WorkbenchProviderSettings.jsx`, rendered inside the existing "Cài đặt" dialog (`Workbench.jsx`, below the legacy per-call `model_provider`/`model_id` form, which is a separate, unrelated localStorage preference — the two are not merged). It fetches `GET /api/v1/providers/catalog` and `GET /api/v1/providers/config` on mount (lazily, only while the dialog is open), lets a teacher add/edit/remove Connections (preset restricted to the `llm` capability; `secret_ref` is uppercased client-side but the server validator is still the only enforcement) and edit the 4 fixed Assignments, and saves via `POST /api/v1/providers/config` with `expected_revision`, surfacing a 409 `provider_config_conflict` as a plain error message (no auto-merge — the teacher reloads and reapplies). `app/frontend/src/shared/api/client.js`'s `postJson` owner-init regex now also matches `/api/v1/providers`. There is still no `mode="live"` check and no secret value entry UI (by design, ADR 0015) — the panel only ever writes a `secret_ref` env var name.
- **RAG runtime is empty until a human approves sources.** `reviewed_sources.json` has `"sources": []`; `approved_units()` quarantines unapproved units, so `/api/v1/curriculum/math12` and RAG return empty context. This is expected until the reviewer finishes a batch with `hash_version: 2`.

## 11. Keeping This File Honest
- A line here that disagrees with the code is a bug. Fix it in the same PR as the code change.
- Prefer function or symbol names over line numbers; line numbers rot.
- Do not add history ("this file used to exist"). Add only what an agent needs to act correctly now.
- Use verified GitHub issue numbers when linking gotchas to tracked work.
