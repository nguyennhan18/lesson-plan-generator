# LessonAI-5512: chạy từ thư mục gốc repo.
# Ghi đè biến khi cần, ví dụ: make test-backend PYTHON=python PYTEST_ARGS="-m 'not corpus_integration'"
PYTHON ?= app/backend/venv/bin/python
NPM ?= npm
PYTEST_ARGS ?=
# Console script của import-linter. Trên CI, nơi pip cài vào PATH: make lint LINT_IMPORTS=lint-imports
LINT_IMPORTS ?= app/backend/venv/bin/lint-imports

.PHONY: backend frontend demo-backend demo-frontend lint test test-backend test-frontend build

# Backend ở cổng 8000, tự nạp lại khi sửa app/backend/src.
backend:
	$(PYTHON) -m uvicorn lessonai.main:app --app-dir app/backend/src --reload --reload-dir app/backend/src --host 127.0.0.1 --port 8000

# Frontend (Vite) ở cổng 5173.
frontend:
	$(NPM) --prefix app/frontend run dev

# Demo tự học: phát lại phản hồi LLM thật đã ghi ngày 2026-12-03, không gọi model (services/self_study/replay.py).
# Chạy hai lệnh ở hai terminal rồi mở http://localhost:$(DEMO_PORT). Kho tác vụ và khoá ký riêng ở DEMO_CONFIG_DIR, không đụng cấu hình thật.
# Cổng 5173 bận thì chọn cổng khác cho CẢ HAI lệnh, ví dụ: make demo-backend DEMO_PORT=5175 và make demo-frontend DEMO_PORT=5175.
# Vite chạy --strictPort: cổng bận thì dừng và báo, không tự sang cổng khác mà máy chủ không cho phép (lỗi "Origin không được phép").
DEMO_CONFIG_DIR ?= /tmp/lessonai-demo
DEMO_PORT ?= 5173
# Bộ phản hồi đã ghi: 2026-12-03 (mặc định) hoặc loi-giang-2026-12-21 (prompt Cảnh v3, mỗi khối có Lời giảng).
DEMO_REPLAY_SET ?= 2026-12-03
demo-backend:
	mkdir -p $(DEMO_CONFIG_DIR)
	GEMINI_API_KEY= GROQ_API_KEY= OPENROUTER_API_KEY= LESSONAI_CONFIG_DIR=$(DEMO_CONFIG_DIR) LESSONAI_SELF_STUDY_PROVIDER=replay LESSONAI_SELF_STUDY_REPLAY_SET=$(DEMO_REPLAY_SET) LESSONAI_LOCAL_ORIGINS=http://localhost:$(DEMO_PORT),http://127.0.0.1:$(DEMO_PORT) $(PYTHON) -m uvicorn lessonai.main:app --app-dir app/backend/src --host 127.0.0.1 --port 8000

demo-frontend:
	VITE_LESSONAI_DEMO=replay $(NPM) --prefix app/frontend run dev -- --port $(DEMO_PORT) --strictPort

# Không gọi API LLM thật và ký bằng khoá tạm (AGENTS.md, Code Conventions).
test-backend:
	GEMINI_API_KEY= GROQ_API_KEY= OPENROUTER_API_KEY= LESSONAI_CONFIG_DIR="$$(mktemp -d)" PYTHONPATH=app/backend/src $(PYTHON) -m pytest -c app/backend/pyproject.toml app/backend/tests $(PYTEST_ARGS)

test-frontend:
	$(NPM) --prefix app/frontend test

test: test-backend test-frontend

# Luật tầng trong [tool.importlinter] của app/backend/pyproject.toml.
# Cần app/backend/requirements-dev.txt. Đừng gọi bằng `python -m importlinter.cli`:
# cách đó chỉ nạp module rồi thoát 0, tức cổng lint luôn xanh.
lint:
	PYTHONPATH=app/backend/src $(LINT_IMPORTS) app/backend/pyproject.toml

build:
	$(NPM) --prefix app/frontend run build
