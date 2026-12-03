# Graph Report - Lesson-Plan-Generator  (2026-11-27)

## Corpus Check
- 208 files · ~252,417 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 10 file(s) not represented in the graph (top: .woff 4, (none) 3, .css 2)

## Summary
- 2483 nodes · 6265 edges · 107 communities (93 shown, 14 thin omitted)
- Extraction: 91% EXTRACTED · 9% INFERRED · 0% AMBIGUOUS · INFERRED: 585 edges (avg confidence: 0.88)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Math Spec Verification & Workers
- Domain Terms: Lesson & Workbench Vocabulary
- Export Routes: DOCX/PPTX/Dual Package
- RAG Tooling & Retrieval Fixtures
- Slide Generation Routes
- Quality Check & Expert Confirmation Routes
- Workbench UI Design Concepts
- Slide Canvas & Figure Rendering (Frontend)
- Slide Deck Schemas
- Project Storage (IndexedDB) & Workbench Actions
- Vietnamese Domain Glossary
- LLM Gateway Tracing (Langfuse)
- RAG Content Units & Source Approval Registry
- Confirmation Signing Key Tests
- Workbench Editor Components
- Workbench Actions: Core Operations
- AGENTS.md Handbook Sections
- Presentation/Outline API Routes
- DOCX Exporter (LaTeX/OMML)
- LLM Gateway Core (Gemini Schema Cleaning)
- Lesson Project Data Model (Frontend)
- Content Quality & Visual Requirements
- Theorem/Equation Validation Service
- Pedagogical RAG Historical Plan
- Dual-Package Export & Workbench Contracts
- Temp File Cleaner Utility
- Analytics Service (Grade Statistics)
- Acceptance Gates & Milestones
- Curriculum API & Registry
- Math Expression AST & Budget
- Cổng toán (Math Gate) Historical Plan v2
- Retired Geometry/Validation Routes
- RAG Hybrid Retriever
- Workbench Slides Schemas
- 3D Geometry & Math Worker Decisions
- Math 12 Benchmark Cases
- Pedagogical RAG Architecture Docs
- Backend Dependency Pins
- Chat/Copilot API Routes
- Lesson Plan Generation Route
- Owner Session & Copilot Service
- Hashing & Signing Core
- Document Parser Common Utilities
- Repository Layering Architecture Docs
- Import Linter Layering Contract
- Office Math (OMML/LaTeX) Parser
- System Health & Cleanup Routes
- DOCX Parser
- Lesson Activity Schemas & Prompt Chain Tests
- Deck Lint Tooling
- Office Document Parser Tests
- Gemini Provider & Data README
- Remediation Workflow Tests
- Frontend App Entry & LaTeX Validator
- Frontend Architecture Design Docs
- Job Runner (Spawn Workers)
- RAG Fixture Validation Docs
- Math Expert Prompt: Claim Checks
- Multi-Role Generation Design Decisions
- Pedagogical RAG Context Builder Tests
- CI Workflow Configuration
- Lesson Plan Generation Schemas
- Math Spec Verify Tests
- Packaged Fonts (OFL License)
- Math Expert Role & Prompt Design
- LaTeX Table Cleaning & Data Build Script
- Content Block Schemas
- Frontend Dev Dependencies
- Math Repair Loop Design Decisions
- API Contract Docs (Owner/Chat Endpoints)
- Data Inventory Scripts
- GitHub Issue Tracker Docs
- Document Ingest Routes
- README Index Docs
- Role Prompt Specs & Workbench Lesson Plan
- Schema Validators (Pydantic model_validator)
- Workbench Outline Tests
- Outline Contract Validation
- Workbench Feature Tests
- Workbench Slides Tests
- GDrive KNTT12 Slide Parser Script
- Visuals API Routes
- Langfuse Fake Client Test Helpers
- Frontend Runtime Dependencies
- Benchmark Baseline & Source Review Scripts
- Infra README & Progress Notes
- Benchmark Suite Runner Script
- Import Linter Dev Dependencies
- Playwright E2E Spec Helpers
- Frontend npm Scripts
- GDrive XML Fetch Script
- LaTeX-to-SymPy Cleaning Helpers
- Playwright Config
- Vite Config & Plugin
- Backend Package Metadata

## God Nodes (most connected - your core abstractions)
1. `createWorkbenchActions()` - 59 edges
2. `PROGRESS.md - project progress and remediation tracker` - 42 edges
3. `SlideDeckSchema` - 41 edges
4. `AGENTS.md (AI agent working handbook for LessonAI-5512)` - 36 edges
5. `LessonPlanSchema` - 35 edges
6. `normalizeLesson()` - 33 edges
7. `VisualError` - 30 edges
8. `export_slide_deck_to_pptx()` - 28 edges
9. `export_workbench_pptx()` - 27 edges
10. `Math12HybridRetriever` - 27 edges

## Surprising Connections (you probably didn't know these)
- `Chaos testing plan (happy path, provider 1 fails, all providers fail)` --semantically_similar_to--> `Zero-Fallback policy`  [INFERRED] [semantically similar]
  project-management/phases/historical/plan_multi_provider.md → README.md
- `Guiding principles (data first, never export wrong math, vertical slices, measurable, rollback flag)` --semantically_similar_to--> `Zero-Fallback policy`  [INFERRED] [semantically similar]
  project-management/phases/historical/plan_v2.md → README.md
- `Canvas Editor workspace (/presentation/[id], 3-column layout)` --semantically_similar_to--> `Bàn làm việc is the only UI (#58, #59)`  [INFERRED] [semantically similar]
  docs/architecture/frontend-architecture.md → AGENTS.md
- `Zustand store usePresentationState (slides, currentSlideId, theme, zoom)` --semantically_similar_to--> `App.jsx single session state container (no second store in features)`  [INFERRED] [semantically similar]
  docs/architecture/frontend-architecture.md → AGENTS.md
- `POST /api/v1/chat/apply-patch (compare-and-swap)` --semantically_similar_to--> `Browser IndexedDB storage (lessonai-projects) and v2->v3 conversion`  [INFERRED] [semantically similar]
  docs/architecture/api-dict-contracts.md → AGENTS.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Bài giảng composition (Dàn ý, Kế hoạch bài dạy, Bộ slide)** — glossary_bài_giảng, glossary_dàn_ý, glossary_kế_hoạch_bài_dạy, glossary_bộ_slide [EXTRACTED 1.00]
- **Math claim verification statuses under the Cổng toán** — glossary_cổng_toán, glossary_verified, glossary_unverified, glossary_failed, glossary_teacher_approved [EXTRACTED 1.00]
- **Content validation and export pipeline** — readme_r_ep_confirm, readme_r_ep_check, readme_r_ep_approve, dual_package_export [EXTRACTED 1.00]
- **Nam Vai tro sinh noi dung (ADR 0010)** — role_nguoi_lap_dan_y, role_chuyen_gia_toan, role_nguoi_dung_slide, role_nguoi_soan_ke_hoach_bai_day, role_phan_bien [EXTRACTED 1.00]
- **Thu tu tang backend do import-linter cuong che (ADR 0011)** — layer_api_tooling, layer_exporters, layer_services, layer_llm_rag_parsers_prompts, layer_schemas, layer_core_utils [EXTRACTED 1.00]
- **Nam nhan triage chuan** — triage_label_needs_triage, triage_label_needs_info, triage_label_ready_for_agent, triage_label_ready_for_human, triage_label_wontfix [EXTRACTED 1.00]
- **Role orchestrator five stages (outline, math, slides, lesson_plan, review)** — docs_architecture_role_orchestrator_design_stage_outline, docs_architecture_role_orchestrator_design_stage_math, docs_architecture_role_orchestrator_design_stage_slides, docs_architecture_role_orchestrator_design_stage_lesson_plan, docs_architecture_role_orchestrator_design_stage_review [EXTRACTED 1.00]
- **Quantum Studio five specialised dashboards** — docs_design_thiet_ke_giao_dien_stitch_quantum_studio_s_screen1, docs_design_thiet_ke_giao_dien_stitch_quantum_studio_s_screen2, docs_design_thiet_ke_giao_dien_stitch_quantum_studio_s_screen3, docs_design_thiet_ke_giao_dien_stitch_quantum_studio_s_screen4, docs_design_thiet_ke_giao_dien_stitch_quantum_studio_s_screen5 [EXTRACTED 1.00]
- **Human-gated blockers keeping M1-M5 open** — project_management_progress_pg_b_math, project_management_progress_pg_b_rag, project_management_progress_pg_b_m2, project_management_progress_pg_b_m4, project_management_progress_pg_b_m5 [EXTRACTED 1.00]

## Communities (107 total, 14 thin omitted)

### Community 0 - "Math Spec Verification & Workers"
Cohesion: 0.06
Nodes (49): verify(), ClaimResult, ClaimStatement, MathClaim, MathFunction, MathSpecVerifyRequest, MathSpecVerifyResponse, VerificationCheck (+41 more)

### Community 1 - "Domain Terms: Lesson & Workbench Vocabulary"
Cohesion: 0.06
Nodes (63): Ngân sách 12 lượt gọi AI cho mỗi Bài giảng (~6 mỗi nhà cung cấp), Bài giảng, Bản soạn của giáo viên (giữ nguyên khi lỗi), Bảng biến thiên (variation table, gồm bảng xét dấu), Bố cục mẫu (do AI chọn), Bộ slide (slide deck), Tiến trình con có giới hạn (bounded subprocess), Xác nhận dữ kiện gắn với Mục dàn ý (không gắn với Slide) (+55 more)

### Community 2 - "Export Routes: DOCX/PPTX/Dual Package"
Cohesion: 0.05
Nodes (33): export_docx_endpoint(), export_dual_package_endpoint(), export_slide_endpoint(), export_workbench_pptx_endpoint(), SigningKeyUnavailable, export_lesson_plan_to_docx(), _extract_slide_deck_elements(), synchronize_lesson_and_slide_deck() (+25 more)

### Community 3 - "RAG Tooling & Retrieval Fixtures"
Cohesion: 0.06
Nodes (43): check_files(), main(), unit_id(), verify(), _choice_value(), _content_hash(), _extract_function(), _is_nonnegative_rational() (+35 more)

### Community 4 - "Slide Generation Routes"
Cohesion: 0.07
Nodes (21): enrich_slide_endpoint(), generate_slide_endpoint(), render_chart_endpoint(), ExpressionProcessingUnavailable, serialized_render(), build_slide_header(), _plain(), _cached_render() (+13 more)

### Community 5 - "Quality Check & Expert Confirmation Routes"
Cohesion: 0.10
Nodes (28): approve_lesson_plan(), approve_workbench(), check(), check_lesson_plan(), check_workbench(), fingerprint(), LessonQualityReport, LessonReviewRequest (+20 more)

### Community 6 - "Workbench UI Design Concepts"
Cohesion: 0.07
Nodes (45): AI provider/model settings and class analytics in side menu (#46), index.html (Vite entry page), Body classes: dark bg-[#050811], overflow-hidden, select-none, div#root and module script /src/main.jsx, Page title "Quantum Studio - React 19 & Three.js (CV 5512)", Canvas element editing (double-click edit, LaTeX editor, add/remove elements, image magic-byte check) (#48), Cong van 5512 lesson-plan standard (4 activities, YCCD), docs/design/DESIGN.md (visual system and tokens) (+37 more)

### Community 7 - "Slide Canvas & Figure Rendering (Frontend)"
Cohesion: 0.09
Nodes (39): ElementContent(), FIGURE_TYPES, FigureBody(), findSlideVisual(), INLINE_EDITABLE_TYPES, isElementShownInPresentation(), QuizBody(), SlideCanvas() (+31 more)

### Community 8 - "Slide Deck Schemas"
Cohesion: 0.14
Nodes (20): SlideNarrativeDeckSchema, SlideNarrativeItem, SlideRepairBatchSchema, SlideVisualQuizBatchSchema, SlideVisualQuizItem, ChartSpec, ChartType, ClassProficiency (+12 more)

### Community 9 - "Project Storage (IndexedDB) & Workbench Actions"
Cohesion: 0.08
Nodes (33): exportLesson(), lessonFileName(), LEVEL_CODE_BY_LABEL, LessonDataError, lessonVersionProblem(), listLessons(), loadLesson(), readLessonFile() (+25 more)

### Community 10 - "Vietnamese Domain Glossary"
Cohesion: 0.08
Nodes (40): 3D and Oxyz limits (three polyhedra + oxyz scenes), Repository directory structure map, POST /api/v1/visuals/confirm, Visual kinds for confirm (function_plot, arithmetic_sequence, inequality_system, geometry), O6.1 Geometry deferred out of the first demo, Stage dependency graph (outline -> math -> slides; lesson_plan; review), Stage lesson_plan (Người soạn KHBD), Stage math (Chuyên gia toán via Cổng toán) (+32 more)

### Community 11 - "LLM Gateway Tracing (Langfuse)"
Cohesion: 0.10
Nodes (16): _enabled(), extract_usage_details(), flush(), Generation, _get_client(), ObservationHandle, _observe_context(), observe_evaluator() (+8 more)

### Community 12 - "RAG Content Units & Source Approval Registry"
Cohesion: 0.12
Nodes (25): approval_identity(), asset_manifest(), _atomic_write_json(), _backup_path(), _canonical_content(), _corrupt_backup_path(), _default_registry(), load_approval_registry() (+17 more)

### Community 13 - "Confirmation Signing Key Tests"
Cohesion: 0.10
Nodes (30): api(), approve_deck(), approve_plan(), config_dir(), confirm_figure(), confirm_for_item(), confirm_plot(), deck() (+22 more)

### Community 14 - "Workbench Editor Components"
Cohesion: 0.10
Nodes (34): AnalyticsScreen(), gradeGroups(), LessonPlanEditor(), OutlineRequest(), ELEMENT_TYPE_LABELS, AddItem(), AssistantPanel(), FileMenu() (+26 more)

### Community 15 - "Workbench Actions: Core Operations"
Cohesion: 0.11
Nodes (37): createWorkbenchActions(), addElement(), addItem(), addVisualToItem(), applyAssistantPatch(), approveDeckQuality(), askAssistant(), buildSlides() (+29 more)

### Community 16 - "AGENTS.md Handbook Sections"
Cohesion: 0.09
Nodes (34): AGENTS.md (AI agent working handbook for LessonAI-5512), Acceptance gate (5 points) and milestones M1-M5, App.jsx single session state container (no second store in features), Boundaries: Always / Ask first / Never, Config and secrets (.env, LESSONAI_* env vars, API keys), corpus_integration pytest marker (four retriever tests need local corpus), Deterministic tests rule (blank API keys, temp LESSONAI_CONFIG_DIR), Error contract {detail:{code,message,request_id}} + X-Request-ID (+26 more)

### Community 17 - "Presentation/Outline API Routes"
Cohesion: 0.12
Nodes (23): Manual keyword unpacking in routes gotcha, build_workbench_lesson_plan(), build_workbench_slides(), generate_outline_endpoint(), generate_workbench_outline(), identify_workbench_lesson(), regenerate_workbench_item(), classify_generation_error() (+15 more)

### Community 18 - "DOCX Exporter (LaTeX/OMML)"
Cohesion: 0.07
Nodes (12): add_text_with_latex(), convert_latex_to_omml(), export_lesson_plan_to_docx_file(), repair_latex_code(), set_cell_background(), set_cell_margins(), _append_pptx_text_with_omml(), _append_table_pages() (+4 more)

### Community 19 - "LLM Gateway Core (Gemini Schema Cleaning)"
Cohesion: 0.07
Nodes (7): _clean_gemini_schema_node(), fix_latex_backslashes(), LLMGateway, ProviderRoute, strip_markdown_json_fence(), to_gemini_response_schema(), test_gateway_single_attempt_does_not_retry_groq_json_error()

### Community 20 - "Lesson Project Data Model (Frontend)"
Cohesion: 0.14
Nodes (35): addItemVisual(), addSlideElement(), convertLegacyProjectToV3(), detectElementOverflow(), ELEMENT_TYPES, EXPRESSION_KINDS, fail(), FIGURE_TYPES (+27 more)

### Community 21 - "Content Quality & Visual Requirements"
Cohesion: 0.14
Nodes (22): Slide field fingerprinting and math scanning rule, checked_requirement(), checked_slide_requirement(), confirm_requirement(), ConfirmationKeyChanged, requirement_scope(), Scope, _validate_graph_spec() (+14 more)

### Community 22 - "Theorem/Equation Validation Service"
Cohesion: 0.10
Nodes (15): math_fields(), AITheoremAuditResult, audit_slide_deck(), audit_theorems_with_ai(), check_algebraic_equality_chain(), check_equation_equivalence_steps(), check_textbook_theorems_in_slide(), check_vietnamese_spelling_in_slide() (+7 more)

### Community 23 - "Pedagogical RAG Historical Plan"
Cohesion: 0.08
Nodes (31): pdf2xml slide corpus ingestion and structural cleaning, plan_math12_pedagogical_rag.md - historical 5-phase Math 12 + RAG plan, PedagogicalContextBuilder (assembles prompt block and source_refs), math12_ct2018.json curriculum framework (7 chapters, 19 lessons, YCCD), enrich_questions_from_slides script (Chapter 3 questions 2 -> 27), Retrieval-based fallback (assemble deck from corpus when LLM fails), Five-phase plan: data sync, scope lock, Pedagogical RAG layer, pipeline upgrade, API/UI/tests (marked complete, 270/270 tests), Math 12 question bank for RAG (869 -> 894 items, worked_solution_steps, distractor_rationale) (+23 more)

### Community 24 - "Dual-Package Export & Workbench Contracts"
Cohesion: 0.11
Nodes (28): Approved Outline Contract, BodyLimitMiddleware (16 MiB body, 15 s receive limit), DOCX / PPTX / Dual-Package ZIP export (MANIFEST.txt, SHA-256), HMAC expert-confirmation review token (quality/approve, status ready), IndexedDB project store lessonai-projects (_storage_revision CAS, JSON backup), convertLegacyProjectToV3 keeping the original v2 record (#58), Bai giang schema_version 3 store and normalizeLesson (#38), LessonAI-5512 local teaching studio (+20 more)

### Community 25 - "Temp File Cleaner Utility"
Cohesion: 0.10
Nodes (5): clean_expired_temp_files(), CleaningReport, get_temp_storage_stats(), TempFileCleaner, TempStatsReport

### Community 26 - "Analytics Service (Grade Statistics)"
Cohesion: 0.11
Nodes (12): classify_class_proficiency(), classify_grade_sheet(), ClassProficiencyResult, compute_grade_statistics(), _compute_percentile(), _evaluate_individual_students(), extract_scores(), _extract_scores_from_rows() (+4 more)

### Community 27 - "Acceptance Gates & Milestones"
Cohesion: 0.12
Nodes (25): OpenAPI contract lock (tests/fixtures/api_contract.json), Human-gated acceptance items (teacher sign-off, source reviewer, device acceptance), Retired 410 Gone endpoints (presentation/outline, slide/generate, validation/audit-deck, rag/preview, geometry/*), Handover milestones M0-M5 (M1-M4 pending acceptance, M5 open), Phase 5 API and UI (/api/v1/curriculum/math12, /api/v1/rag/preview, RAG badges), PROGRESS.md - project progress and remediation tracker, Blocker: IndexedDB quota, multi-tab and legacy-migration evidence (MISSING), Blocker: signed record on real projector and real Office (MISSING) (+17 more)

### Community 28 - "Curriculum API & Registry"
Cohesion: 0.10
Nodes (4): get_math12_curriculum_endpoint(), preview_rag_materials_endpoint(), CurriculumRegistry, SimpleBM25

### Community 29 - "Math Expression AST & Budget"
Cohesion: 0.15
Nodes (10): _error(), ExpressionBudget, ExpressionNode, _inspect_tree(), _LatexAdapter, _limit(), parse_expression(), ParsedExpression (+2 more)

### Community 30 - "Cổng toán (Math Gate) Historical Plan v2"
Cohesion: 0.09
Nodes (26): Cổng toán (math gate), plan_v2.md - historical slide-pipeline re-architecture plan v2, Deck builder with deterministic and LLM SlotFiller plus shared validator, Diagnosis of slide defects S2-S5 and the four-box grid root cause, Definition of Done (golden set lint pass, 10-slide Bai 1, teacher rating >= 4/5), Math engine (safe_parse, test-point sign analysis, self-verification, None when unsure), Decision gates G1 (PPTX usable), G2 (SymPy parse rate), G3 (formulas in PPTX), deck_lint rules and metrics (+18 more)

### Community 31 - "Retired Geometry/Validation Routes"
Cohesion: 0.09
Nodes (7): audit_deck_endpoint(), create_app(), lifespan(), CopilotOutput, close_runner(), test_copilot_proposal_ownership_revision_idempotence_reset(), test_foreign_origin_and_unsigned_sessions_rejected()

### Community 32 - "RAG Hybrid Retriever"
Cohesion: 0.15
Nodes (4): approved_units(), Math12HybridRetriever, tokenize(), main()

### Community 33 - "Workbench Slides Schemas"
Cohesion: 0.18
Nodes (18): GeneratedQuizContent, GeneratedSlideContent, GeneratedSlideDeck, GeneratedTableContent, WorkbenchApprovedOutline, WorkbenchApprovedOutlineItem, WorkbenchItemSlidesRequest, WorkbenchSlide (+10 more)

### Community 34 - "3D Geometry & Math Worker Decisions"
Cohesion: 0.09
Nodes (27): 3D construction by two clicks (diagonal, perpendicular foot, cross-section), 1-click camera presets (textbook isometric 35 degrees, top, front), Canonical 3D scene builder (cube, regular square pyramid, pyramid SA perpendicular to base), Bounded JobRunner (multiprocessing spawn workers, RLIMIT_AS/CPU on Linux), Pure-AST math expression parser (ExpressionBudget, no eval), Math worker (AST parse + SymPy arithmetic equality), Office ingestion (.docx/.pptx/.xlsx) with size and entry limits, DECISIONS.md - architecture decision log (+19 more)

### Community 35 - "Math 12 Benchmark Cases"
Cohesion: 0.11
Nodes (27): Phạm vi benchmark và triage đầu tiên (docs/rag), M12-C1-B1: Don dieu, cuc tri; thay doi gia thiet (VALID-01, FAULTY-01, CONTRA-02), M12-C1-B2: GTLN/GTNN, dieu kien can (UNDER-02), M12-C1-B3: Tiem can, bao toan mien xac dinh (VALID-02, UNDER-01), M12-C2-B1: Vecto khong gian, hinh lap phuong (VALID-03, CONTRA-01), M12-C3-B1: Khoang bien thien, khoang tu phan vi (FAULTY-03), M12-C4-B1: Nguyen ham, dong nhat thuc (FAULTY-02), M12-C4-B2: Bieu thuc vuot gioi han, dau vao doc hai (OOS-02) (+19 more)

### Community 36 - "Pedagogical RAG Architecture Docs"
Cohesion: 0.15
Nodes (25): RAG runtime empty until a human approves sources (reviewed_sources.json), build_math_prompt user-prompt builder (JSON payload, low temperature, response_schema), RAG attribution badges (source_refs shown in presentation stage and editor), ContextBuilder (packs YCCĐ, few-shot and source_refs into the prompt), CurriculumRegistry (curriculum_registry.py), Dynamic Retrieval Fallback (fallback.py builds offline lesson plan and 8-slide deck), End-to-end workflow (infer lesson -> retrieve -> build context -> LLM -> fallback), GET /api/v1/curriculum/math12 (framework enriched with RAG counts) (+17 more)

### Community 37 - "Backend Dependency Pins"
Cohesion: 0.14
Nodes (25): requirements.txt (backend runtime dependency floors), requirements-lock.txt (exact runtime pins), Core pins (fastapi 0.141.1, pydantic 2.13.4, sympy 1.14.0, python-pptx 1.0.2, python-docx 1.2.0, openai 3.3.1, google-genai 2.20.0), langfuse==5.2.0 pin, opentelemetry-* 1.45.2 / 0.66b2 stack plus protobuf, backoff, wrapt, googleapis-common-protos, Security pins certifi 2026.10.23, pyasn1 0.6.5, urllib3 2.8.0, fastapi>=0.100.0, google-genai>=0.1.0 (+17 more)

### Community 38 - "Chat/Copilot API Routes"
Cohesion: 0.13
Nodes (14): apply(), create_session(), history(), interact(), reset(), workbench_assistant(), GeneratedQuizOption, AssistantElementChange (+6 more)

### Community 39 - "Lesson Plan Generation Route"
Cohesion: 0.13
Nodes (11): generate_lesson_plan_endpoint(), GenerationMetadata, ExecutionSteps, LessonGenerationResponse, LessonRequest, OutlineRequest, OutlineResponse, OutlineSlideItem (+3 more)

### Community 40 - "Owner Session & Copilot Service"
Cohesion: 0.16
Nodes (13): approve(), create_owner(), require_owner(), apply(), history(), interact(), new_session(), reset() (+5 more)

### Community 41 - "Hashing & Signing Core"
Cohesion: 0.14
Nodes (12): canonical(), config_dir(), _create(), InvalidToken, _key_id(), key_path(), KeyChanged, _mac() (+4 more)

### Community 42 - "Document Parser Common Utilities"
Cohesion: 0.16
Nodes (11): clean_text(), ParsedDocumentResponse, read_source(), Source, _extract_shapes_text(), _extract_table(), _get_notes(), _get_pptx_paragraph_text() (+3 more)

### Community 43 - "Repository Layering Architecture Docs"
Cohesion: 0.16
Nodes (22): Backend layering contract (import-linter), docs/architecture/repository.md, Backend directory responsibilities (lessonai/ packages), Data directories and Git tracking table, LaTeX algebra verification still disabled (latex_to_sympy_expr returns None -> algebra_unverified), Layering surprises: exporters above services; jobs.py in services, Package api/routes (14 routers), Package exporters (+14 more)

### Community 44 - "Import Linter Layering Contract"
Cohesion: 0.15
Nodes (21): app/backend/pyproject.toml, ADR 0011: luật tầng do máy cưỡng chế, Issue #59 (Bàn làm việc thay giao diện cũ), ignore_imports còn một dòng: schemas.schemas -> rag.curriculum_registry, import-linter (lint-imports), Tang api | tooling, Tang core | utils, Tang exporters (+13 more)

### Community 45 - "Office Math (OMML/LaTeX) Parser"
Cohesion: 0.14
Nodes (14): extract_docx_paragraph_text(), _traverse(), extract_pptx_paragraph_text(), omml_to_latex(), convert(), test_omml_accent_vector_and_hat(), test_omml_delimiter_parentheses_and_cases(), test_omml_empty_raises_value_error() (+6 more)

### Community 46 - "System Health & Cleanup Routes"
Cohesion: 0.12
Nodes (7): clean_temp_files_endpoint(), cleanup_memory_endpoint(), get_temp_stats_endpoint(), health_check(), root(), ui_page(), configure_logging()

### Community 47 - "DOCX Parser"
Cohesion: 0.14
Nodes (7): _dedupe_row_cells(), _detect_title(), _get_docx_paragraph_text(), _iter_block_items(), parse_docx(), Source, _table_to_rows()

### Community 48 - "Lesson Activity Schemas & Prompt Chain Tests"
Cohesion: 0.16
Nodes (13): LessonActivitiesPayload, LessonRepairPayload, LessonActivity, _make_sample_blueprint(), _make_valid_activities(), test_lesson_plan_conditional_role3_repair_triggered_on_gate2_failure(), mock_generate_structured(), test_lesson_plan_forwards_approved_outline_to_every_role() (+5 more)

### Community 49 - "Deck Lint Tooling"
Cohesion: 0.16
Nodes (9): check_latex_syntax(), is_divider_slide(), is_fragment_line(), lint_deck(), lint_slide(), _slide_has_visual(), _to_dict(), _clean_line_glyphs() (+1 more)

### Community 50 - "Office Document Parser Tests"
Cohesion: 0.09
Nodes (9): generated_office_fixtures(), test_clean_text(), test_ingest_api_invalid_extension_and_empty_file(), test_ingest_api_upload_docx_and_pptx(), test_parse_docx_real_file(), test_parse_docx_with_office_math_integration(), test_parse_pptx_real_file(), test_parse_pptx_with_office_math_integration() (+1 more)

### Community 51 - "Gemini Provider & Data README"
Cohesion: 0.14
Nodes (21): openai>=1.50.0, data/README.md (data directory layout), data/fixtures: small Golden Set, git-tracked, data/processed: experimental pipeline output, git-ignored, data/raw: original materials, git-ignored, app/backend/data: canonical runtime data (do not edit in parallel with raw/), Google Gemini provider, Known issue: Gemini schema cleaner strips additionalProperties/discriminator and merges oneOf into anyOf (+13 more)

### Community 52 - "Remediation Workflow Tests"
Cohesion: 0.10
Nodes (9): api(), deck(), test_approval_identity_rejects_version_and_asset_changes(), test_contract_preserves_legacy_source_and_unknown_blocks(), test_corrupted_registry_is_preserved_and_fail_closed(), test_export_fails_explicitly_when_formula_cannot_be_inserted(), test_generation_error_classification_across_exception_chain(), test_generation_failure_returns_no_sample() (+1 more)

### Community 53 - "Frontend App Entry & LaTeX Validator"
Cohesion: 0.15
Nodes (17): App(), emptyWorkbench(), readStoredSettings(), rootElement, checkBraceBalance(), checkEnvironmentBalance(), checkUnfilledPlaceholders(), translateKatexErrorToVietnamese() (+9 more)

### Community 54 - "Frontend Architecture Design Docs"
Cohesion: 0.14
Nodes (22): AntV Infographic via <INFOGRAPHIC> tag, Canvas Editor workspace (/presentation/[id], 3-column layout), Dashboard workspace (/presentation, PresentationDashboard), Debounced optimistic sync (useDebouncedSave 600 ms -> updatePresentation -> PostgreSQL), Apache ECharts charts via <CHART> tag (20+ chart types), Developer guide: add a new slide block/plugin in 5 steps, Input data pipeline (prompt -> outline stream -> generate XML stream -> parse -> render), Lecture recording with webcam overlay (+14 more)

### Community 55 - "Job Runner (Spawn Workers)"
Cohesion: 0.17
Nodes (8): _entry(), JobError, JobRunner, read_office_provenance(), execute(), inspect_office(), office_assets(), test_upload_rejects_zip_traversal_and_limits()

### Community 56 - "RAG Fixture Validation Docs"
Cohesion: 0.19
Nodes (18): Retriever cau hoi BM25 (lessonai-question-bm25-quality, QUESTION_RETRIEVAL_VERSION 2, retrieve_questions min_bm25), Bang chung CI GitHub Actions cho RAG fixture tests (commit 9980026, 63c8086, 7129f62), docs/rag/rag-performance-investigation.md (RAG latency investigation 2026-11-14), Validator fixture truy hoi (Fixture va Manifest, lessonai.tooling.retrieval_fixture), Config fixture bat buoc: algorithm, embedding, index_data_sha256, top_k, min_bm25, tie_break=unit_id_ascending (score_threshold bi tu choi), Ma loi tinh FIXTURE_* va ENVIRONMENT_IO, index_data_sha256 (SHA-256 JSON compact cua source_hash cau hoi theo thu tu nap), manifest_corpus_check (doi chieu manifest voi corpus that, FIXTURE_MANIFEST_STALE) (+10 more)

### Community 57 - "Math Expert Prompt: Claim Checks"
Cohesion: 0.13
Nodes (21): ClaimKind literals (derivative, real_roots, critical_points, extremum, monotonic_interval, parameter_range, exclusion, solution_step), Doubts (Nghi vấn) about outline or math_intent, ExpertClaim (id, kind, expression, applies_when, used_in, statement_vi), MathExpertOutput (function, claims, doubts), ParamInterval (parameter, lower/upper bounds, closedness), Check derivative_polynomial_identity v1 (#20), Check derivative_sign_factorized v1 (#22), Check domain_exclusion_completeness v1 (#23) (+13 more)

### Community 58 - "Multi-Role Generation Design Decisions"
Cohesion: 0.20
Nodes (21): multi-role-generation-decisions.md (multi-role generation design decisions D1-D13, O2-O7), Current code capabilities vs demo gaps (_verify, _plot, geometry_scene), D13. One model/provider for all roles in the demo, D3. Changing the formula during Trình chiếu (teacher preview + confirm), D5. Scope of the shared calculator (no per-lesson function), D6. Feedback when dragging a parameter (no LLM call), D7. Dependency from displayed content to math_spec by ID and hash, D8. Immutable versioned hand-off between roles (+13 more)

### Community 59 - "Pedagogical RAG Context Builder Tests"
Cohesion: 0.13
Nodes (9): PedagogicalContextBuilder, isolated_approved_test_lessons(), retriever(), test_differentiation_by_proficiency(), test_hard_metadata_filtering(), test_pedagogical_context_builder_lesson_plan(), test_pedagogical_context_builder_slide_deck(), test_retrieval_latency_under_30ms() (+1 more)

### Community 60 - "CI Workflow Configuration"
Cohesion: 0.12
Nodes (19): runs-on, steps, runs-on, steps, jobs, backend, frontend, name (+11 more)

### Community 61 - "Lesson Plan Generation Schemas"
Cohesion: 0.20
Nodes (9): ActivityBlueprintItem, LessonBlueprintSchema, _apply_repair_payload(), _assemble_plan(), _coerce_to_blueprint(), generate_lesson_plan(), _validate_and_normalize_blueprint(), validate_5512_lesson_plan() (+1 more)

### Community 62 - "Math Spec Verify Tests"
Cohesion: 0.18
Nodes (14): test_claim_hash_changes_with_claim_content_and_function(), test_claim_kind_without_check_is_unverified_for_teacher_review(), test_correct_derivative_label_of_demo_function_is_verified_with_record(), test_label_matching_derivative_at_sample_points_is_still_failed(), test_non_polynomial_function_is_unverified_not_failed(), test_parameter_interval_safety_and_domain_exclusions(), test_polynomial_above_declared_degree_is_unverified(), test_real_roots_proven_and_complete_across_all_three_regimes_of_a() (+6 more)

### Community 63 - "Packaged Fonts (OFL License)"
Cohesion: 0.16
Nodes (15): OFL.txt (packaged fonts provenance and SIL OFL 1.1), Be Vietnam Pro (Regular, Medium, SemiBold), SIL Open Font License 1.1, Provenance: google/fonts commit 83c62e30d87daa70216dab6b984d00d20d96d585, Source Serif 4 (variable), Responsive breakpoints from 2xl 1536px down to xs 600px, Component tokens (button-primary/outline/pill-soft, text-input, pricing-card, nav-pill, segmented-control, footer), Do's and Don'ts rules (+7 more)

### Community 64 - "Math Expert Role & Prompt Design"
Cohesion: 0.16
Nodes (14): math-expert-prompt-draft.md (Math Expert role prompt draft), Vai trò Chuyên gia toán (Math Expert role, proposed), Open decisions QĐ-M1..QĐ-M5 for the project owner, System prompt math_expert@0.1, D4. Math intent approved at the outline, O3.9 Structured math_intent at the outline (math_focus kept), role-orchestrator-design.md (Role orchestrator prompt-chaining design, proposed), Call budget (<=12 calls per lesson, ~6 per provider; counted from client role_runs) (+6 more)

### Community 65 - "LaTeX Table Cleaning & Data Build Script"
Cohesion: 0.19
Nodes (7): clean_latex_table_environment(), build_quiz_options_with_rationale(), build_worked_steps_from_solution(), classify_question_to_lesson(), clean_slide_lines(), main(), normalize_latex_delimiters()

### Community 66 - "Content Block Schemas"
Cohesion: 0.19
Nodes (7): Block, FormulaBlock, ImageBlock, table_rows(), TableBlock, TextBlock, block_errors()

### Community 67 - "Frontend Dev Dependencies"
Cohesion: 0.15
Nodes (17): devDependencies, autoprefixer@^10.4.20, postcss@^8.4.49, tailwindcss@^3.4.15, @types/react@^19.0.0, @types/react-dom@^19.0.0, @types/three@^0.170.0, name (+9 more)

### Community 68 - "Math Repair Loop Design Decisions"
Cohesion: 0.24
Nodes (17): Code pre-checks before the Cổng toán (family match, parse, unique ids, case coverage), Repair loop (max 2 rounds, only failed claims revised), D10. Repair round limit (max two rounds), D12. Verification gate for dynamic math labels in the demo, D1. Cổng kiểm tra math_spec (per-claim status, repair <=2 rounds, unverified goes to teacher), D2. Meaning and validity of verified (per-claim, declared scope, hash-bound), D9. Critic role cannot edit other roles' results, O2.7 Items without a checker (unverified, to teacher) (+9 more)

### Community 69 - "API Contract Docs (Owner/Chat Endpoints)"
Cohesion: 0.16
Nodes (17): Ephemeral in-memory sessions (owner 24h, copilot 1h, proposals 15 min), Persistent confirmation key signing.key (ADR 0005), Request-model rule: prefer Pydantic models, new endpoints must not accept raw dict, docs/architecture/api-dict-contracts.md, Global exception handlers (main.py) wrapping errors with request_id, Owner session auth (Depends(require_owner), lessonai_owner cookie), POST /api/v1/chat/apply-patch (compare-and-swap), POST /api/v1/chat/interact (+9 more)

### Community 70 - "Data Inventory Scripts"
Cohesion: 0.18
Nodes (6): analyze_gdrive_manifest(), build_inventory(), infer_pptx_curriculum(), inspect_pdf2xml_files(), inspect_pptx_file(), main()

### Community 71 - "GitHub Issue Tracker Docs"
Cohesion: 0.20
Nodes (16): docs/agents/issue-tracker.md (Issue tracker), docs/agents/triage-labels.md (Triage Labels), Nam nhan triage chuan (canonical triage roles), gh CLI, GitHub Issues cho nguyennhan18/lesson-plan-generator (origin), Issue operations: create, fetch, list, comment, label, close, PRs as a request surface: no, Sub-issues va dependencies (native, fallback 'Part of #' / 'Blocked by:') (+8 more)

### Community 72 - "Document Ingest Routes"
Cohesion: 0.18
Nodes (4): classify_grades_endpoint(), parse_document_endpoint(), parse_upload(), BodyLimitMiddleware

### Community 73 - "README Index Docs"
Cohesion: 0.19
Nodes (13): ADR 0012: track mặc định chặn nội dung riêng tư, docs/architecture/frontend-architecture.md, docs/architecture/tai_lieu_ky_thuat_pedagogical_rag.md, docs/README.md (Technical Documentation index), docs/architecture/ (system and module architecture specs), quality/ (audits, issue registries, acceptance reports), docs/requirements/ (SRS, project charter, reference docs), scripts/ (developer and automation scripts) (+5 more)

### Community 74 - "Role Prompt Specs & Workbench Lesson Plan"
Cohesion: 0.19
Nodes (4): RolePromptSpec, generate_workbench_lesson_plan(), validate_workbench_plan_outline(), WorkbenchLessonPlanResponse

### Community 75 - "Schema Validators (Pydantic model_validator)"
Cohesion: 0.18
Nodes (5): infer_lesson_id(), generate_slide_deck(), test_generation_rejects_citations_while_rag_is_paused(), test_outline_contract_3d_draft_and_polyhedron_kinds(), test_outline_contract_rejects_wrong_order_and_preserves_approved_content()

### Community 76 - "Workbench Outline Tests"
Cohesion: 0.18
Nodes (3): fake_ai(), test_invalid_ai_response_is_rejected_without_another_call(), test_legacy_settings_do_not_trigger_ai()

### Community 77 - "Outline Contract Validation"
Cohesion: 0.35
Nodes (8): key(), normalize_math_focus(), normalize_outline_text(), normalize_polyhedron_type(), validate_plan_outline(), validate_slide_outline_item(), validate_slide_role(), _enforce_slide_deck_contracts()

### Community 78 - "Workbench Feature Tests"
Cohesion: 0.23
Nodes (6): api(), _sample_lesson_payload(), test_pptx_export_from_workbench_canvas_omml_table_visuals_and_draft_stamp(), test_quality_check_and_expert_confirmation_for_workbench_deck(), test_workbench_ai_assistant_allows_text_edits_and_rejects_visual_patches(), test_workbench_lesson_plan_from_outline_and_dual_package_zip()

### Community 79 - "Workbench Slides Tests"
Cohesion: 0.18
Nodes (4): fake_slide_ai(), generate(), test_build_slides_rejects_fidelity_violations_in_one_call(), test_regenerate_single_item_slides_replaces_only_target_item_in_one_call()

### Community 80 - "GDrive KNTT12 Slide Parser Script"
Cohesion: 0.23
Nodes (4): classify_slide_pedagogy(), main(), map_filename_to_metadata(), merge_blocks_with_coords()

### Community 81 - "Visuals API Routes"
Cohesion: 0.33
Nodes (6): bbt_table(), confirm(), graph_sample(), scene(), ExpressionError, error()

### Community 83 - "Frontend Runtime Dependencies"
Cohesion: 0.18
Nodes (11): dependencies, katex@^0.18.10, lucide-react@^0.460.0, mathlive@0.111.4, react@^19.0.0, react-dom@^19.0.0, three@^0.170.0, lucide-react (+3 more)

### Community 84 - "Benchmark Baseline & Source Review Scripts"
Cohesion: 0.22
Nodes (3): main(), main(), _question_structural_issues()

### Community 85 - "Infra README & Progress Notes"
Cohesion: 0.22
Nodes (9): infra/README.md (deployment, config, CI), CI pipeline (.github/workflows/ci.yml, Python 3.13 lock + Node 22), acceptance-evidence CI artifact (probes, test results, Playwright reports), Security boundary: localhost bind, strict local origins, in-memory cookie sessions, .gitignore ignored scripts/ and app/backend/tests, needing force-add, ADR 0012: track-by-default policy (ignore only artifacts, secrets, Office/PDF, corpus, reports/), Known issue: handover rebuild depends on local-only corpus; RAG tests marked corpus_integration, Log 2026-11-26: merged PR #60, added Makefile and CI, removed fallback.py per ADR 0001 (+1 more)

### Community 86 - "Benchmark Suite Runner Script"
Cohesion: 0.27
Nodes (5): math worker (bounded math proof subprocess), Endpoint chat luong va hinh anh duoc benchmark goi, evaluate_benchmark_case(), main(), run_suite()

### Community 87 - "Import Linter Dev Dependencies"
Cohesion: 0.33
Nodes (9): requirements-dev.txt (CI/dev-only tools), grimp==3.20, import-linter==2.17, rich 15.0.0, markdown-it-py 4.3.0, mdurl 0.1.2, Layering contract enforced by import-linter (ADR 0011), Log 2026-11-26: import-linter gate added with make lint and CI step, Log 2026-11-26: merged Workbench series #36-#59 into main, Log 2026-11-26: services/ regrouped into generation, quality, visuals, math, assistant plus jobs/uploads/analytics (+1 more)

### Community 88 - "Playwright E2E Spec Helpers"
Cohesion: 0.31
Nodes (6): browserFavicon(), lessonFile(), lessonFileWithSlides(), outlineTree(), treeItem(), watch()

### Community 89 - "Frontend npm Scripts"
Cohesion: 0.29
Nodes (7): scripts, build, dev, preview, test, test:critical, test:e2e

### Community 90 - "GDrive XML Fetch Script"
Cohesion: 0.43
Nodes (3): fetch_bytes(), main(), process_one()

### Community 91 - "LaTeX-to-SymPy Cleaning Helpers"
Cohesion: 0.33
Nodes (3): clean_latex_for_sympy(), _replace_latex_Command_with_two_args(), _replace_latex_sqrt()

### Community 92 - "Playwright Config"
Cohesion: 0.40
Nodes (3): @playwright/test@1.64.1, port, @playwright/test

### Community 93 - "Vite Config & Plugin"
Cohesion: 0.40
Nodes (4): vite@^6.0.0, @vitejs/plugin-react@^4.3.4, vite, @vitejs/plugin-react

## Ambiguous Edges - Review These
- `Tech stack and versions (FastAPI/SymPy backend, React 19 + Vite frontend)` → `Presentation AI tech stack (Next.js 16, React 19, Tailwind v4, Plate.js, Zustand, TanStack Query, ECharts, AntV, dnd-kit, Vercel AI SDK, Biome)`  [AMBIGUOUS]
  docs/architecture/frontend-architecture.md · relation: conceptually_related_to
- `Retired 410 Gone endpoints (rag/preview, geometry, test-cases, presentation/outline, slide/generate, validation/audit-deck)` → `POST /api/presentation/outline (streamed Markdown outline)`  [AMBIGUOUS]
  docs/architecture/frontend-architecture.md · relation: conceptually_related_to
- `LessonAI-5512 local teaching studio` → `Quantum Studio product positioning ("familiar as PowerPoint, visual as Canva, alive as 3D")`  [AMBIGUOUS]
  docs/design/FRONTEND_DESIGN_CONCEPT.md · relation: conceptually_related_to
- `Canonical 3D scene builder (cube, regular square pyramid, pyramid SA perpendicular to base)` → `Tools dock: 3D solids selector (cube, S.ABCD, S.ABC, prism) and function graph canvas`  [AMBIGUOUS]
  docs/design/THIET_KE_GIAO_DIEN_STITCH_QUANTUM_STUDIO.md · relation: conceptually_related_to
- `Graph and geometry rendering (2D graphs, 3D solids)` → `ADR 0007: four Math 12 visual requirement kinds (graph, bbt, solid, oxyz)`  [AMBIGUOUS]
  README.md · relation: conceptually_related_to
- `Data and security model section` → `Persistent signing.key for figure and expert confirmations (#37, ADR 0005)`  [AMBIGUOUS]
  README.md · relation: conceptually_related_to
- `Testing and QA commands (make test, test-portable, test-critical, test-e2e, audit-acceptance)` → `Log 2026-11-26: repository.md rewritten (symptom table) and ADR 0011 recorded`  [AMBIGUOUS]
  README.md · relation: conceptually_related_to
- `Config fixture bat buoc: algorithm, embedding, index_data_sha256, top_k, min_bm25, tie_break=unit_id_ascending (score_threshold bi tu choi)` → `Runner truy hoi/dot bien (lessonai.tooling.retrieval_fixture_runner)`  [AMBIGUOUS]
  docs/rag/retrieval-fixture-validator.md · relation: references
- `manifest_corpus_check (doi chieu manifest voi corpus that, FIXTURE_MANIFEST_STALE)` → `Công việc tiếp theo của validator: lệnh đối chiếu corpus, cố định cấu hình truy hồi, ca nguồn được duyệt và liên quan, đột biến theo loại`  [AMBIGUOUS]
  docs/rag/retrieval-fixture-validator.md · relation: conceptually_related_to
- `CI pipeline (.github/workflows/ci.yml, Python 3.13 lock + Node 22)` → `Log 2026-11-26: repository.md rewritten (symptom table) and ADR 0011 recorded`  [AMBIGUOUS]
  infra/README.md · relation: conceptually_related_to

## Knowledge Gaps
- **76 isolated node(s):** `lessonai-backend`, `ADR-0005`, `ADR-0003`, `ADR-0003`, `Phiên bản` (+71 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 642 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **14 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `AGENTS.md (AI agent working handbook for LessonAI-5512)` connect `AGENTS.md Handbook Sections` to `Pedagogical RAG Architecture Docs`, `API Contract Docs (Owner/Chat Endpoints)`, `README Index Docs`, `Vietnamese Domain Glossary`, `Repository Layering Architecture Docs`, `Import Linter Layering Contract`, `Presentation/Outline API Routes`, `Content Quality & Visual Requirements`, `Acceptance Gates & Milestones`?**
  _High betweenness centrality (0.143) - this node is a cross-community bridge._
- **Are the 31 inferred relationships involving `createWorkbenchActions()` (e.g. with `addElement()` and `addItem()`) actually correct?**
  _`createWorkbenchActions()` has 31 INFERRED edges - model-reasoned connections that need verification._
- **What connects `lessonai-backend`, `ADR-0005`, `ADR-0003` to the rest of the system?**
  _76 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Math Spec Verification & Workers` be split into smaller, more focused modules?**
  _Cohesion score 0.0633964429145152 - nodes in this community are weakly interconnected._
- **Why does `PROGRESS.md - project progress and remediation tracker` connect `Acceptance Gates & Milestones` to `3D Geometry & Math Worker Decisions`, `Math 12 Benchmark Cases`, `Backend Dependency Pins`, `API Contract Docs (Owner/Chat Endpoints)`, `Workbench UI Design Concepts`, `AGENTS.md Handbook Sections`, `Gemini Provider & Data README`, `Infra README & Progress Notes`, `Import Linter Dev Dependencies`, `Pedagogical RAG Historical Plan`, `Dual-Package Export & Workbench Contracts`, `Cổng toán (Math Gate) Historical Plan v2`?**
  _High betweenness centrality (0.104) - this node is a cross-community bridge._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `Tech stack and versions (FastAPI/SymPy backend, React 19 + Vite frontend)` and `Presentation AI tech stack (Next.js 16, React 19, Tailwind v4, Plate.js, Zustand, TanStack Query, ECharts, AntV, dnd-kit, Vercel AI SDK, Biome)`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._
- **What is the exact relationship between `Retired 410 Gone endpoints (rag/preview, geometry, test-cases, presentation/outline, slide/generate, validation/audit-deck)` and `POST /api/presentation/outline (streamed Markdown outline)`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._