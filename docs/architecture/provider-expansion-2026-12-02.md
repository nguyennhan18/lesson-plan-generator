# Mở rộng provider và nghiên cứu web trước Dàn ý

Ngày: 2026-12-02. Trạng thái: kế hoạch chi tiết, cập nhật theo yêu cầu chủ dự án; chưa thay đổi runtime/API. Các phần chi tiết dưới đây làm rõ và thay thế các lựa chọn sơ bộ còn mơ hồ ở phần đầu.
LessonAI HEAD: `56eb91f` (khác baseline handbook `5bec533`). OpenMAIC HEAD tham khảo: `e583e163`; bằng chứng dưới đây là mã checkout cục bộ, không phải phép thử dịch vụ thật.

## Phạm vi đã được chủ dự án chọn

Năm nhóm: LLM/chat (18 preset), ảnh (10), tìm kiếm web (9), tài liệu (6), đọc trang web (1). Tổng 44 preset. Google/Groq hiện có phải tiếp tục dùng được; Groq là cấu hình hiện hữu bổ sung ngoài danh sách 44 này.

Tìm kiếm chạy một lượt trước khi lập Dàn ý, khi đã cấu hình và bật. Tắt/chưa cấu hình thì bỏ qua. Khi bật và lời gọi thực thất bại, báo lỗi và bảo toàn Bản soạn. Nguồn web là tài liệu tham khảo chưa được xác nhận, không phải nguồn RAG đã duyệt hoặc mệnh đề toán `verified`.

## Kiểm tra riêng: OpenMAIC xử lý lỗi provider

Các đường dẫn bên dưới thuộc `/Users/nguyennhan18/OpenMAIC/`.

| Cơ chế | Bằng chứng mã | Hành vi đã đọc |
|---|---|---|
| Phân loại lỗi LLM | `lib/server/llm-fallback.ts`, `isRetryableLlmError` | Bóc chuỗi lỗi có chống vòng lặp; ưu tiên cờ `APICallError.isRetryable`, sau đó HTTP 408/409/429/>=500, cuối cùng tín hiệu lỗi mạng. Không coi mọi lỗi là lỗi tạm thời. |
| Hết quota khác quá tốc độ | `lib/server/llm-error-response.ts`, `isUpstreamQuotaExhausted`; `llm-fallback.ts`, `sameModelRetry` | Nhận mã rõ ràng như `insufficient_quota`, `credit_balance_exhausted`, giới hạn chi tiêu tổ chức/dự án, hoặc lỗi quota do adapter chuẩn hóa. Không suy ra hết quota chỉ từ HTTP 429. Hết quota thì không retry cùng model. |
| Dự phòng ở lời gọi thường | `lib/ai/llm.ts`, `callLLM` | Sau các lượt chính, lỗi hợp lệ hoặc đầu ra thực sự rỗng có thể chuyển đúng một lượt tới model dự phòng của capability. Lượt này đặt `maxRetries: 0`. JSON/nội dung không rỗng nhưng không đạt validator không tự kích hoạt fallback chỉ vì chất lượng đó. Content-filter không kích hoạt fallback. |
| Dự phòng khi stream | `lib/ai/llm.ts`, middleware `wrapStream` | Chờ SDK retry model chính (tham số mặc định 2), trừ quota rõ ràng. Không đổi model khi nội dung đã bắt đầu. Ghi nhớ lỗi dự phòng để không gọi lại provider dự phòng sau khi nó đã thất bại. |
| Retry ở cấp bước | `lib/server/generation/run/retry.ts` | Cảnh đầu cho tối đa 2 retry, cảnh tiếp theo 5. `sameModelRetry` có thể chặn retry theo quota/lỗi host. Không được hiểu con số này là chính sách chung cho mọi request hoặc web search. |
| Backoff cấp bước | `packages/@openmaic/generation/src/generation-retry.ts` | Bắt đầu 1 giây, tăng lũy thừa 2, thêm ngẫu nhiên 0–20%, tổng thời gian chờ mỗi lượt không vượt 16 giây. Hỗ trợ hủy cả khi chờ. Nhận 408/409/425/429/5xx; loại 400/401/403/404/422 và yêu cầu đã hủy. |
| Giữ thông tin HTTP | `lib/server/llm-provider-fetch.ts` | Giữ status, `retry-after`, rate-limit và request-id khi lọc body lỗi, để SDK xử lý. Không khẳng định vòng backoff cấp bước tự đọc Retry-After: hàm đã đọc không làm việc đó. |
| Hạn chế phát sinh 429 | `lib/server/provider-config.ts`, `getParallelSceneConcurrency` | Cấu hình cũ mặc định tuần tự; song song phải bật, chặn mức cấu hình ở 10. Đây không phải bằng chứng rằng mọi đường gọi đều có cùng giới hạn. |

Đây là các lớp khác nhau. Không sao chép đồng thời toàn bộ số retry của SDK, lời gọi và bước vào LessonAI: số request có thể nhân lên. Chưa chạy test OpenMAIC hoặc đo 503/429 thật.

## Chính sách đề xuất cho LessonAI

- Một nơi chịu trách nhiệm retry cho mỗi lời gọi; tắt retry tự động SDK khi gateway đã điều phối.
- Phân loại theo status và mã lỗi có cấu trúc; giữ nhận diện quota ngày của Gemini, bổ sung mã quota tương thích OpenAI.
- Lỗi tạm thời dùng backoff có jitter và thời hạn chung. Tôn trọng Retry-After nếu còn trong ngân sách; không chờ vượt thời hạn.
- Hết quota không retry cùng model. Chỉ chuyển sang model dự phòng đã cấu hình và có cùng khả năng. Model do giáo viên chọn cố định giữ quy tắc hiện tại, không âm thầm đổi.
- Lỗi xác thực, input và schema phải hiển thị đúng nguyên nhân; không che lỗi bằng dữ liệu mẫu. Giữ envelope `{code, message, request_id}`.
- Ghi nhận provider/model thực sự trả lời, nguyên nhân đổi tuyến và số lượt. Kiểm thử bằng clock/sleep giả và HTTP giả, không tiêu quota thật.
- Chưa đề xuất thêm circuit breaker hoặc thay đổi giới hạn worker/upload.

## Thiết kế triển khai

Catalog chỉ chứa metadata preset, adapter và khả năng. Connection chứa cấu hình endpoint/model và tham chiếu bí mật phía server. Capability chọn connection/model chính, dự phòng và trạng thái bật. Không trả key về trình duyệt hoặc lưu key trong JSON Bài giảng/localStorage.

Không coi 44 preset là 44 adapter giống nhau. Cần đối chiếu hợp đồng từng dịch vụ, đặc biệt OAuth/plan, Azure, Bedrock và các dịch vụ local. Preset chưa có adapter được kiểm chứng phải có trạng thái chưa hỗ trợ, không hiện như một lựa chọn đã dùng được.

Luồng: yêu cầu + nội dung tài liệu -> một truy vấn -> tìm kiếm -> ngữ cảnh có nguồn -> Dàn ý -> giáo viên duyệt -> dựng bài. Nội dung từ web là dữ liệu tham khảo không đáng tin cậy, không được dùng làm lệnh điều khiển hệ thống. Đọc URL phải chặn truy cập mạng nội bộ/metadata và kiểm tra redirect/DNS; endpoint local do chủ máy cấu hình là chính sách riêng.

Nguồn tham khảo cần đi cùng Bài giảng khi lưu/mở/xuất JSON. Lỗi tìm kiếm hoặc parse không ghi đè Bản soạn. Ảnh sinh ra phải được xem/chọn trước khi đưa vào slide và không thay thế đồ thị/BBT/hình toán đã kiểm chứng.

## API dự kiến — chưa được bổ sung

| Thao tác | API | Thay đổi dự kiến |
|---|---|---|
| Thêm | `GET /api/v1/providers/catalog` | Preset, capability và trạng thái hỗ trợ, không chứa secret. |
| Thêm | `GET /api/v1/providers/config` | Cấu hình đã che bí mật và trạng thái capability, yêu cầu owner. |
| Thêm | `POST /api/v1/providers/config` | Lưu cấu hình bằng Pydantic model, yêu cầu owner. |
| Thêm | `POST /api/v1/providers/check` | Kiểm tra connection đã chọn; báo rõ phép kiểm có gọi dịch vụ thật. Không dùng model dự phòng để báo model chính khỏe. |
| Thêm | `POST /api/v1/research/search` | Tìm kiếm theo cấu hình server, kết quả và nguồn có cấu trúc. |
| Thêm | `POST /api/v1/research/read` | Đọc URL có kiểm soát mạng, giới hạn byte/thời gian và thông tin nguồn. |
| Đổi | `POST /api/v1/workbench/outline` | Nghiên cứu trước Dàn ý, trả provenance/nguồn và trạng thái đã tìm hoặc bỏ qua. |
| Đổi | `POST /api/v1/ingest/parse-document` | Thêm định dạng/adapter tài liệu theo từng đợt; giữ DOCX/PPTX hiện có. |
| Thêm | `POST /api/v1/assets/generate-image` | Tạo ảnh qua capability đã cấu hình, trả asset hợp lệ để giáo viên chọn. |

Tên/field schema chính xác sẽ được ghi trong bản OpenAPI và bảng thay đổi cuối cùng; bảng trên là hợp đồng đề xuất. Các API tạo slide/KHBD phải được rà soát việc truyền nguồn trước khi quyết định có đổi schema. Không khôi phục endpoint đã trả 410.

## Các đợt và phạm vi file

1. Nền cấu hình + lỗi provider + tìm kiếm trước Dàn ý + UI cấu hình/nguồn + kiểm thử. Dự kiến hơn 15 file: module core cấu hình; schema provider/research; adapter provider/search; gateway; service nghiên cứu; service Dàn ý; schema Dàn ý; router provider/research; đăng ký route main; Workbench; workbenchActions; lưu Bài giảng; ít nhất ba bộ test backend/frontend; fixture OpenAPI; env.example; ADR; AGENTS; PROGRESS; tài liệu API.
2. Đọc web và tài liệu: adapter, chính sách mạng, giữ bố cục/công thức và kiểm thử tệp hỏng/timeout.
3. Ảnh: adapter, lưu asset, chọn ảnh và đưa vào slide; kiểm thử không tạo placeholder khi dịch vụ lỗi.
4. Mở rộng các adapter còn lại theo hợp đồng đã đối chiếu, ghi rõ preset đã kiểm tra giả lập và preset đã gọi thật. Không tuyên bố tích hợp thật chỉ vì đã khai báo ID.

Việc thực thi đợt 1 vượt ngưỡng 15 file trong AGENTS mục 3.5, cần chủ dự án xác nhận phạm vi này. Yêu cầu hiện tại đã cho phép mở rộng chức năng và liệt kê API; không hỏi lại quyết định đưa web search vào trước Dàn ý. Dependency mới, nếu cần, phải được nêu cụ thể trước khi thêm.

## Bằng chứng và nghiệm thu

Kiểm thử phải bao gồm 429 tạm thời so với quota, 503 rồi thành công, hết deadline, auth không retry, fallback bị chặn khi chọn model cố định, secret không lọt response, web tắt không gọi mạng, web lỗi giữ Bản soạn, nguồn còn sau lưu/mở, HTTP/URL nguy hiểm bị chặn.

Sau triển khai chạy test backend portable, lint tầng, frontend, build và E2E phù hợp; lưu kết quả thật và danh sách API thực sự thêm/đổi. Hiện chỉ nghiên cứu và soạn thiết kế: chưa chạy các suite, chưa thay đổi API/runtime, chưa tạo commit, chưa cập nhật AGENTS/PROGRESS. Các thay đổi chưa commit có sẵn được giữ nguyên.

## 1. Danh mục chi tiết 44 preset

Đây là trạng thái của **LessonAI**, không phải tuyên bố OpenMAIC hoặc nhà cung cấp chưa hỗ trợ. `existing` = đã có đường gọi hiện tại; `planned` = chưa triển khai; `blocked-design` = phải giải quyết ranh giới kỹ thuật trước khi triển khai. Chưa preset mới nào được gọi thử thật trong công việc này.

Các tên adapter là tên đề xuất trong LessonAI. Ánh xạ dựa trên registry và mã adapter của OpenMAIC (`lib/ai/providers.ts`, `lib/media/image-providers.ts`, `lib/media/adapters/`, `lib/web-search/`, `lib/pdf/constants.ts`, `lib/pdf/pdf-providers.ts`). Giao thức tương thích chỉ cho phép dùng chung transport; các tham số reasoning, JSON Schema, model, auth và lỗi vẫn phải kiểm chứng theo từng vendor.

Nhãn chi phí: **F** = có phần miễn phí được tài liệu chính thức xác nhận; **T** = dùng thử/tín dụng có điều kiện; **L** = tự chạy, không trả phí API cho vendor nhưng vẫn tốn máy/điện/vận hành và phải xem giấy phép model; **U** = chưa xác minh được miễn phí, ngân sách phải coi là có phí cho đến khi có bằng chứng. Không dùng miễn phí trên website/chat để suy ra API miễn phí. Nguồn F/T/L được ghi ở mục 2.

### LLM / chat — 18

| Preset ID | Adapter đề xuất | Trạng thái | Chi phí / ghi chú |
|---|---|---|---|
| `openai` | `OpenAIChatAdapter` / `OpenAIResponsesAdapter` theo model | planned | U; cấu hình API riêng, không dùng thuê bao ChatGPT để suy ra credit API. |
| `chatgpt-plan` | `ChatGPTPlanAdapter` riêng | blocked-design | U; cần xác minh cơ chế đăng nhập/ủy quyền được hỗ trợ cho ứng dụng này, vòng đời token và điều kiện tài khoản. Không nhập cookie phiên thủ công. |
| `azure` | `AzureOpenAIAdapter` | planned | U; cần endpoint tài nguyên, deployment, phiên bản API và phương thức xác thực. |
| `atlascloud` | `OpenAIChatAdapter` + profile AtlasCloud | planned | U; kiểm chứng model/endpoint/giới hạn. |
| `anthropic` | `AnthropicMessagesAdapter` | planned | U; chuẩn hóa content blocks, stop reason và schema; không giả định Chat Completions. |
| `bedrock` | `BedrockConverseAdapter` | blocked-design | U; cần vùng, model/inference profile, AWS credentials và phương án ký request/SDK. |
| `google` | `GeminiAdapter` tách từ gateway | existing | F theo model và quota [S1]; code hiện có không đồng nghĩa model còn quota. |
| `glm` | `OpenAIChatAdapter` + profile GLM | planned | U/candidate F: có nhóm tài liệu free-model, nhưng cần xác minh giá model và tài khoản cụ thể trước khi gắn nhãn F [S6]. |
| `qwen` | `OpenAIChatAdapter` + profile DashScope | planned | T, phụ thuộc vùng/tài khoản/model; nguồn hiện tại có khác biệt về vùng áp dụng [S8]. |
| `siliconflow` | `OpenAIChatAdapter` + profile SiliconFlow | planned | T: trang quốc tế nêu $1 credit khởi đầu; không coi toàn catalog miễn phí [S7]. |
| `doubao` | `OpenAIChatAdapter` + profile Ark | planned | U; chọn đúng endpoint/model hoặc deployment. |
| `openrouter` | `OpenAIChatAdapter` + profile OpenRouter | planned | F cho model `:free`, giới hạn riêng; không suy ra mọi model miễn phí [S2]. |
| `grok` | `OpenAIChatAdapter` + profile xAI | planned | U; kiểm chứng tính năng trên từng model. |
| `tencent-hunyuan` | `OpenAIChatAdapter` + profile TokenHub | planned | U; phân biệt endpoint Trung Quốc/quốc tế, không mặc định dùng API ký TC3. |
| `xiaomi` | `OpenAIChatAdapter` + profile MiMo | planned | U; preset này dùng cấu hình chat, không tự thêm Token Plan ngoài phạm vi. |
| `ollama` | `OpenAIChatAdapter` + profile Ollama local | planned | L khi chạy local; dịch vụ cloud có chính sách khác [S9]. |
| `lemonade` | `OpenAIChatAdapter` + profile Lemonade | planned | L, phụ thuộc phần cứng/model [S10]. |
| `openai-compatible` | `OpenAIChatAdapter` cấu hình endpoint | planned | U/L tùy endpoint; không có catalog model mặc định đáng tin, phải khai báo khả năng và kiểm tra. |

Giữ `groq` ngoài tổng 44: adapter hiện có được chuyển sang transport chung nhưng phải giữ tương thích; có Free Plan với quota theo model [S15]. Không tự thêm nhóm tài khoản dùng chung `deepseek`, `kimi`, `firecrawl`, TTS, ASR, video hoặc Token Plan vào phạm vi.

### Tạo ảnh — 10

| Preset ID | Adapter đề xuất | Trạng thái | Chi phí / ghi chú |
|---|---|---|---|
| `seedream` | `SeedreamImageAdapter` | planned | U; xác minh API tạo ảnh, kích thước và định dạng kết quả. |
| `openai-image` | `OpenAIImageAdapter` | planned | U; không áp quota của chat sang ảnh. |
| `qwen-image` | `QwenImageAdapter` | planned | T có điều kiện theo model/vùng nếu dashboard xác nhận [S8]; không áp dụng trial chat một cách mặc định. |
| `nano-banana` | `GeminiImageAdapter` | planned | U cho ngân sách; giá/free tier phải kiểm tra đúng image model ở [S1]. |
| `minimax-image` | `MiniMaxImageAdapter` | planned | U. |
| `grok-image` | `GrokImageAdapter` | planned | U. |
| `glm-image` | `GLMImageAdapter` | planned | F cho đúng `cogview-3-flash` theo tài liệu, không phải mọi model GLM ảnh [S5]. |
| `comfyui-image` | `ComfyUIWorkflowAdapter` | blocked-design | L; cần workflow được cho phép, model đã cài, submit/poll/download và kiểm soát node [S11]. |
| `lemonade-image` | `LemonadeImageAdapter` | planned | L; API ảnh có tài liệu riêng, kiểm tra model ảnh đã nạp [S10]. |
| `openrouter-image` | `OpenRouterImageAdapter` | planned | U; response đa phương thức khác endpoint Images; free chat không bảo đảm ảnh miễn phí. |

### Tìm kiếm web — 9

| Preset ID | Adapter đề xuất | Trạng thái | Chi phí / ghi chú |
|---|---|---|---|
| `tavily` | `TavilySearchAdapter` | planned | F: 1.000 credits/tháng; basic search 1 credit, advanced 2; không cần thẻ [S3]. |
| `exa` | `ExaSearchAdapter` | planned | F: Starter $10 balance reset đầu mỗi tháng; không cần phương thức thanh toán; phí tùy loại search [S4]. |
| `bocha` | `BochaSearchAdapter` | planned | U; chưa xác minh free API. |
| `brave` | `BraveSearchAPIAdapter` | planned | F có điều kiện: $5 credit/tháng mỗi plan, cần thẻ; không dùng scraper không-key làm mặc định [S12]. |
| `baidu` | `BaiduSearchAdapter` | planned | U; xác minh sản phẩm API và auth cụ thể. |
| `claude` | `AnthropicSearchToolAdapter` | planned | U; dùng công cụ search qua Messages, tính cả chi phí model/tool; không coi là search REST độc lập. |
| `minimax-search` | `MiniMaxSearchAdapter` | planned | U; chưa xác minh free API. |
| `doubao-search` | `DoubaoSearchToolAdapter` | planned | U; chuẩn hóa nguồn từ kết quả công cụ provider. |
| `searxng` | `SearXNGSearchAdapter` | planned | L; cần instance do chủ máy cấu hình, JSON output được bật; upstream vẫn có thể chặn/giới hạn [S13]. |

### Phân tích tài liệu — 6

| Preset ID | Adapter đề xuất | Trạng thái | Chi phí / ghi chú |
|---|---|---|---|
| `unpdf` | `UnpdfBrowserWorkerAdapter` (đề xuất) | blocked-design | L: thư viện JS, không phải API cloud; cần npm dependency và worker, giới hạn trang/byte [S14]. |
| `mineru` | `MinerULocalAdapter` | planned | L: kết nối dịch vụ tự triển khai; không cài model OCR nặng vào process FastAPI [S16]. |
| `mineru-cloud` | `MinerUCloudAdapter` | planned | U: tài liệu xác nhận API token + submit/poll; có nhánh nhẹ không-login nhưng không đủ bằng chứng gọi toàn dịch vụ là free [S17]. |
| `alidocmind` | `AliDocMindAdapter` | blocked-design | U; key pair/ký request, job bất đồng bộ và phương án SDK phải xác minh. |
| `minicpm-ocr` | `MiniCPMOCRJobAdapter` | planned | U cho hosted; local chỉ đánh dấu L sau khi xác minh implementation/license; không suy ra từ tên model. |
| `deepseek-ocr` | `DeepSeekOCRAPIAdapter` | planned | U cho API hosted; OpenMAIC gọi `/tools/ocr`, khác chạy model OCR open-weight local; cần xác minh hợp đồng chính thức trước triển khai. |

### Đọc nội dung trang web — 1

| Preset ID | Adapter đề xuất | Trạng thái | Chi phí / ghi chú |
|---|---|---|---|
| `builtin` | `SafeHTTPReaderAdapter` | planned | L/no vendor fee: HTTP + trích xuất HTML trong ứng dụng. Không vượt đăng nhập/paywall, không mặc định render JavaScript. |

## 2. Nguồn và điều kiện miễn phí

Đối chiếu ngày 2026-12-02; đây là điều kiện công khai, chưa xác minh quyền truy cập của tài khoản giáo viên. Free quota không phải SLA. Lưu `checked_at`, `source_url`, `scope` (model/region), `billing_kind`, `card_required`, `expires` và ghi chú vào metadata catalog; nếu chưa rõ dùng `unknown`, không điền 0 đồng.

- **S1** [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing): có free tier cho một số model, có giới hạn; miễn phí chat không bảo đảm image/grounding miễn phí. Free tier có chính sách sử dụng dữ liệu khác paid tier; phải xem trước khi gửi tài liệu lớp học.
- **S2** [OpenRouter free models](https://openrouter.ai/collections/free-models/): `:free` hiện giới hạn 20 request/phút, 50/ngày khi chưa đạt ngưỡng mua credit; mức ngày cao hơn có điều kiện nạp. Lượt thất bại cũng tính vào quota ngày. Không dùng router tự chọn model miễn phí nếu cần giữ phân công model cố định.
- **S3** [Tavily pricing](https://www.tavily.com/pricing), [credits](https://help.tavily.com/articles/8298987937-billing-credits-usage-limits): 1.000 credit/tháng, không cần thẻ; mức tiêu credit khác nhau theo kiểu yêu cầu. Chặn chuyển sang trả phí ngoài ý muốn.
- **S4** [Exa pricing](https://exa.ai/pricing): Starter $10 khi đăng ký và reset balance thành $10 đầu tháng, không cần phương thức thanh toán; bonus onboarding một lần không phải quota định kỳ.
- **S5** [CogView-3-Flash](https://docs.bigmodel.cn/cn/guide/models/free/cogview-3-flash): tài liệu nêu đây là model tạo ảnh miễn phí; vẫn cần key và kiểm tra giới hạn/tài khoản.
- **S6** [GLM-4.7-Flash](https://docs.bigmodel.cn/cn/guide/models/free/glm-4.7-flash): nằm trong đường dẫn free-model, nhưng nội dung đã đọc chưa cung cấp xác nhận giá đủ rõ; giữ candidate, chưa gắn nhãn miễn phí chắc chắn.
- **S7** [SiliconFlow pricing](https://www.siliconflow.com/pricing): $1 tín dụng khởi đầu ở site quốc tế; không xác nhận free tier vĩnh viễn hoặc áp dụng giống site Trung Quốc.
- **S8** [Model Studio new-user quota](https://help.aliyun.com/en/model-studio/new-free-quota), [thông báo vùng Singapore](https://www.alibabacloud.com/help/en/model-studio/new-free-quota-validity-adjustment): tài liệu quota hiện nói vùng Beijing, cần xác minh danh tính, hiệu lực 90 ngày; thông báo khác nói Singapore. Do khác phạm vi/thời điểm, dùng dashboard theo vùng/model làm điều kiện cuối; có thể tự chuyển tính phí khi hết quota, nên dùng Free Quota Only nếu có.
- **S9** [Ollama pricing](https://www.ollama.com/pricing): có chạy local trong gói free; cloud credits là cơ chế riêng.
- **S10** [Lemonade](https://github.com/lemonade-sdk/lemonade), [API](https://lemonade-server.ai/docs/api/openai/): phục vụ model local và có API ảnh; không suy ra phần cứng nào cũng chạy được.
- **S11** [ComfyUI](https://github.com/Comfy-Org/ComfyUI): triển khai local với workflow; node và weights có giấy phép/chi phí riêng.
- **S12** [Brave help](https://api-dashboard.search.brave.com/documentation/resources/help-feedback): $5 credit mỗi tháng mỗi plan, cần thẻ ngay cả khi prepay 0. Việc lưu kết quả có điều kiện riêng cần kiểm tra trước khi giữ bản chụp nguồn lâu dài.
- **S13** [SearXNG](https://docs.searxng.org/): tự vận hành; public instance không phải backend có bảo đảm cho ứng dụng.
- **S14** [unpdf](https://github.com/unjs/unpdf): thư viện JS cho trích xuất/render PDF; giới hạn tài nguyên do ứng dụng tự chịu. Bản đề xuất không tải font/CMap từ CDN ngoài một cách âm thầm.
- **S15** [Groq rate limits](https://console.groq.com/docs/rate-limits): quota theo model và tài khoản, kiểm tra dashboard thực tế; Groq nằm ngoài 44 preset mới được chọn.
- **S16** [MinerU](https://github.com/opendatalab/MinerU): tự triển khai, phải kiểm tra yêu cầu phần cứng và giấy phép của bản/model chọn dùng.
- **S17** [MinerU API](https://mineru.net/apiManage/docs): phân biệt API chính xác token và API nhẹ theo IP. Nhánh nhẹ tối đa 10 MB/20 trang, đầu ra Markdown; không thể coi tương đương nhánh có layout/formula đầy đủ. Không tăng giới hạn upload LessonAI theo giới hạn vendor.

Các preset U còn lại: chưa xác minh ưu đãi miễn phí trong lần lập kế hoạch này; không có bằng chứng miễn phí không có nghĩa chắc chắn không có ưu đãi. Mỗi adapter phải bổ sung link API/pricing chính thức và ngày kiểm tra trước khi được kích hoạt.

## 3. Dữ liệu cấu hình và trạng thái hỗ trợ

Tách ba đối tượng, không lưu tất cả vào Bài giảng:

1. `Preset`: ID, capability, adapter, auth scheme, vùng/endpoint được phép, pricing note, support status và contract evidence.
2. `Connection`: ID do ứng dụng tạo, preset, endpoint/vùng, tham chiếu secret, model cho phép, revision. Cấu hình mang phạm vi **máy cục bộ**, không sao chép mô hình workspace nhiều người dùng của OpenMAIC.
3. `Assignment`: capability hoặc task (`outline`, `content_deepen`, `content_build`, `chat`), connection/model chính, dự phòng, enabled. Việc thay phân công phải phù hợp ADR về vai trò và lựa chọn model cố định của giáo viên.

`support_status` độc lập `connection_status`: adapter đã làm không đồng nghĩa key còn tiền. Sau triển khai dùng `planned`, `implemented`, `contract-tested`, `live-verified`, `disabled`; hiển thị riêng `unconfigured`, `ready`, `auth_error`, `rate_limited`, `quota_exhausted`, `unavailable`. Live-verified phải có ngày/model/endpoint đã kiểm tra; không tự suy ra từ test mock.

Đề xuất secret giai đoạn đầu: `secret_ref` trỏ tới biến môi trường do chủ máy quản lý, không tạo API trả secret hoặc lưu khóa plaintext trong JSON dự án. Nhập/lưu key ngay trong UI, OAuth và AWS credential chain là các phần cần thiết kế kho bí mật riêng trước khi bật. Cấu hình không bí mật lưu atomic ở config dir, có revision chống ghi đè từ hai tab. Giữ `.env` hiện tại làm nguồn tương thích, không ghi đè nó.

## 4. Danh sách file và trách nhiệm

Đây là bản đồ file mục tiêu, không phải lệnh tạo toàn bộ stub ngay. Chỉ tạo adapter khi có hợp đồng và test tương ứng. Đường dẫn backend bên dưới tương đối với `app/backend/src/lessonai/`; frontend tương đối với `app/frontend/src/`.

### Backend nền và LLM

| File | Tạo/sửa | Trách nhiệm và ranh giới |
|---|---|---|
| `core/provider_catalog.py` | Tạo | 44 preset + Groq tương thích, metadata thuần, không import service hoặc SDK. |
| `core/provider_settings.py` | Tạo | I/O cấu hình atomic và revision; không import Pydantic schema ở tầng trên. |
| `core/provider_http.py` | Tạo | HTTP có thời hạn/byte limit, chính sách URL public và endpoint local đã được chủ máy cấu hình; bảo toàn mã lỗi/header. |
| `schemas/provider_settings.py` | Tạo | PresetView, ConnectionInput/View, Assignments, CheckRequest/Response; secret_ref không chứa giá trị khóa. |
| `services/provider_settings.py` | Tạo | Validate schema, resolve connection/assignment, kiểm tra owner phía route; chuyển dữ liệu giữa schema và core. |
| `llm/provider_errors.py` | Tạo | Chuẩn hóa lỗi Gemini/OpenAI và adapter khác, phân biệt rate limit/quota/auth/validation/cancel. |
| `llm/retry_policy.py` | Tạo | Quyết định thử lại/chuyển tuyến và thời gian chờ, không chứa logic Bài giảng; clock/random/sleep có thể tiêm cho test. |
| `llm/adapters/base.py` | Tạo | Hợp đồng text/structured output, usage, finish reason, request ID, khả năng model. |
| `llm/adapters/openai_chat.py` | Tạo | Transport dùng chung Chat Completions, không tự bật tính năng chưa được adapter khai báo. |
| `llm/adapters/profiles.py` | Tạo | Khác biệt vendor/model: reasoning, max tokens, response format, model discovery; tránh 12 bản sao transport. |
| `llm/adapters/openai_responses.py` | Tạo | Responses và chuẩn hóa output/usage riêng. |
| `llm/adapters/gemini.py` | Tạo | Bóc logic Google khỏi gateway; giữ hậu kiểm Pydantic và xử lý schema có kiểm thử. |
| `llm/adapters/anthropic.py` | Tạo | Messages, content blocks và structured output theo khả năng đã kiểm tra. |
| `llm/adapters/azure.py` | Tạo | Deployment/endpoint/API version; không nhầm deployment với tên model. |
| `llm/adapters/bedrock.py` | Sau quyết định | Converse và credential chain/ký request; không tự thêm dependency trước duyệt. |
| `llm/adapters/chatgpt_plan.py` | Sau quyết định | Chỉ làm khi xác minh cơ chế xác thực dùng được trong LessonAI; không mượn phiên Codex để gọi. |
| `llm/gateway.py` | Sửa | Điều phối adapter, deadline, retry/fallback, provenance; giữ các sửa log chưa commit hiện có. |
| `api/routes/providers.py` | Tạo | Catalog/config/check; chỉ orchestration, không chứa business logic hoặc secret trong response. |

### Nghiên cứu, tài liệu và ảnh

| File | Tạo/sửa | Trách nhiệm |
|---|---|---|
| `schemas/research.py` | Tạo | SourceRef, SearchResult, ResearchContext, ReadResult; tách snippet khỏi toàn văn và kết quả AI tổng hợp. |
| `services/research/search.py` | Tạo | Registry/search dispatch, một truy vấn, giới hạn số kết quả, chuẩn hóa lỗi. |
| `services/research/adapters/{tavily,exa,bocha,brave,baidu,claude,minimax,doubao,searxng}.py` | Tạo từng adapter | Mỗi file ánh xạ request/response của preset tương ứng; profile tool-search không dùng parser REST search chung. |
| `services/research/query_builder.py` | Tạo | Chuẩn hóa yêu cầu; viết lại truy vấn khi dài/có tài liệu, giữ query gốc nếu bước viết lại tùy chọn thất bại; không tạo nguồn giả. |
| `services/research/context.py` | Tạo | Gắn ID nguồn có kiểm soát, loại URL trùng, cắt theo ngân sách prompt, đánh dấu nội dung ngoài là dữ liệu. |
| `services/research/web_reader.py` | Tạo | `builtin`: tải HTML public qua transport an toàn, trích text/title/URL; không tự chạy JavaScript. |
| `api/routes/research.py` | Tạo | Search/read thủ công dùng chung service với bước tự động; require_owner. |
| `services/generation/workbench_outline.py` | Sửa | Nghiên cứu một lượt trước LLM, trả lỗi nếu search bật nhưng hỏng; không ghi dữ liệu khi chưa thành công. |
| `schemas/workbench_outline.py` | Sửa | Trường `research` optional; không nhét URL web vào `source_refs` corpus cũ. |
| `services/generation/content_deepen.py` | Sửa | Đưa nguồn đã có vào bước làm giàu khi chọn chính sách có nguồn; giữ giới hạn bổ sung ý. |
| `services/generation/workbench_slides.py`, `workbench_lesson_plan.py` | Sửa | Truyền ngữ cảnh nguồn qua bước dựng; kiểm tra source ID AI trả về thuộc tập đã gửi. |
| `schemas/document_analysis.py` | Tạo | Kết quả theo trang/block, text/formula/table/image, parser provenance và warnings. |
| `services/document_analysis/dispatcher.py` | Tạo | Chọn parser, giới hạn tài nguyên, không âm thầm đổi parser khi lỗi. |
| `services/document_analysis/adapters/{mineru,mineru_cloud,alidocmind,minicpm_ocr,deepseek_ocr}.py` | Tạo từng adapter | Submit/poll/download và chuẩn hóa layout. Poll job không gửi lại job create đã nhận ID. |
| `api/routes/ingest.py` | Sửa | Giữ DOCX/PPTX; thêm phân tích tài liệu qua endpoint mới có model trả về rõ. |
| `schemas/image_generation.py` | Tạo | Prompt/model/options được phép, asset/provenance, trạng thái lỗi. |
| `services/image_generation/dispatcher.py` | Tạo | Chọn adapter, kiểm tra capability và tránh gửi trùng request tạo ảnh tính tiền. |
| `services/image_generation/adapters/{seedream,openai,qwen,gemini,minimax,grok,glm,comfyui,lemonade,openrouter}.py` | Tạo từng adapter | Tạo ảnh, job polling nếu có, tải byte qua chính sách mạng; hỗ trợ đúng response base64/URL/multimodal. |
| `services/image_generation/assets.py` | Tạo | Xác minh magic bytes/MIME/kích thước, hash và quản lý asset cục bộ; không lưu URL hết hạn làm tài sản duy nhất. |
| `api/routes/generated_images.py` | Tạo | Tạo/đọc asset có owner, không lộ đường dẫn filesystem. |
| `main.py` | Sửa | Đăng ký router trong app factory, giữ middleware lỗi/origin/owner. |

`unpdf`: đề xuất worker trình duyệt để giữ backend single-process; nếu chọn hướng này, không tạo Python file giả mang tên adapter unpdf. Worker chỉ trả dữ liệu chưa tin cậy; backend vẫn validate. Nếu yêu cầu server nhận PDF qua API và tự parse unpdf, cần Node helper riêng — đó là quyết định khác, chưa được duyệt. Không đổi tên parser Python thành unpdf để tuyên bố đã hỗ trợ preset.

### Frontend, export, kiểm thử và tài liệu

| File | Tạo/sửa | Trách nhiệm |
|---|---|---|
| `features/workbench/WorkbenchProviderSettings.jsx` | Tạo | Chọn capability, connection/model, trạng thái hỗ trợ và ghi chú free/trial/local; không chứa secret. |
| `features/workbench/WorkbenchSources.jsx` | Tạo | Hiển thị nguồn, thời điểm tìm, snippet/fulltext distinction, trạng thái chưa xác nhận. |
| `features/workbench/WorkbenchImageGenerator.jsx` | Tạo | Prompt, trạng thái tạo, xem/chọn ảnh; thành công mới thêm vào slide. |
| `features/workbench/documentAnalysis.js` | Tạo | Điều phối upload hoặc worker local, hiển thị lỗi theo trang. |
| `features/workbench/workers/unpdf.worker.js` | Sau quyết định | Parse PDF bằng unpdf trong worker, giới hạn byte/trang; không thay công thức sai bằng mẫu. |
| `features/workbench/Workbench.jsx` | Sửa | Nối các dialog/panel và nhãn tiến trình nghiên cứu. |
| `features/workbench/workbenchActions.js` | Sửa | Tất cả request qua postJson; giữ Bản soạn khi lỗi; chuyển thiết lập legacy provider/model sang cấu hình mới có kiểm soát. |
| `App.jsx` | Sửa khi cần | Thêm state/callback trong store hiện tại, không tạo store thứ hai. |
| `shared/storage/lessonProject.js` | Sửa | Round-trip nguồn và asset, default trường mới khi mở v3 cũ; giữ v2 gốc. |
| `shared/storage/projectStore.js` | Chỉ khi cần | Phân loại trường authored/provenance trong fingerprint; không tự tăng schema_version. |
| Backend `exporters/*` liên quan | Rà soát trước sửa | Ảnh là byte bền vững khi export; nguồn mới không làm mất xác nhận sai hoặc lọt URL hỏng; nếu thêm trang nguồn phải có tiêu chí riêng. |
| `app/backend/tests/test_provider_settings.py` | Tạo | Catalog, secret redaction, revision, owner/origin và cấu hình hỏng. |
| `app/backend/tests/test_provider_retry.py` | Tạo | Ma trận HTTP/quota/deadline/fallback/cancel; kiểm đếm số lời gọi. |
| `app/backend/tests/test_research.py` | Tạo | Tắt/bật/lỗi/rỗng, provenance, URL và prompt budget. |
| `app/backend/tests/test_document_analysis.py` | Tạo | Tệp hỏng, layout/formula, lỗi polling, tài liệu quá lớn, giữ draft. |
| `app/backend/tests/test_image_generation.py` | Tạo | Submit trùng, response hỏng, URL không an toàn, ảnh giả/placeholder bị từ chối. |
| `app/backend/tests/test_workbench_outline.py`, test slide/KHBD liên quan | Sửa | Kiểm toàn luồng truyền nguồn và trường optional tương thích. |
| `app/backend/tests/fixtures/api_contract.json` | Sửa có diff kiểm tra | Chỉ schema/path được liệt kê trong bảng API, không regenerate rồi chấp nhận mọi thay đổi. |
| `app/frontend/tests/provider-settings.test.js`, `research-storage.test.js` | Tạo | UI capability và round-trip v2/v3/nguồn/asset. |
| `app/frontend/e2e/ban-lam-viec.spec.js` | Sửa | Web tắt không gọi; web lỗi giữ bài; cấu hình mới; chọn ảnh; không gọi vendor thật. |
| `infra/env.example` | Sửa | Biến cấu hình/secret_ref mẫu, không có key thật. |
| `docs/adr/0015-provider-capabilities-va-nghien-cuu-truoc-dan-y.md` | Tạo proposed trước | Ghi rõ phần thay thế ADR 0014, chính sách nguồn và lỗi; xác minh số ADR chưa bị dùng trước khi tạo. |
| `docs/architecture/provider-api-changes.md` | Tạo khi thực thi | API trước/sau, fields, mã lỗi, migration, bằng chứng test. |
| `AGENTS.md`, `project-management/PROGRESS.md` | Sửa khi có runtime thật | Cập nhật trạng thái và quy tắc đúng mã; không ghi các preset planned là đã dùng được. |

Các tên thư mục adapter theo nhóm không cho phép đảo chiều tầng import: llm không được import services; core không import schemas; orchestration đa khả năng nằm ở services. Không thêm ignore_imports để vượt lint.

## 5. API mục tiêu và tính tương thích

Bảng này thay thế lựa chọn sơ bộ về mở rộng ingest ở trên: ưu tiên **endpoint analyze mới** để giữ response parse-document hiện tại. Tất cả endpoint có cấu hình, gọi mạng, đọc asset hoặc thao tác trạng thái phải yêu cầu owner và kiểm tra local origin; không tin endpoint/base_url do người gọi tự gửi nếu chưa được lưu hợp lệ.

| Method/path | Đầu vào chính | Đầu ra chính / thay đổi |
|---|---|---|
| GET `/api/v1/providers/catalog` | Không | preset, capability, adapter support, pricing evidence; không key. |
| GET `/api/v1/providers/config` | Owner | config revision, connections đã che bí mật, assignments, configured status. |
| POST `/api/v1/providers/config` | expected_revision, connections, assignments | revision mới; conflict 409 nếu cũ; không tự gọi vendor. |
| POST `/api/v1/providers/check` | connection_id, capability, model, mode | `config_only` không gọi mạng; `live` có thể tiêu quota, do giáo viên bấm; trả đúng model đã thử, tuyệt đối không fallback để báo healthy. |
| POST `/api/v1/research/search` | query, bounded context tùy chọn | query_used, sources, context, provider, thời điểm; một lượt search. |
| POST `/api/v1/research/read` | URL public | URL cuối hợp lệ, title, text, fetched_at, truncated, hash; không trả raw HTML có script. |
| POST `/api/v1/workbench/outline` | Giữ request cũ; thêm document context có giới hạn nếu được chọn | Thêm `research` optional: status, query, sources, provenance. Trạng thái skipped phân biệt disabled/unconfigured. |
| POST `/api/v1/workbench/slides`, `/slides/item`, `/lesson-plan` | Thêm research context optional khi cần truyền từ Bài giảng | Giữ cấu trúc chính; tham chiếu nguồn chưa xác nhận, không giả mạo registry RAG. Cần chốt fingerprint trước thay đổi. |
| POST `/api/v1/ingest/analyze-document` | multipart file + preset/connection ID | Kết quả block/page có provenance; lỗi giữ định dạng envelope chung. |
| POST `/api/v1/ingest/parse-document` | Không đổi | Giữ DOCX/PPTX và response hiện tại. |
| POST `/api/v1/assets/generate-image` | prompt, connection/model, allowlisted options, operation_id | asset_id + metadata/provenance; operation_id hạn chế double-click, không cam kết exactly-once với vendor không hỗ trợ. |
| GET `/api/v1/assets/{asset_id}` | Owner | Byte ảnh đã kiểm tra, MIME cố định; chỉ ID đã đăng ký, không nhận path tùy ý. |

Job tài liệu/ảnh lâu hơn thời hạn hiện tại: phải đo trước, không tự tăng `jobs.py`/`uploads.py`. Nếu cần API `202 + job status/cancel`, phải bổ sung vào diff API và quyết định vòng đời job; chưa coi là đã được thiết kế xong. Nhánh unpdf browser không được quảng cáo là hỗ trợ parse server qua endpoint analyze.

Mã lỗi dự kiến (giá trị mới trong `detail.code`, không thêm field): `provider_not_configured`, `provider_disabled`, `provider_auth_failed`, `provider_rate_limited`, `provider_quota_exhausted`, `provider_unavailable`, `provider_invalid_output`, `provider_deadline_exceeded`, `research_no_results`, `unsafe_url`, `provider_config_conflict`. Giữ các mã generation hiện tại cho caller cũ qua mapping; quyết định mapping cuối được ghi vào API change log và test.

## 6. Xung đột và vấn đề có thể gặp

| Vấn đề / xung đột | Tác động | Xử lý trước khi bật |
|---|---|---|
| ADR 0014 ghi không web search và hai bước Gemini | Thêm lựa chọn provider chưa loại bỏ phụ thuộc Gemini ở deepen/build | ADR mới nêu chính xác phần thay thế; cấu hình theo task; kiểm cả ba bước outline/deepen/build. |
| ADR 0010 yêu cầu phân công vai trò/model khác nhau, runtime hiện chỉ đáp ứng một phần | Fallback có thể dùng lại model đã tạo đầu vào | Ghi rõ giới hạn hiện tại; kiểm lineage model khi triển khai phân công, không tự tuyên bố đã có đủ năm vai trò. |
| RAG `source_refs` và `web_sources` đã bị gỡ | Dùng chung trường có thể làm nguồn web trông như đã được duyệt | `research.sources` riêng, ID host tạo, không thêm reviewer/approved vào registry. |
| Chỉ tìm trước Dàn ý nhưng deepen vẫn viết ý mới | Ý cuối có thể không được nguồn tìm thấy hỗ trợ | Phân biệt có nguồn tham khảo và có bằng chứng cho từng phát biểu; không gắn nhãn verified; truyền nguồn và kiểm ID, giáo viên vẫn duyệt. |
| Truy vấn tự viết lại sai hoặc quá dài | Nguồn lệch chủ đề, lãng phí quota | Hiển thị query_used; clip tài liệu có kiểm soát, query gốc là phương án khi rewrite tùy chọn hỏng; không sửa chủ đề giáo viên. |
| Search thành công nhưng không có kết quả | Không có bằng chứng dù HTTP 200 | Đề xuất báo `research_no_results`, giữ bài; cho giáo viên chủ động tắt search/thay query rồi thử lại. Không âm thầm tiếp tục như đã có nguồn. |
| Một cặp provider/model legacy trong localStorage | Ghi đè assignment mới hoặc bỏ qua lựa chọn giáo viên | Chuyển đổi preference có quy tắc; không import key từ browser; model pinned không đổi ngầm. |
| Pydantic/JSON Schema mỗi vendor khác nhau | Chat gọi thành công nhưng tạo Dàn ý/slide hỏng | Capability theo model: structured output, context limit, reasoning; hậu kiểm luôn bằng schema nội bộ. Không ép extra=allow để xanh. |
| Làm sạch schema Gemini hiện có gotcha | Refactor adapter có thể xóa property trùng keyword hoặc làm sai oneOf | Regression fixture schema trước/sau; xử lý riêng có bằng chứng, không trộn thay đổi khó kiểm chứng. |
| Retry nhiều tầng và 429 quota | Chờ lâu, lặp tính phí, làm đầy quota nhanh hơn | Một ngân sách tổng, SDK retry tắt khi điều phối ngoài; quota rõ ràng không retry cùng model; không nhân 5 retry OpenMAIC vào mọi bước. |
| Request ảnh/OCR timeout sau khi vendor nhận | Gửi lại có thể tạo hai job/tính tiền hai lần | Lưu upstream job ID khi có; poll trạng thái; idempotency key nếu vendor hỗ trợ; báo trạng thái chưa xác định thay vì tự submit lại. |
| Transport xóa body lỗi | Mất mã insufficient_quota, phân loại 429 sai | Phân loại structured body trong server trước khi redaction; log đã che key; giữ header Retry-After/request ID. |
| SSRF khi đọc URL hoặc tải ảnh kết quả | Truy cập localhost, metadata, DNS rebinding, redirect sang nội bộ | Vetted DNS/pinned connection hoặc transport tương đương; kiểm từng redirect; tách policy endpoint local do chủ máy đăng ký. Chỉ kiểm chuỗi URL là không đủ. |
| Prompt injection trong trang/tài liệu | Nội dung ngoài điều khiển prompt hoặc sinh URL giả | Ngữ cảnh được phân định là dữ liệu, allowlist source IDs, không trao quyền tool theo nội dung trang. |
| Lưu nguồn/ảnh trong v3 | normalizeLesson có thể bỏ trường mới; file lớn gây quota IndexedDB | Test round-trip, budget asset, v3 cũ đọc được; không tăng schema_version nếu chưa được duyệt. |
| Fingerprint và chữ ký xác nhận | Sửa nguồn/ảnh có thể giữ token sai hoặc vô hiệu token không cần thiết | Quyết định field authored so với metadata; đổi nội dung phải mất xác nhận; timestamp truy cập không tự coi là đổi nội dung. |
| Ảnh URL có hạn hoặc máy khác thiếu asset | PPTX/JSON xuất được lúc đầu nhưng mở lại mất ảnh | Lưu byte/hash bền vững khi nhập vào Bài giảng; kiểm export/import offline, không dùng placeholder. |
| OCR sai công thức, dấu, chỉ số | Sai nội dung Toán dù kết quả parse có text | Giữ trang/block và liên kết ảnh gốc; đánh dấu cần xem lại, test tiếng Việt/công thức; OCR không phải kiểm chứng toán. |
| unpdf thuộc JS, backend Python | Thêm Node service phá giả định single-process | Worker browser là đề xuất ưu tiên; dependency cần duyệt; không đổi preset sang Python parser dưới cùng nhãn. |
| Bedrock/AliDocMind/ChatGPT Plan auth | Không thể giải bằng một ô API key; cần vòng đời token/region/SDK | Block preset đến khi có thiết kế auth và quyền API phù hợp; không chép session/cookie từ ứng dụng khác. |
| Dependency/model tự chạy | Cài nặng, xung đột Python 3.13 hoặc thiếu RAM/GPU | Kết nối server local riêng do người dùng vận hành; kiểm version/hardware, không âm thầm tải model. |
| Free tier và vùng/quyền tài khoản | 429, auto-charge, model biến mất | Nhãn F/T/L/U theo model/vùng/ngày, free-only nếu có, không fallback sang paid khi chưa cấu hình cho phép. |
| Quyền lưu kết quả search, tài liệu riêng | Nguồn không cho lưu dài hạn hoặc tài liệu được gửi cloud ngoài ý định | Kiểm điều kiện vendor trước bật retention, cho thấy cloud/local; chỉ gửi phần cần thiết; không lưu toàn trang mặc định. |
| Catalog có 44 ID nhưng adapter chưa chạy | UI gây hiểu lầm đã hỗ trợ | Trạng thái planned/blocked hiển thị rõ; không cho chọn ở assignment hoạt động. |
| Code OpenMAIC có thể có license khác | Sao chép nguyên adapter tạo nghĩa vụ license | Dùng làm tài liệu tham khảo; kiểm LICENSE trước sao chép, ưu tiên triển khai theo hợp đồng chính thức. |
| Workspace đang có sửa gateway/test/docs chưa commit | Ghi đè công việc hiện có | Giữ patch hiện tại, review diff từng file, commit theo topic với named files sau khi scope được chốt. |

## 7. Thứ tự thực thi và tiêu chí hoàn thành

| Đợt | Phạm vi cụ thể | Điều kiện hoàn thành |
|---|---|---|
| P0 — thiết kế | Bản kế hoạch này, catalog 44, ma trận free, rủi ro và API | Owner có thể thấy rõ planned/blocked và các quyết định chưa giải quyết. |
| P1 — nền | Catalog tất cả ID; config không bí mật; error/retry; tách Google/Groq; OpenAI-compatible và OpenAI; UI cấu hình | Existing flows xanh; secret không lộ; số lần gọi đúng; model pinned được giữ; không tự mở hết 44 preset. |
| P2 — nghiên cứu | Tavily và Exa trước; builtin reader; sources trong outline/storage; truyền nguồn đến deepen/build | Search đúng một lượt; bật/tắt/lỗi/rỗng có test; không đánh dấu nguồn approved; URL unsafe bị chặn. |
| P3 — tài liệu/ảnh khả dụng đầu tiên | MinerU local/cloud theo hợp đồng; GLM image và OpenAI image; lựa chọn unpdf được chốt riêng | Fixture công thức/tiếng Việt, ảnh hợp lệ, export/import không mất tài sản; chống duplicate job. |
| P4 — hoàn thiện 44 preset | Thêm từng adapter còn lại, gồm auth đặc thù sau quyết định | Mỗi preset có API/pricing evidence, contract tests; live check chỉ với tài khoản cho phép. Không dùng một green test chung để tuyên bố 44 tích hợp live. |

Không ước lượng ngày công chính xác trước spike auth/local worker và thử chất lượng output. Critical path: config + safe transport -> adapter -> research context -> lưu Bài giảng/API -> UI -> E2E. Có thể đưa các nhóm về disabled khi cần rollback; lỗi giữa một lần chạy không được tự đổi sang chế độ không có nguồn.

Các quyết định cần chủ dự án trước phần liên quan: phạm vi runtime >15 file; secret_ref trước hay thêm kho bí mật UI; unpdf browser worker hay Node helper; auth ChatGPT Plan/Bedrock/AliDocMind; job bất đồng bộ nếu đo thực tế vượt giới hạn; thay schema_version/worker limit/dependency nếu phát sinh. Không có quyết định nào trong danh sách này được coi là đã duyệt chỉ vì có trong kế hoạch.

## 8. Kiểm tra bản kế hoạch

Tác vụ hiện tại chỉ sửa tài liệu này. Không tạo runtime module, không cài dependency, không gọi API tính tiền, không sửa OpenMAIC, không cập nhật trạng thái triển khai trong AGENTS/PROGRESS. Khi bàn giao kế hoạch phải kiểm đếm ID độc nhất theo nhóm 18/10/9/6/1, đối chiếu nguồn miễn phí và chạy kiểm tra whitespace; không cần chạy suite ứng dụng cho một thay đổi tài liệu.
