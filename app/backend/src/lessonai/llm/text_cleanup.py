"""Text cleanup shared by every structured-output LLM call, regardless of provider.

Extracted from `llm/gateway.py` (ADR 0015 adapter split) with no behaviour change:
both the Gemini and the Groq/OpenAI-compatible call paths need the same two fixes
before `response_schema.model_validate_json(...)`. Since the merge of the self-study line, `fix_latex_backslashes`
also folds a doubly escaped known command back to one escape (DR-H1).
"""
import re

# Mô hình đôi khi quên thoát dấu `\` của lệnh LaTeX trong chuỗi JSON. Chỉ xét một dấu `\` đứng riêng (dãy dài hơn giữ nguyên, không đoán).
# (1) Ký tự sau nó không phải escape JSON (`\sin`, `\lim`, `\{`): chuỗi chắc chắn không phân tích được, nên dấu `\` luôn là chữ thật.
_NOT_AN_ESCAPE = re.compile(r'(?<!\\)\\(?!["\\/bfnrtu\'])')
_ESCAPED_APOSTROPHE = re.compile(r"(?<!\\)\\'")  # `f\'(x)`: JSON không có escape này, và `\'` trong KaTeX là dấu sắc
# (2) Ký tự sau nó trùng một escape JSON (`\to` thành tab và chữ "o", `\right` thành xuống dòng đầu dòng và "ight"): JSON vẫn hợp lệ nên chữ
# hỏng mà không báo lỗi. Chỉ sửa khi phần chữ liền sau khớp TRỌN một lệnh trong danh sách kín này.
_ESCAPE_LIKE_CMDS = (
    r'(?:b(?:ar|egin|eta|ecause|f|ig|igl|igr|igg|iggl|iggr|igcap|igcup|inom|mod|oldsymbol|ot|oxed|ullet)'
    r'|f(?:rac|orall|box|lat)'
    r'|n(?:abla|earrow|eg|eq|eqq|exists|geq|leq|mid|otin|parallel|subseteq|warrow)'
    r'|r(?:angle|ceil|floor|ho|ight|ightarrow|ightharpoonup|m)'
    r'|t(?:an|anh|ext|extbf|extit|extrm|extstyle|frac|herefore|heta|ilde|imes|o|op|riangle)'
    r'|u(?:nderbrace|nderline|nderset|parrow))'
)
# Hết chữ cái, kể cả chữ có dấu viết thẳng hoặc viết `\\u00e0`; `\frac12` và `\pi_1` vẫn là lệnh trọn.
_END_OF_WORD = r'(?![^\W\d_]|\\u(?:00[c-fC-F]|01|1[eE])[0-9a-fA-F])'
_LOOKS_LIKE_AN_ESCAPE = re.compile(r'(?<!\\)\\(?=' + _ESCAPE_LIKE_CMDS + _END_OF_WORD + r')')
# `\ne` cũng có thể là xuống dòng rồi chữ "e" ("\ne là cơ số", "\ne^x"), nên chỉ coi là dấu khác khi ngay sau là một vế phải đọc được.
# Đánh đổi đã biết: một tab thật đứng ngay trước đúng một từ như "an" hay "to" bị đọc là `\tan`, `\to`.
# `\nu` và `\ni` không sửa vì không phân biệt được với xuống dòng rồi "u", "i".
_NOT_EQUAL = re.compile(r'(?<!\\)\\(?=ne(?:\s*-?\s*\d|\s+-?\s*[A-Za-z]' + _END_OF_WORD + r'|\s*-?\s*\\{1,2}(?:frac|dfrac|sqrt|pi|emptyset|varnothing)' + _END_OF_WORD + r'))')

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
    Thêm dấu thoát cho dấu gạch chéo ngược mà mô hình quên thoát (\sqrt thành \\sqrt) trước khi phân tích JSON: thiếu nó,
    \sin làm hỏng cả câu trả lời, còn \to lặng lẽ thành ký tự tab và chữ "o". JSON đã thoát đúng không đổi.
    Ngược lại, bốn dấu liên tiếp trước một lệnh LaTeX đã biết (\\\\frac, mô hình thoát hai lần) được rút về hai.
    """
    text = _DOUBLED_PATTERN.sub(r'\\\\', raw_text)
    text = _ESCAPED_APOSTROPHE.sub("'", text)
    for pattern in (_NOT_EQUAL, _LOOKS_LIKE_AN_ESCAPE, _NOT_AN_ESCAPE):
        text = pattern.sub(r'\\\\', text)
    return text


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
