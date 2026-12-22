# D6: E2E vào CI và chuẩn bị xác minh Linux (2026-12-19)

> HEAD trước phiên `21ad7e0` (cây làm việc sạch lúc bắt đầu), nhánh `feature/self-study-mvp`, **chưa push và chưa chạy trên Ubuntu**. Một phiên, tuần tự: không subagent, không worktree, không dependency, không LLM thật, không đổi mã sản phẩm (không đụng `app/` ngoài một tệp test, không đổi route, schema, `api_contract.json`, quy tắc Toán, `playwright.config.js` hay tệp nào trong `app/frontend/e2e/`). Chủ dự án cho phép sửa workflow CI trong phiên này. Mặc định vẫn `spawn`; `auto` chưa tồn tại; worker mồ côi vẫn nằm trong Known Issues.
> **Chưa có con số nào của Ubuntu.** Mục 5 liệt kê những gì chỉ CI mới cho biết. Các lượt diễn tập ở macOS (mục 4) chứng minh logic từng bước của workflow, không chứng minh Ubuntu.
> **M1–M5, AC03 #77, AC05 #72/#75, ngưỡng #94 vẫn MISSING; #76 chưa ký; AC8 vẫn CHƯA XÁC MINH.** Mục 6 là hướng dẫn đẩy nhánh, chạy CI và đọc kết quả.

## 1. Commit (không trailer Co-Authored-By, theo ghi nhớ của chủ dự án)
| Commit | Nội dung |
|---|---|
| `bddd733` | `test(scripts)`: `ac8_report.py` liệt kê thêm ba ca server-chết-thật C3a–c ở nhóm tham khảo; `test_ac8_report.py` 24 → 26 ca |
| `6201595` | `ci`: job `e2e`, bước AC8 và bước đo bộ nhớ trong job `backend`, artifact `linux-verification`, `timeout-minutes` |
| (commit tài liệu) | bản này, PROGRESS.md, AGENTS.md, `docs/architecture/repository.md`, `infra/README.md`, con trỏ ở bản bàn giao C3 |

## 2. Thay đổi
### 2.1 `.github/workflows/ci.yml` (+137 dòng, không xóa dòng nào của bản cũ)
**Job `backend`** (các bước cũ không đổi: lint, pytest kèm `--junitxml=backend-tests.xml`, upload `backend-test-results`):
- `timeout-minutes: 45`: trần an toàn để một ca server thật bị treo trên Linux không giữ job 6 giờ mặc định. Không phải thời lượng dự kiến (chưa có số đo của runner).
- Bước **AC8 và các ca Linux (ac8_report.py)**, `if: ${{ !cancelled() }}` nên chạy cả khi pytest đỏ. Đọc `backend-tests.xml`, ghi `ac8-report.txt`, ghi vào trang Summary (nền tảng, chú thích, báo cáo) và gắn annotation. Ba kết luận tách bạch: **VERIFIED** (mã 0, dòng `AC8: VERIFIED …`, bước xanh); **FAILED** (mã 1: có ca bắt buộc hỏng, bước đỏ, annotation `AC8 FAILED`); **NOT VERIFIED** (mã 3: không ca nào hỏng nhưng còn ca bị bỏ qua hoặc thiếu, hoặc không có JUnit; bước **đỏ**, annotation `AC8 NOT VERIFIED`). Thêm một trạng thái không phải kết luận: công cụ không in dòng kết luận khớp mã thoát (JUnit hỏng làm công cụ sập, mã thoát lạ) thì bước đỏ với annotation `AC8 không có kết luận`, để một lỗi công cụ không đội lốt FAILED. Xanh chỉ khi mã thoát 0 **và** có dòng `AC8: VERIFIED`.
- Bước **Bộ nhớ worker spawn và forkserver (job_memory_probe.py, chỉ đo)**: `--workers 2 --hold 2.0`; bảng ở Summary (số worker đo được, RSS và PSS tổng, RSS và PSS của server, mọi lượt `verified`); `memory-probe.json`. **Không có ngưỡng**: chưa có số Linux nào làm căn cứ (#99, L2). Bước chỉ đỏ khi phép đo không hợp lệ (công cụ sập, một lượt Toán không `verified`, thiếu worker); số lớn hay nhỏ không làm bước đỏ.
- Upload artifact `linux-verification` (`ac8-report.txt`, `memory-probe.json`).

**Job `e2e` (mới, `ubuntu-latest`, `timeout-minutes: 45`):**
- Python 3.13 và Node 26 (cùng phiên bản với hai job kia); `requirements-lock.txt`, `pip install --no-deps -e app/backend`, `npm ci`.
- **LibreOffice** qua `apt-get` (`libreoffice-core`, `-writer`, `-impress`, `-math`, `--no-install-recommends`) rồi `command -v soffice` và `soffice --version`: thiếu `soffice` thì bước đỏ. Lý do: `self-study-acceptance.spec.js:107` tự **bỏ qua** (`test.skip`) Kịch bản 2b khi thiếu `soffice`, nên không có bước này CI sẽ xanh mà ca đó không chạy.
- Chromium của Playwright 1.64.1 (khóa ở `package-lock.json`) kèm thư viện hệ thống: `playwright install --with-deps chromium`. `playwright.config.js` chỉ dùng Chrome cục bộ khi tệp macOS có sẵn nên trên Ubuntu dùng Chromium này.
- `make build` trước E2E (backend phục vụ `app/frontend/dist`); một bước ghi môi trường (runner, kernel, CPU, RAM, Python, Node, Playwright, LibreOffice) vào Summary.
- Bước **E2E (Playwright)**: backend thật (uvicorn do `playwright.config.js` khởi động), provider giả `LESSONAI_SELF_STUDY_PROVIDER=fake`, ba khóa API rỗng, `LESSONAI_CONFIG_DIR`/`LESSONAI_DATA_DIR`/`LESSONAI_OUTPUT_DIR` trong một thư mục tạm mới của lượt chạy (khóa ký, khóa giáo viên thử nghiệm và nguồn tải lên không chạm gì khác), rồi `npm --prefix app/frontend run test:e2e`.
- Upload `e2e-report` (`app/frontend/playwright-report` và `app/frontend/test-results`, `if: always()`): `playwright.config.js` đã sẵn `trace: retain-on-failure`, `screenshot: only-on-failure`, báo cáo HTML `open: 'never'`.
- **Không retry, không bỏ ca, không nới assertion hay timeout:** cấu hình không có retry và không đổi; `git diff` không chạm `playwright.config.js` hay `app/frontend/e2e/`.

**Job `frontend`:** không đổi.

### 2.2 `scripts/quality/ac8_report.py` và `app/backend/tests/test_ac8_report.py`
- Nhóm tham khảo L3 (không tính vào mã thoát) thêm ba ca server forkserver **thật** bị giết ngay sau khi fork worker: C3a, C3b, C3c ở `tests/test_jobs_server_death.py`. Dòng in nay kèm trạng thái `passed`/`failed`/`skipped`/`missing`, nên báo cáo CI cho biết ba ca đó **đã chạy** trên Linux hay chưa. Bốn ca bắt buộc R1–R4, thứ tự ưu tiên FAILED > NOT VERIFIED > VERIFIED và các mã thoát 0/1/3 không đổi.
- Test (seam có sẵn: JUnit vào, kết luận và mã thoát ra, qua dòng lệnh): một ca tham số hóa hai bộ dữ liệu (cả ba đã chạy và đạt; hỏng, bỏ qua và thiếu) khẳng định trạng thái C3a–c đúng **và** kết luận AC8 không đổi dù chúng ra sao. Tên ca viết tường minh trong test, độc lập với script. 24 → 26 ca.

### 2.3 Tài liệu
`AGENTS.md` (cây thư mục và câu về CI, §6 đoạn E2E, §10 hai chỗ), `docs/architecture/repository.md` (câu về CI), `infra/README.md` mục 3 (viết lại: bản cũ liệt kê target `make` không tồn tại, Node 22 và artifact `acceptance-evidence` không có trong workflow), `PROGRESS.md`, bản này.

## 3. Tiêu chí → bằng chứng
"Cục bộ" là macOS (Python 3.13.7, Node 26.5.0, Playwright 1.64.1, LibreOffice 26.8.0.3 của Homebrew). Cột phải là phần **chỉ Ubuntu** mới xác minh được.

| Tiêu chí của phiên | Bằng chứng cục bộ | Chỉ CI Ubuntu |
|---|---|---|
| Job E2E trên Ubuntu, backend thật, provider giả | `actionlint` 1.7.12 + `shellcheck` 0.12.0 sạch. Các khối `run:` của job (trừ `pip install`, thay bằng venv có sẵn, và `apt-get`, thay bằng kiểm `soffice`) được **trích nguyên văn** từ `ci.yml` và chạy trên bản xuất sạch của kho: **117 passed (7,7 phút)**, mã thoát 0, không ca nào skipped | job thật trên runner Ubuntu |
| Cài Python, Node, Playwright Chromium, LibreOffice theo phiên bản dự án | phiên bản lấy từ `setup-python`/`setup-node` (cùng hai job kia) và `package-lock.json`; `npm ci`, `playwright install chromium`, `make build` đạt trên bản xuất sạch | `apt-get`, `--with-deps`, bản LibreOffice của Ubuntu (macOS 26.8), wheel và gói trên Linux |
| Build frontend trước E2E | `make build` là bước ngay trước; đạt | không |
| Cấu hình tạm, dữ liệu cách ly | ba thư mục `mktemp -d`; 117 ca đạt với chúng | không |
| Trace, ảnh chụp, báo cáo khi ca đỏ | ca đỏ có chủ đích (chỉ trong bản xuất, không vào kho): thoát mã 1 sau 9 s, **không treo**; có `trace.zip` (37 mục), `test-failed-1.png`, `error-context.md`, `playwright-report/index.html` | GitHub nhận và liệt kê artifact `e2e-report` |
| Không bỏ ca, retry, nới assertion | `git diff` không chạm `playwright.config.js` và `app/frontend/e2e/`; Playwright báo `117 passed` không kèm `skipped`; bước cài LibreOffice đỏ khi thiếu `soffice` | không |
| AC8, server-chết-thật, J2/J5/J6 qua `ac8_report.py` | JUnit thật của macOS: R1/R2 `skipped` nên **NOT VERIFIED**; J2, J5, J6 và C3a–c hiện đúng trạng thái; 26 ca test; đột biến 6/7 bị bắt | R1/R2 (trần `RLIMIT_AS`/`RLIMIT_CPU` trong con của forkserver), R3, R4, J2, J5, J6, C3a–c **chạy trên Linux** |
| Bộ nhớ bằng `job_memory_probe.py`, chưa đặt ngưỡng | công cụ thật chạy trên macOS (RSS, không có PSS); 5 tình huống của bước (hợp lệ, dạng Linux, lượt Toán không `verified`, thiếu worker, công cụ sập) | số Linux đầu tiên (`/proc`, PSS từ `smaps_rollup`) |
| Phân biệt FAILED, NOT VERIFIED, VERIFIED | 7 tình huống của bước AC8 (mục 4): mã thoát và tiêu đề annotation đúng ở cả bảy; Summary có tiêu đề ở năm tình huống đầu (hai tình huống script giả chỉ kiểm mã thoát và annotation) | cách GitHub hiện annotation và Summary |
| Rà soát workflow, kiểm tra cục bộ trước push | mục 7 và 9 | không |
| PROGRESS, bản bàn giao, nêu rõ phần chỉ CI xác minh được | `PROGRESS.md` (Current Status, Known Issues, Risks, Update Log), mục 5 của bản này | không |

## 4. Diễn tập cục bộ: làm gì, khác CI ở đâu
Mỗi khối `run:` được trích từ `ci.yml` bằng `extract_step.rb` (script ngoài kho) và chạy dưới `bash --noprofile --norc -eo pipefail`, với `GITHUB_STEP_SUMMARY` là một tệp cục bộ. Job `e2e` chạy trên **bản xuất sạch** (`git ls-files -z --cached --others --exclude-standard | tar`: gồm thay đổi chưa commit, loại tệp bị ignore) để giống một checkout CI.

**Khác CI (đều có chủ đích):** macOS thay Ubuntu (không có `/etc/os-release`, `nproc`, `free`, nên dòng Runner/CPU/RAM của bước môi trường trống); bỏ `pip install` (dùng venv của checkout chính qua một script bọc `python`, không phải symlink vì Python không nhận venv khi gọi qua symlink); thay `apt-get` bằng kiểm tra `soffice` có sẵn; Chromium của Playwright qua cấu hình diễn tập chỉ xóa `launchOptions` (trên macOS cấu hình gốc dùng Chrome cục bộ); cổng 18080 thay vì 8000/8101; các bước không khai `shell:` trên GitHub chạy `bash -e` (không `pipefail`), diễn tập dùng `-eo pipefail` cho tất cả (hai khối E2E không có đường ống nên không khác). `::error::` chỉ in ra stdout, không có giao diện GitHub. **Ghi chú trung thực:** các lượt diễn tập bước AC8 và bước bộ nhớ gọi Python qua symlink (Python 3.13.7 toàn cục, không phải venv); đủ cho logic của bước (script chỉ dùng thư viện chuẩn) nhưng không phải môi trường của venv.

**Bước AC8, 7 tình huống** (`run_ac8_step.sh`), sau khi sửa tiêu đề theo dòng kết luận:
| Tình huống | Mã thoát | Annotation |
|---|---|---|
| JUnit mẫu: mọi ca bắt buộc đạt | 0 | không có |
| JUnit mẫu: R3 hỏng | 1 | `AC8 FAILED::AC8: FAILED` |
| JUnit **thật** của macOS: R1/R2 bỏ qua | 3 | `AC8 NOT VERIFIED::…` |
| không có `backend-tests.xml` | 3 | `AC8 NOT VERIFIED::… không có backend-tests.xml …` |
| JUnit hỏng (công cụ sập, mã 1) | 1 | `AC8 không có kết luận::ac8_report.py thoát với mã 1 …` (**trước sửa là `AC8 FAILED`**, giữ nguyên bản ghi ở `ac8-step/before-verdict-fix/`) |
| script giả thoát 0 mà không in kết luận | 1 | `AC8 không có kết luận::… mã 0 …` (không bao giờ xanh) |
| script giả in `VERIFIED` nhưng thoát 1 | 1 | `AC8 không có kết luận::… mã 1 …` |

**Bước bộ nhớ, 5 tình huống** (`run_memory_step.sh`): công cụ thật trên macOS → mã 0, bảng đúng; JSON dạng Linux có PSS → mã 0, bảng đủ cột; lượt Toán không `verified` → mã 1; thiếu một worker → mã 1; công cụ sập → mã 1.

## 5. Chỉ CI Ubuntu mới xác minh được (đừng coi là đã xong)
1. **R1 và R2** (`test_on_linux_a_worker_still_gets_its_memory_and_cpu_ceilings[spawn|forkserver]`): trần `RLIMIT_AS`/`RLIMIT_CPU` còn áp dụng cho worker con của forkserver. macOS bỏ qua cả hai (đúng lý do ghi cạnh test), nên cục bộ AC8 luôn ra NOT VERIFIED.
2. **R3, R4** trên Linux, và **J2, J5, J6** (server thật bị dừng) cùng **C3a–c** (server thật bị giết sau fork) khi chạy bằng kernel Linux, kể cả **lớp ngoại lệ** khi server chết trước fork: Linux không có bước xác nhận fd như macOS, nên có thể ra `job_crashed` thay vì `spawn` (Known Issues, e3).
3. **Bộ nhớ**: số `/proc` và PSS của spawn và forkserver; số lượng và độ phân tán chỉ biết sau nhiều lượt chạy.
4. **Toàn bộ 117 ca E2E trên Chromium Ubuntu** với LibreOffice của `apt` (bản cũ hơn 26.8 của macOS): dựng trang DOCX/slide của nguồn, cắt hình vector (Kịch bản 2b), cảnh báo `source_renderer_unavailable`; phông hệ thống (`--no-install-recommends` có thể bỏ gói phông khuyến nghị; **giả thuyết chưa kiểm**, nếu ca dựng trang đỏ thì thử thêm gói phông); tốc độ runner so với timeout mỗi ca 45 s, `webServer.timeout` 30 s của cấu hình và hạn 5 s của worker Cổng toán.
5. **Cài đặt trên runner:** `apt-get update/install`, `playwright install --with-deps`, wheel Python 3.13 và gói npm trên Linux, đủ chỗ đĩa, cổng 8000 và 8101 rảnh, và `jq` có sẵn trên ảnh (hai bước của job `backend` dùng nó).
6. **Lần chạy CI Ubuntu đầu tiên của 63 commit trước phiên này** (đỉnh `origin` là `b7f5d54`): job `backend` (lint và ≈ 970 ca pytest) và job `frontend` chưa từng chạy trên Ubuntu với chúng, nên một ca đỏ có thể không liên quan tới D6.
7. Thời lượng thật của từng job (45 phút là trần, không phải dự kiến) và cách GitHub hiện Summary, annotation, artifact.

## 6. Hướng dẫn: đẩy nhánh, chạy CI, đọc kết quả
**Quyết định trước khi đẩy.** `git log origin/feature/self-study-mvp..HEAD -i --grep='co-authored-by' --oneline` ra **7 commit** có dòng `Co-Authored-By: Claude Sonnet 5.5` trong 63 commit chưa push trước phiên này (`ac4db30`, `82a47b6`, `57738de`, `ce76a8d`, `93267f1`, `ccd868a`, `c0b865c`; các commit của phiên này và nhiều phiên trước không có). Sau khi đẩy, GitHub hiện "claude" là đồng tác giả, đúng điều bạn đã yêu cầu bỏ ở dự án này; gỡ sau đó cần force-push. Tôi không động vào lịch sử (AGENTS §3: không rebase, không force-push); việc đẩy nguyên hay sửa lời nhắn trước là quyết định của bạn.

```bash
cd /Users/nguyennhan18/Documents/Lesson-Plan-Generator-self-study-mvp
git status --short                                                    # phải trống
git log --oneline -4                                                  # ba commit D6 nằm trên 21ad7e0
git fetch origin
git rev-list --left-right --count origin/feature/self-study-mvp...HEAD   # mong đợi "0  66": đi trước, không tụt lại
git push origin feature/self-study-mvp                                # fast-forward thuần, KHÔNG dùng --force
```
Workflow chạy với `push` và `pull_request`: đẩy nhánh chạy một lần; mở PR từ nhánh này chạy thêm một lần nữa (hành vi có sẵn, chưa đổi).

**Theo dõi:**
```bash
gh run list --branch feature/self-study-mvp --limit 3
gh run watch <RUN_ID> --exit-status
gh run view <RUN_ID> --json jobs --jq '.jobs[] | {name, conclusion, steps: [.steps[] | select(.conclusion=="failure") | .name]}'
gh run view <RUN_ID> --log-failed
```
**Tải bằng chứng** (đường dẫn mới, không ghi đè): `gh run download <RUN_ID> -n linux-verification -D /tmp/lessonai-ci-<RUN_ID>/linux-verification`, tương tự `-n backend-test-results` và `-n e2e-report`. Trang Summary (web, `https://github.com/nguyennhan18/lesson-plan-generator/actions/runs/<RUN_ID>`) có ba khối: **AC8 và các ca Linux**, **Bộ nhớ worker** (job `backend`) và **Môi trường E2E** (job `e2e`); nội dung hai khối đầu cũng nằm trong `ac8-report.txt` và `memory-probe.json`. Xem trace E2E: `npm --prefix app/frontend exec -- playwright show-trace <trace.zip>`; xem báo cáo: `… playwright show-report <thư mục playwright-report>`.

**Đọc kết quả:**
| Thấy gì | Nghĩa là | Việc làm |
|---|---|---|
| `backend` đỏ ở `make lint` hoặc `make test-backend` | ca thật hỏng, hoặc khác biệt Ubuntu chưa từng thấy (mục 5.6) | đọc `--log-failed`; không bỏ ca |
| `AC8: VERIFIED on this run's platform`, bước xanh | R1–R4 đều đã chạy và đạt **trên Ubuntu** | là bằng chứng, chưa phải quyết định: ghi vào PROGRESS bằng một commit riêng sau khi bạn đọc; không tự đổi mặc định, `auto` vẫn chưa tồn tại |
| `AC8 NOT VERIFIED` (đỏ) | còn ca bắt buộc bị bỏ qua hoặc thiếu | trên Ubuntu không được xảy ra; xem lý do `skipped` trong `backend-tests.xml` |
| `AC8 FAILED` (đỏ) | ca bắt buộc hỏng thật (ví dụ trần tài nguyên không áp dụng trong con của forkserver) | ghi nhận như phát hiện; không nới test, không đổi `spawn` mặc định |
| `AC8 không có kết luận` (đỏ) | công cụ sập hoặc JUnit hỏng/thiếu; **không** phải kết luận về AC8 | đọc log, sửa nguyên nhân |
| Bảng "Tham khảo (L3)": J2, J5, J6, C3a–c | `passed` đã chạy và đạt; `failed` hỏng (pytest cũng đỏ); `skipped`/`missing` chưa chạy | trên Ubuntu mong đợi cả sáu `passed`; không ảnh hưởng mã thoát của AC8 |
| Bảng bộ nhớ | số đo Linux đầu tiên; **PSS tổng** là dấu chân thật (RSS đếm trùng trang dùng chung) | chép lại; **không đặt ngưỡng từ một lần chạy** |
| `e2e` đỏ ở bước cài (`apt`, `playwright install`, `soffice`) | hạ tầng runner hoặc thiếu LibreOffice | `gh run rerun <RUN_ID> --failed` là hợp lý cho lỗi tải về; ghi lại là đã chạy lại |
| `e2e` đỏ ở bước E2E | một hay nhiều ca hỏng trên Ubuntu | tải `e2e-report`, mở `trace.zip` của ca đỏ, phân loại: lỗi sản phẩm / khác biệt Ubuntu (phông, LibreOffice, tốc độ) / hạ tầng |
| `e2e` xanh | phải là `117 passed`, **không có `skipped`** | nếu có `skipped`, đọc lý do trước khi coi là xanh |

**Đừng làm** khi đọc kết quả: đổi trạng thái MISSING nào từ một lần chạy xanh; thêm `retries`, nới `timeout` hay bỏ ca để job xanh (nới timeout là quyết định riêng); đặt ngưỡng bộ nhớ từ một lần chạy; chạy lại ca pytest hay E2E đỏ cho đến khi xanh; coi `NOT VERIFIED` là xanh. **Báo lại cho phiên sau:** URL hoặc ID của lần chạy, ba khối Summary, tên bước đỏ kèm đoạn `--log-failed`, và `e2e-report` của ca đỏ nếu có.

## 7. Lệnh đã chạy và kết quả thật
Tuần tự, mỗi lượt nặng bọc trong `caffeinate -dims` (lượt 117 ca và lượt backend). Backend dùng venv của checkout chính (worktree không có venv), `GEMINI_API_KEY= GROQ_API_KEY= OPENROUTER_API_KEY=`, `LESSONAI_CONFIG_DIR` là thư mục tạm mới, `PYTHONPATH=app/backend/src`.

| Lệnh | Kết quả |
|---|---|
| `pytest app/backend/tests/test_ac8_report.py` trên `ac8_report.py` của HEAD (đỏ trước) | **2 failed, 24 passed** (1,01 s: hai bộ dữ liệu của ca mới đỏ trên bản cũ); `ac8_report.py` khôi phục byte-for-byte |
| cùng lệnh sau thay đổi | **26 passed** |
| đột biến M1–M7 trên `ac8_report.py` (`mutate_ac8.py`) | **6 bị bắt, 1 sống sót** (M7: bỏ canh lề `:<3`, chỉ trình bày); `restored_byte_for_byte: true` |
| `ac8_report.py` trên JUnit của bốn tệp test thật (macOS) | 91 passed, 3 skipped; **AC8: NOT VERIFIED** (R1, R2 bỏ qua); J2, J5, J6, C3a–c `passed` |
| `ac8_report.py` trên JUnit của toàn bộ backend (lượt dưới) | **AC8: NOT VERIFIED** (mã thoát 3; R1, R2 bỏ qua trên macOS); R3, R4, J2, J5, J6, C3a–c `passed` |
| `actionlint -shellcheck=… ci.yml` (actionlint 1.7.12, shellcheck 0.12.0) | sạch, mã thoát 0 |
| bước AC8 trích từ `ci.yml`, 7 tình huống | cả 7 đúng (mục 4) |
| bước bộ nhớ trích từ `ci.yml`, 5 tình huống | cả 5 đúng |
| job `e2e` trên bản xuất sạch: `npm ci`, `playwright install --with-deps chromium`, `make build` | đạt (mã thoát 0 cả ba, ở lượt diễn tập đầu) |
| 3 ca `recovery-helper.spec.js` qua bước E2E | 3 passed (6,2 s) |
| **bước E2E trích từ `ci.yml`, toàn bộ** | **117 passed (7,7 phút)**, mã thoát 0 |
| ca đỏ có chủ đích qua bước E2E | 1 failed, mã thoát 1 sau 9 s; trace, ảnh, báo cáo HTML đủ; không tiến trình sót |
| backend đầy đủ `-m 'not corpus_integration'` (cách của AGENTS §6) | **970 passed, 3 skipped, 4 deselected** trong 280,20 s, mã thoát 0 (trước phiên 968; thêm 2 ca). Ba ca bỏ qua là cùng một test Linux-only ở `test_jobs_runner.py` (trần `RLIMIT_AS`/`RLIMIT_CPU`) với ba tham số `spawn`, `forkserver` và `forkserver-while-unanswered`; hai tham số đầu là R1, R2; tham số thứ ba (biến thể J4) không nằm trong bảng của `ac8_report.py` nhưng chạy trong pytest trên Ubuntu và hỏng thì làm job đỏ |
| `make lint LINT_IMPORTS=<venv>/bin/lint-imports` | 1 kept, 0 broken (124 tệp, 336 phụ thuộc; 1 import được bỏ qua có chủ đích), mã thoát 0 |
| `npm --prefix app/frontend test` | **388 pass, 0 fail, 0 skipped** (29,6 s), mã thoát 0 |

**Không chạy:** `npm run build` riêng trên cây làm việc (phiên không đổi dòng frontend nào; `make build` đã chạy trong diễn tập job `e2e` trên bản xuất sạch); Linux và CI; E2E trên Chrome 159 cục bộ (diễn tập dùng Chromium của Playwright, giống Ubuntu); `corpus_integration` (4 ca, cần corpus cục bộ).

Một lượt diễn tập **không hợp lệ** được giữ lại và gắn nhãn (`INVALID_run1_…`): lượt đầu dừng ở bước môi trường vì harness của tôi thiếu `GITHUB_STEP_SUMMARY` (`tee: : No such file`), không phải lỗi của workflow; các bước 6–9 trong lượt đó vẫn hợp lệ. Một lỗi harness khác: `python` qua symlink bỏ qua venv (`ModuleNotFoundError: pypdfium2` ở lượt thử 3 ca); sửa bằng script bọc rồi chạy lại.

## 8. Tệp thay đổi
9 tệp (trần 15), thêm theo tên, không `git add -A`:
- **Workflow (1):** `.github/workflows/ci.yml`.
- **Script và test (2):** `scripts/quality/ac8_report.py`, `app/backend/tests/test_ac8_report.py`.
- **Tài liệu (6):** `AGENTS.md`, `docs/architecture/repository.md`, `infra/README.md`, `project-management/PROGRESS.md`, `project-management/handoffs/self-study-99-d6-ci-e2e-2026-12-19.md` (mới, bản này), `project-management/handoffs/self-study-99-c3-fix-2026-12-19.md` (con trỏ ở mục 10).
- Bằng chứng cục bộ, không vào Git: `reports/self-study-99-d6-2026-12-19/` (có `README.md`).

Không đổi: mã sản phẩm (`app/backend/src`, `app/frontend/src`), `playwright.config.js`, `app/frontend/e2e/`, `Makefile`, dependency, `api_contract.json`, route, schema, `.gitignore`, `jobs.py` và `math_worker.py`.

## 9. Tự rà soát tại chỗ (không subagent, chưa có review độc lập)
Skill `code-review` của mattpocock chạy hai sub-agent song song, trái yêu cầu "không subagent" của phiên. Tôi đã gọi skill để lấy hai trục của nó rồi rà soát làm tay trên `git diff 21ad7e0` (cây làm việc, trước khi commit); không agent nào được chạy.
- **Tiêu chuẩn.** Nguồn: AGENTS.md (§3, §7 đến §11), `docs/architecture/repository.md`, ADR 0012 và ghi nhớ không-co-author của chủ dự án; repo không có `CODING_STANDARDS.md` hay `CONTRIBUTING.md`. **Không thấy vi phạm cứng:** sửa workflow nằm trong phép của lời nhắc (AGENTS §9, mục "Ask first"); 9 tệp (trần 15); không dependency Python hay npm mới (các gói `apt` của job `e2e` là môi trường chạy test mà lời nhắc cho phép: "cài LibreOffice nếu suite đầy đủ cần"); khóa API rỗng và thư mục cấu hình tạm đúng AGENTS §7; không bỏ, không nới test; bằng chứng vào một thư mục mới của `reports/` (không ghi đè); AGENTS.md, `repository.md` và `infra/README.md` sửa cùng phiên (§11). **Phán đoán (mùi cơ sở):** lặp nhẹ (dòng thông tin runner ở hai bước; khối checkout, setup, pip của hai job) nhưng tách ra phải thêm composite action chỉ vì vài dòng: bỏ qua. Cặp (mã thoát, dòng kết luận) lặp giữa `ac8_report.py` và `case` của workflow: nếu một bên đổi chữ thì workflow **đóng** (đỏ, `AC8 không có kết luận`), không êm, và test của script ghim đúng chữ kết luận. Câu "chưa có lần chạy Ubuntu nào" ở AGENTS §10 sẽ cũ sau lần chạy CI đầu: phải sửa khi đó (mục 10).
- **Đặc tả.** Mỗi ý của lời nhắc có bằng chứng ở mục 3; phần macOS không chứng minh được nằm ở mục 5. **Ngoài lời nhắc:** `timeout-minutes` (trần an toàn, mục 10 điểm 3); trạng thái thứ tư `AC8 không có kết luận` (từ ca JUnit hỏng đo được ở mục 4: trước đó nhãn sai là FAILED); sửa `infra/README.md` mục 3 (sai từ trước). Không đổi mã sản phẩm, job `frontend`, cấu hình Playwright hay ca E2E; mọi trạng thái nghiệm thu giữ MISSING.
- **Điểm yếu còn lại tôi thấy.** (1) Chưa có gì từ Ubuntu (mục 5); lần chạy CI đầu có thể đỏ vì lý do không dính D6 (63 commit chưa từng qua CI). (2) Diễn tập hai bước AC8 và bộ nhớ gọi Python toàn cục qua symlink, và E2E dùng Chromium của Playwright chứ không phải bản của runner. (3) Bước `apt` không chạy được ở macOS: chỉ kiểm cú pháp (`bash -n`), `actionlint` và `shellcheck`; `sudo env DEBIAN_FRONTEND=noninteractive …` được viết thẳng thay vì tin vào `env:` của bước. (4) Đột biến M7 sống sót: bỏ canh lề `:<3` chỉ đổi cách trình bày. (5) `jq` được giả định có sẵn trên ảnh `ubuntu-latest` (hai bước dùng nó; chưa kiểm cục bộ vì không có ảnh). (6) Chưa có review độc lập.

## 10. Quyết định cần chủ dự án
1. **Đẩy nguyên hay sửa trước:** 7 commit cũ mang trailer Co-Authored-By (mục 6). Quyết định trước khi đẩy; sau khi đẩy cần force-push để gỡ.
2. **`NOT VERIFIED` làm job `backend` đỏ:** có chủ đích (trên Ubuntu mọi ca bắt buộc phải chạy). Nếu muốn kết quả pytest độc lập với AC8, tách bước AC8 thành job riêng; hiện để chung vì cùng đọc `backend-tests.xml`.
3. **Hai `timeout-minutes: 45`** là trần không có số đo; chỉnh sau lần chạy đầu.
4. **Hai lần chạy cho cùng một commit** khi có PR (sự kiện `push` và `pull_request`): có thể thêm `concurrency` hoặc giới hạn sự kiện; chưa đổi vì ngoài phạm vi.
5. **Ngưỡng bộ nhớ** chỉ đặt sau khi có số Linux thật từ nhiều lần chạy (L2).
6. **Worker mồ côi** và `auto`: không đổi so với bản C3 (quyết định hoặc chấp nhận giới hạn trước khi đổi mặc định).
7. **Nếu E2E đỏ vì thời gian trên runner:** nới `timeout` của ca hay `webServer.timeout` là quyết định riêng, không làm trong CI để cho xanh.
8. **Sau lần chạy CI đầu:** sửa các câu "chưa chạy trên Ubuntu" (AGENTS §10, PROGRESS Known Issues và Risks) theo kết quả thật; chỉ ghi AC8 theo kết luận của CI khi bạn quyết định, không tự động.

**Phát hiện ngoài phạm vi:** `infra/README.md` mục 3 sai so với workflow từ trước (đã sửa cùng phiên vì phiên này đổi đúng mục đó); 7 commit có trailer ở trên; backlog giữ nguyên: C2/O6, O7, thẻ Cảnh tràn ≈ 21 px ở 480 px.

## Bằng chứng
`reports/self-study-99-d6-2026-12-19/` (git-ignored, chỉ có ở máy này): `README.md`; `e2e-rehearsal/` (`full-run/` gồm `rehearsal-full.log`, báo cáo HTML của 117 ca, `step-10.sh`, `step-11.sh`, `step-summary.md`; `induced-failure/` gồm log, `test-results/` với `trace.zip` và ảnh, `playwright-report/`, spec có chủ đích; `smoke-3-cases.log`; `INVALID_run1_…log`); `ac8-step/` (`before-verdict-fix/` 5 tình huống, `after-verdict-fix/` 7 tình huống và `scenarios.log`); `memory-step/`; `junit/` (JUnit mẫu và JUnit thật của macOS); `mutation/`; `tests/` (log và JUnit của lượt backend đầy đủ, `ac8_report` trên chúng); `lint/`; `harness/` (các script diễn tập, nằm ngoài kho khi chạy).
