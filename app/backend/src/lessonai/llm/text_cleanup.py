"""Text cleanup shared by every structured-output LLM call, regardless of provider.

Extracted from `llm/gateway.py` (ADR 0015 adapter split) with no behaviour change:
both the Gemini and the Groq/OpenAI-compatible call paths need the same two fixes
before `response_schema.model_validate_json(...)`.
"""
import re

# Regex tìm và sửa lỗi thiếu escape cho các lệnh LaTeX phổ biến trong toán THPT
_LATEX_CMDS = r'(?:sqrt|frac|vec|mathbf|perp|alpha|beta|gamma|Delta|pi|approx|le|ge|neq|in|subset|cap|cup|times)'
_FIX_PATTERN = re.compile(r'(?<!\\)\\(?=' + _LATEX_CMDS + r'\b)')


def fix_latex_backslashes(raw_text: str) -> str:
    r"""
    Tự động chuyển đổi các dấu gạch chéo ngược đơn (\sqrt) thành dấu thoát kép (\\sqrt)
    trong chuỗi JSON để bảo vệ trình phân tích cú pháp json.loads không bị ném ngoại lệ.
    """
    return _FIX_PATTERN.sub(r'\\\\', raw_text)


def strip_markdown_json_fence(text: str) -> str:
    """
    Làm sạch các khối suy luận <think>...</think> và đoạn bọc markdown ```json ... ```
    do một số LLMs (như Qwen, DeepSeek, Gemini) tự ý thêm vào.
    """
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.DOTALL).strip()
    if text.startswith("```json"):
        text = text[7:]
    elif text.startswith("```"):
        text = text[3:]
    if text.endswith("```"):
        text = text[:-3]
    text = text.strip()

    # Trích xuất đối tượng JSON ngoài cùng nếu còn sót văn bản dẫn nhập/kết luận
    first_brace = text.find("{")
    last_brace = text.rfind("}")
    if first_brace != -1 and last_brace != -1 and last_brace > first_brace:
        text = text[first_brace : last_brace + 1]
    return text.strip()
