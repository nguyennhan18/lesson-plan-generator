"""Text cleanup shared by every structured-output LLM call, regardless of provider.

Extracted from `llm/gateway.py` (ADR 0015 adapter split) with no behaviour change:
both the Gemini and the Groq/OpenAI-compatible call paths need the same two fixes
before `response_schema.model_validate_json(...)`. Since the merge of the self-study line, `fix_latex_backslashes`
also folds a doubly escaped known command back to one escape (DR-H1).
"""
import re

# Regex tìm và sửa lỗi thiếu escape cho các lệnh LaTeX phổ biến trong toán THPT
_LATEX_CMDS = r'(?:sqrt|frac|vec|mathbf|perp|alpha|beta|gamma|Delta|pi|approx|le|ge|neq|in|subset|cap|cup|times)'
_FIX_PATTERN = re.compile(r'(?<!\\)\\(?=' + _LATEX_CMDS + r'\b)')

# Mô hình đôi khi thoát mỗi dấu `\` hai lần: `\\\\frac` trong chuỗi JSON, giải mã còn `\\frac`, và KaTeX vẽ một dấu xuống dòng rồi chữ "frac" (DR-H1).
# Chỉ bốn dấu `\` liên tiếp đứng NGAY TRƯỚC một lệnh trong danh sách kín này bị coi là lỗi đó. Dấu xuống dòng `\\`, ô đứng ngay sau nó (`\\c`) và mọi
# chuỗi dấu `\` khác giữ nguyên; lệnh ngoài danh sách cũng giữ nguyên: không đoán.
_DOUBLED_CMDS = (
    r'(?:frac|dfrac|tfrac|sqrt|cdot|cdots|ldots|times|div|pm|mp|lim|infty|to|sin|cos|tan|cot|ln|log|exp|sum|prod|int|partial'
    r'|left|right|bigl|bigr|big|Big|begin|end|text|mathrm|mathbf|mathbb|displaystyle|quad|qquad'
    r'|le|leq|ge|geq|ne|neq|approx|equiv|in|notin|subset|subseteq|supset|cap|cup|setminus|emptyset|varnothing|forall|exists'
    r'|perp|parallel|angle|vec|overrightarrow|overline|widehat|hat|bar'
    r'|alpha|beta|gamma|delta|Delta|theta|lambda|mu|pi|sigma|omega|varphi|varepsilon|epsilon'
    r'|Rightarrow|rightarrow|Leftarrow|leftarrow|Leftrightarrow|leftrightarrow|iff|implies|mapsto)'
)
_DOUBLED_PATTERN = re.compile(r'(?<!\\)\\{4}(?=' + _DOUBLED_CMDS + r'(?![A-Za-z]))')


def fix_latex_backslashes(raw_text: str) -> str:
    r"""
    Tự động chuyển đổi các dấu gạch chéo ngược đơn (\sqrt) thành dấu thoát kép (\\sqrt)
    trong chuỗi JSON để bảo vệ trình phân tích cú pháp json.loads không bị ném ngoại lệ.
    Ngược lại, bốn dấu liên tiếp trước một lệnh LaTeX đã biết (\\\\frac, mô hình thoát hai lần) được rút về hai.
    """
    return _FIX_PATTERN.sub(r'\\\\', _DOUBLED_PATTERN.sub(r'\\\\', raw_text))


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
