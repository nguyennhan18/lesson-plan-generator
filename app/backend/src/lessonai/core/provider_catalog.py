"""Metadata-only catalog of the 44 provider presets from ADR 0015, plus Groq.

Pure data: no SDK import, no network call, no secret value. `support_status` here
tells the UI whether a preset can be picked for an active Assignment yet; it is
independent of runtime `connection_status` (ready/auth_error/rate_limited/...),
which belongs to `services/provider_settings.py` once Connection exists.

Counts matched against the plan (`docs/architecture/provider-expansion-2026-12-02.md`,
section 1) by `tests/test_provider_settings.py`: llm=18, image=10, search=9,
document=6, web_read=1, plus `groq` kept outside the 44.
"""
from dataclasses import dataclass
from typing import Literal

Capability = Literal["llm", "image", "search", "document", "web_read"]
# existing: already wired into llm/gateway.py before ADR 0015. planned: no adapter yet.
# blocked-design: needs an auth/secret design decision before an adapter can start.
# contract-tested: adapter written, tested against a fake client, no real vendor call yet.
# live-verified: a real vendor call succeeded through the adapter at least once (see note for date/model).
SupportStatus = Literal["existing", "planned", "blocked-design", "contract-tested", "live-verified"]
# F = documented free tier, T = trial/conditional credit, L = self-hosted (no vendor fee,
# still costs hardware/ops), U = not verified free yet, budget as paid until evidence exists.
CostLabel = Literal["F", "T", "L", "U"]


@dataclass(frozen=True)
class Preset:
    id: str
    capability: Capability
    adapter: str
    support_status: SupportStatus
    cost_label: CostLabel
    note: str


PRESETS: tuple[Preset, ...] = (
    # LLM / chat — 18
    Preset("openai", "llm", "OpenAIChatAdapter/OpenAIResponsesAdapter", "contract-tested", "U",
           "call_openai_chat() viết + test bằng client giả (2026-12-03); chưa gọi vendor thật."),
    Preset("chatgpt-plan", "llm", "ChatGPTPlanAdapter", "blocked-design", "U",
           "Cần xác minh cơ chế đăng nhập/ủy quyền, vòng đời token; không nhập cookie phiên thủ công."),
    Preset("azure", "llm", "AzureOpenAIAdapter", "planned", "U",
           "Cần endpoint tài nguyên, deployment, phiên bản API và phương thức xác thực."),
    Preset("atlascloud", "llm", "OpenAIChatAdapter+profile AtlasCloud", "planned", "U",
           "Kiểm chứng model/endpoint/giới hạn."),
    Preset("anthropic", "llm", "AnthropicMessagesAdapter", "planned", "U",
           "Chuẩn hóa content blocks, stop reason và schema; không giả định Chat Completions."),
    Preset("bedrock", "llm", "BedrockConverseAdapter", "blocked-design", "U",
           "Cần vùng, model/inference profile, AWS credentials và phương án ký request/SDK."),
    Preset("google", "llm", "GeminiAdapter", "existing", "F",
           "Theo model và quota [S1]; code hiện có không đồng nghĩa model còn quota."),
    Preset("glm", "llm", "OpenAIChatAdapter+profile GLM", "planned", "U",
           "Candidate F: có nhóm free-model nhưng cần xác minh giá model/tài khoản [S6]."),
    Preset("qwen", "llm", "OpenAIChatAdapter+profile DashScope", "planned", "T",
           "Phụ thuộc vùng/tài khoản/model; nguồn hiện tại khác biệt về vùng [S8]."),
    Preset("siliconflow", "llm", "OpenAIChatAdapter+profile SiliconFlow", "planned", "T",
           "Trang quốc tế nêu $1 credit khởi đầu; không coi toàn catalog miễn phí [S7]."),
    Preset("doubao", "llm", "OpenAIChatAdapter+profile Ark", "planned", "U",
           "Chọn đúng endpoint/model hoặc deployment."),
    Preset("openrouter", "llm", "OpenAIChatAdapter+profile OpenRouter", "planned", "F",
           "Model `:free` miễn phí, giới hạn riêng; không suy ra mọi model miễn phí [S2]."),
    Preset("grok", "llm", "OpenAIChatAdapter+profile xAI", "planned", "U",
           "Kiểm chứng tính năng trên từng model."),
    Preset("tencent-hunyuan", "llm", "OpenAIChatAdapter+profile TokenHub", "planned", "U",
           "Phân biệt endpoint Trung Quốc/quốc tế, không mặc định dùng API ký TC3."),
    Preset("xiaomi", "llm", "OpenAIChatAdapter+profile MiMo", "planned", "U",
           "Preset dùng cấu hình chat, không tự thêm Token Plan ngoài phạm vi."),
    Preset("ollama", "llm", "OpenAIChatAdapter+profile Ollama local", "planned", "L",
           "Chạy local; dịch vụ cloud có chính sách khác [S9]."),
    Preset("lemonade", "llm", "OpenAIChatAdapter+profile Lemonade", "planned", "L",
           "Phụ thuộc phần cứng/model [S10]."),
    Preset("openai-compatible", "llm", "OpenAIChatAdapter cấu hình endpoint", "planned", "U",
           "Không có catalog model mặc định đáng tin, phải khai báo khả năng và kiểm tra."),
    # Image — 10
    Preset("seedream", "image", "SeedreamImageAdapter", "planned", "U",
           "Xác minh API tạo ảnh, kích thước và định dạng kết quả."),
    Preset("openai-image", "image", "OpenAIImageAdapter", "planned", "U",
           "Không áp quota của chat sang ảnh."),
    Preset("qwen-image", "image", "QwenImageAdapter", "planned", "T",
           "Có điều kiện theo model/vùng nếu dashboard xác nhận [S8]."),
    Preset("nano-banana", "image", "GeminiImageAdapter", "planned", "U",
           "Giá/free tier phải kiểm tra đúng image model ở [S1]."),
    Preset("minimax-image", "image", "MiniMaxImageAdapter", "planned", "U", "."),
    Preset("grok-image", "image", "GrokImageAdapter", "planned", "U", "."),
    Preset("glm-image", "image", "GLMImageAdapter", "planned", "F",
           "F cho đúng `cogview-3-flash` theo tài liệu, không phải mọi model GLM ảnh [S5]."),
    Preset("comfyui-image", "image", "ComfyUIWorkflowAdapter", "blocked-design", "L",
           "Cần workflow được cho phép, model đã cài, submit/poll/download, kiểm soát node [S11]."),
    Preset("lemonade-image", "image", "LemonadeImageAdapter", "planned", "L",
           "API ảnh có tài liệu riêng, kiểm tra model ảnh đã nạp [S10]."),
    Preset("openrouter-image", "image", "OpenRouterImageAdapter", "planned", "U",
           "Response đa phương thức khác endpoint Images; free chat không bảo đảm ảnh miễn phí."),
    # Web search — 9
    Preset("tavily", "search", "TavilySearchAdapter", "planned", "F",
           "1.000 credits/tháng; basic 1 credit, advanced 2; không cần thẻ [S3]."),
    Preset("exa", "search", "ExaSearchAdapter", "planned", "F",
           "Starter $10 balance reset đầu tháng; không cần phương thức thanh toán [S4]."),
    Preset("bocha", "search", "BochaSearchAdapter", "planned", "U", "Chưa xác minh free API."),
    Preset("brave", "search", "BraveSearchAPIAdapter", "planned", "F",
           "$5 credit/tháng mỗi plan, cần thẻ; không dùng scraper không-key làm mặc định [S12]."),
    Preset("baidu", "search", "BaiduSearchAdapter", "planned", "U",
           "Xác minh sản phẩm API và auth cụ thể."),
    Preset("claude", "search", "AnthropicSearchToolAdapter", "planned", "U",
           "Dùng công cụ search qua Messages, tính cả chi phí model/tool."),
    Preset("minimax-search", "search", "MiniMaxSearchAdapter", "planned", "U", "Chưa xác minh free API."),
    Preset("doubao-search", "search", "DoubaoSearchToolAdapter", "planned", "U",
           "Chuẩn hóa nguồn từ kết quả công cụ provider."),
    Preset("searxng", "search", "SearXNGSearchAdapter", "planned", "L",
           "Cần instance do chủ máy cấu hình, JSON output bật; upstream vẫn có thể chặn [S13]."),
    # Document analysis — 6
    Preset("unpdf", "document", "UnpdfBrowserWorkerAdapter (đề xuất)", "blocked-design", "L",
           "Thư viện JS, không phải API cloud; cần npm dependency và worker [S14]."),
    Preset("mineru", "document", "MinerULocalAdapter", "planned", "L",
           "Tự triển khai; không cài model OCR nặng vào process FastAPI [S16]."),
    Preset("mineru-cloud", "document", "MinerUCloudAdapter", "planned", "U",
           "Nhánh nhẹ không-login không đủ bằng chứng là free toàn dịch vụ [S17]."),
    Preset("alidocmind", "document", "AliDocMindAdapter", "blocked-design", "U",
           "Key pair/ký request, job bất đồng bộ và phương án SDK phải xác minh."),
    Preset("minicpm-ocr", "document", "MiniCPMOCRJobAdapter", "planned", "U",
           "U cho hosted; local chỉ L sau khi xác minh implementation/license."),
    Preset("deepseek-ocr", "document", "DeepSeekOCRAPIAdapter", "planned", "U",
           "Cần xác minh hợp đồng chính thức trước triển khai."),
    # Web read — 1
    Preset("builtin", "web_read", "SafeHTTPReaderAdapter", "planned", "L",
           "HTTP + trích xuất HTML trong ứng dụng; không vượt đăng nhập/paywall, không render JS."),
)

# Groq is outside the 44; kept for catalog completeness since it is an existing route.
GROQ_PRESET = Preset("groq", "llm", "OpenAIChatAdapter (transport chung)", "existing", "F",
                      "Free Plan với quota theo model [S15]; ngoài 44 preset mới được chọn.")

ALL_PRESETS: tuple[Preset, ...] = PRESETS + (GROQ_PRESET,)

# The one environment variable each callable preset takes its key from: `llm/gateway.py` builds a single client per provider from it.
# A connection naming another variable would be shown as set up while every call still used this key.
KEY_ENV = {"google": "GEMINI_API_KEY", "groq": "GROQ_API_KEY"}


def presets_by_capability(capability: Capability) -> tuple[Preset, ...]:
    return tuple(p for p in PRESETS if p.capability == capability)
