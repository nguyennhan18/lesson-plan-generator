"""Checks what an AI draft says IN WORDS about the sign of a derivative, monotonicity and extrema.

A worked example may state a wrong sign in a sentence («$y'<0$ trên $(-\\infty,-1)$») that no formula claim, figure or question
carries, so the rest of the gate never sees it. This module reads the few ways such a sentence is written, and one worker job
compares every statement with the exact derivative (`math.sign_statements`).

It only ever rejects. A statement is an error when the exact analysis contradicts it, or when it contradicts the rule itself
(a sign going from - to + is a minimum, whatever the function). A sentence that cannot be read for sure (a negation, a condition,
«lần lượt», two functions, a parameter) is left out, never guessed, and passing here is not proof of anything (ADR 0008).
"""
import re
import unicodedata

from lessonai.services.jobs import get_runner
from lessonai.services.math.math_expression import ExpressionError, parse_expression
from lessonai.services.self_study.assessment import _DELIMITED

# ---- one spelling for the words and the formulas ----

_REWRITES = [(re.compile(pattern), new.replace(" ", "\x00")) for pattern, new in (  # \x00: a space that stays when the formula loses its own
    (r"\\q?quad(?![a-zA-Z])|\\\\", " , "),
    (r"\\(?:left|right|displaystyle)(?![a-zA-Z])|\\[,;:!]|\\ ", ""),
    (r"\^\{?\\prime\\prime\}?|″", "''"), (r"\^\{?\\prime\}?|\\prime|[′’]", "'"),
    (r"−", "-"), (r"\\infty|∞", "oo"),
    (r"\\(?:leqslant|leq|le|lt)(?![a-zA-Z])|≤|<=", "<"), (r"\\(?:geqslant|geq|ge|gt)(?![a-zA-Z])|≥|>=", ">"),
    (r"\\(?:Leftrightarrow|Longleftrightarrow|Rightarrow|Longrightarrow|rightarrow|to|implies|iff)(?![a-zA-Z])|[⇒⇔→]", " ⇒ "),
    (r"\\cup(?![a-zA-Z])|∪|\\land(?![a-zA-Z])", " và "), (r"\\lor(?![a-zA-Z])", " hoặc "),
    (r"\\forall(?![a-zA-Z])|∀", " với mọi "), (r"\\in(?![a-zA-Z])|∈", " thuộc "),
    (r"(?:\\mathbb\{?R\}?|ℝ)(?!\s*(?:\\|\^|_|\*))", "(-oo;+oo)"),
)]
_WORDS_IN_MATH = re.compile(r"\\(?:text|textrm|mathrm|textit|textbf)\s*\{([^{}]*)\}")


def _formula(latex):
    """A delimited formula without its spaces and in one spelling; words written in it (\\text{…}) keep their spaces."""
    latex = _WORDS_IN_MATH.sub(lambda m: "\x00" + re.sub(r"\s+", "\x00", m.group(1)) + "\x00", latex)
    for pattern, new in _REWRITES:
        latex = pattern.sub(new, latex)
    return re.sub(r"\s+", "", latex).replace("\x00", " ")


def _formulas(text):
    return [_formula("".join(groups)) for groups in _DELIMITED.findall(text)]


def _flat(sentence):
    """The sentence as one string: words in lower case, formulas in one spelling and set apart by spaces."""
    parts, at = [], 0
    for match in _DELIMITED.finditer(sentence):
        parts += [sentence[at:match.start()].lower(), " " + _formula("".join(group or "" for group in match.groups())) + " "]
        at = match.end()
    return re.sub(r"\s+", " ", "".join([*parts, sentence[at:].lower()]).replace("−", "-"))


def _sentences(text):
    """The sentences as written; a mark inside a formula or a number does not end one."""
    masked = _DELIMITED.sub(lambda m: "x" * len(m.group()), text)
    ends = [match.end() for match in re.finditer(r"[.;!?](?=\s|$)|\n", masked)]
    pieces = [text[start:end].strip() for start, end in zip([0, *ends], [*ends, len(text)])]
    return [piece for piece in pieces if piece]


# ---- which function the words are about ----

_DEFINITION = re.compile(r"(?:(y)('?)|([A-Za-z])('?)\(x\))=([^<>]+)(?:[<>].*)?")
_COMPOSED = re.compile(r"(?<![A-Za-z\\'])(?!x)[A-Za-z]\((?!x\))[^()=;,]*x[^()=;,]*\)")  # f(x-1), f(x^2)
_COMBINED = re.compile(r"[^=<>]*(?:[-+|*][A-Za-z]\(x\)|[A-Za-z]\(x\)[-+|*^])[^=<>]*")  # |f(x)|, -f(x)


class _Definitions:
    """The functions and derivatives a text writes down as formulas of x, and whether it names one the machine cannot read."""

    def __init__(self):
        self.functions, self.derivatives, self.unknown = [], [], False

    def read(self, text):
        for formula in _formulas(text):
            self.unknown = self.unknown or bool(_COMPOSED.search(formula) or _COMBINED.fullmatch(formula))
            for piece in re.split(r"[⇒\s]|[,;](?![^()]*\))", formula):
                match = _DEFINITION.fullmatch(piece)
                if match:
                    self._add(match.group(1) or match.group(3), bool(match.group(2) or match.group(4)), match.group(5).split("="))
        return self

    def _add(self, name, derived, sides):
        for side in sides:
            if re.fullmatch(r"[A-Za-z]'?\(x\)|y'?", side) or (derived and "'" in side):  # y = f(x) = …, y' = (x^3)' = …: read the next side
                continue
            try:
                parsed = parse_expression(side, syntax="latex")
            except ExpressionError:
                self.unknown = True
                return
            if parsed.symbols:  # y = 2 or y' = 3(-1)(-3) is a value, not a function
                self.add(name, derived, side, parsed.root)
            return

    def add(self, name, derived, source, tree):
        kept = self.derivatives if derived else self.functions
        if all(tree != other for _, _, other in kept):
            kept.append((name, source, tree))

    def merge(self, other):
        for derived, entries in ((False, other.functions), (True, other.derivatives)):
            for name, source, tree in entries:
                self.add(name, derived, source, tree)
        self.unknown = self.unknown or other.unknown

    def __bool__(self):
        return bool(self.functions or self.derivatives or self.unknown)

    def subject(self):
        """(name, {"function"|"derivative": source}) when exactly one function is meant, else None. The derivative's first spelling is
        enough when only the derivative is given («Xét dấu $y' = 3x(x-2)$»); its later ones are usually the same one expanded."""
        if self.unknown or len(self.functions) > 1:
            return None
        if self.functions:
            name, source, _ = self.functions[0]
            return name, {"function": source}
        if self.derivatives and len({name for name, _, _ in self.derivatives}) == 1:
            name, source, _ = self.derivatives[0]
            return name, {"derivative": source}
        return None


# ---- the sentence as a row of one-letter tokens ----
#
# S sign of f' (or đồng biến/nghịch biến)   V sign of f' at a number   D sign of f''   d a derivative named without a sign
# C sign change   E cực đại/cực tiểu   P x = a   B a bare number   I an interval or a point (a; b)   R a range -1 < x < 1
# n trên, khi…   m với mọi   t tại, đi qua…   l là   g đạt, có   a và   h hoặc, hay   v vì, nên   k filler   w any other word   > an arrow
# X the sentence denies, doubts or leaves out something   u it supposes something, or lists respectively

_AT = r"(?<![^\s,;(:])"  # a formula starts here
_VALUE = r"([^\s,;<>=⇒()]+)"
_ZERO = r"([<>])0(?![\d.,]*\d)"
_SIGN_WORD = r"(?:dấu )?\(?(\+|-|dương|âm|tăng|giảm|đồng biến|nghịch biến)\)?"
_PLUS = {"+", "dương", "tăng", "đồng biến"}
_EXTREMUM = {"đại": "max", "tiểu": "min", "cđ": "max", "cd": "max", "ct": "min"}
_FILLERS = ("các những khoảng nửa đoạn mỗi từng cả hai một điểm hàm số đồ thị của đó này địa phương tương đối vị trí giá trị").split()
_TOKENS = [(code, re.compile(pattern)) for code, pattern in (
    ("D", rf"{_AT}[A-Za-z]''(?:\(([^()]*)\))?(?:=[^<>⇒\s]*)?{_ZERO}"),
    ("S", rf"{_AT}([A-Za-z])'(?:\(x\))?(?:=[^<>⇒\s]*)?{_ZERO}"),
    ("V", rf"{_AT}([A-Za-z])'\(([^()]*)\)(?:=[^<>⇒\s]*)?{_ZERO}"),
    ("R", rf"{_AT}(?:{_VALUE}<)?x<{_VALUE}(?![<>=])"), ("R>", rf"{_AT}x>{_VALUE}(?![<>=])"),
    ("x", rf"{_AT}x_\{{?\s*([cC][ĐđDdTt])\s*\}}?={_VALUE}(?![<>=])"),
    ("P", rf"{_AT}x(?:_\{{?\w+\}}?)?={_VALUE}(?![<>=])"),
    ("C", rf"(?<!\S)(?:từ )?{_SIGN_WORD}\s+sang\s+{_SIGN_WORD}(?!\w)"),
    ("w", r"giá trị cực (?:đại|tiểu)"), ("E", r"cực (đại|tiểu)(?!\w)"),
    ("s", r"(đồng biến|nghịch biến|(?:(?:hàm số|hàm|luôn|đang) )(?:tăng|giảm)|(?:tăng|giảm)(?= trên))(?!\w)"),
    ("s", rf"(?:đạo hàm|{_AT}[A-Za-z]'(?:\(x\))?) (?:(?:luôn|mang|có|nhận|giá trị|dấu|là) )*(dương|âm|\+|-)(?!\w)"),
    ("d", rf"đạo hàm|{_AT}[A-Za-z]'(?:\(x\))?(?![\w'(=<>])"),
    ("X", r"(?:không|chưa|sai|nhầm|trừ)(?!\w)|\?|≠|\\neq?(?![a-zA-Z])|\\(?:setminus|backslash)(?![a-zA-Z])"),
    ("u", r"(?:nếu|giả sử|để|có thể|lần lượt|tương ứng)(?!\w)"),
    ("t", r"(?:khi )?(?:x )?(?:đi |chạy )?qua(?!\w)|(?:tại|ở)(?!\w)"),
    ("m", r"với mọi(?: x thuộc)?(?!\w)"), ("n", r"(?:(?:với|khi) )?x thuộc(?!\w)|(?:trên|trong|khi|với|thuộc)(?!\w)"),
    ("l", r"(?:là|=)(?!\w)"), ("g", r"(?:đạt|có)(?: được)?(?!\w)"), ("a", r"và(?!\w)"), ("h", r"(?:hoặc|hay)(?!\w)"),
    ("v", r"(?:vì|do|bởi|nên|suy ra)(?!\w)"), (">", r"⇒"), (",", r","), (":", r":"),
    ("B", r"(?<![^\s])[+-]?\d+(?:[.,]\d+)?(?=[\s.,;:]|$)"),
)]
_LETTERS = re.compile(r"\w+")


def _number(text, comma=False):
    """The number a formula writes, as the parser reads it ("oo" and "-oo" for the infinities), or None."""
    text = text.rstrip(".:")
    if text.lstrip("+-") == "oo":
        return "-oo" if text.startswith("-") else "oo"
    text = re.sub(r"(?<=\d),(?=\d)", ".", text) if comma else text
    try:
        return text if not parse_expression(text, symbols=(), syntax="latex").symbols else None
    except ExpressionError:
        return None


def _pair(flat, at):
    """((a, b), end) for `(a; b)`, `[a, b]` or a named point `A(a; b)` that starts here, else None."""
    match = re.compile(rf"{_AT}[A-Z]?[(\[]").match(flat, at)
    if not match:
        return None
    depth, cuts, end = 0, {",": [], ";": []}, None
    for index in range(match.end() - 1, len(flat)):
        char = flat[index]
        depth += (char in "([{") - (char in ")]}")
        if depth == 0:
            end = index
            break
        if depth == 1 and char in cuts:
            cuts[char].append(index)
    cut = cuts[";"] or cuts[","]
    if end is None or len(cut) != 1:
        return None
    ends = tuple(_number(re.sub(r"\s", "", part), comma=bool(cuts[";"])) for part in (flat[match.end():cut[0]], flat[cut[0] + 1:end]))
    return (ends, end + 1) if None not in ends else None


def _token(code, match):
    """(code, value) of a matched pattern, or None when a number in it is not one."""
    if code == "D":
        return "D", ("+-" if match[2] == "<" else "-+", _number(match[1]) if match[1] else None)
    if code == "S":
        return "S", ("+" if match[2] == ">" else "-", match[1])
    if code == "s":
        return "S", ("+" if match[1].endswith(tuple(_PLUS)) else "-", None)
    if code == "V":
        at = _number(match[2])
        return at and ("V", ("+" if match[3] == ">" else "-", match[1], at))
    if code in ("R", "R>"):
        low, high = (match[1] or "-oo", match[2]) if code == "R" else (match[1], "oo")
        ends = _number(low), _number(high)
        return ("R", ends) if None not in ends else None
    if code == "P":
        at = _number(match[1])
        return at and ("P", at)
    if code == "B":
        return "B", match[0].replace(",", ".")
    if code == "C":
        return "C", "".join("+" if word in _PLUS else "-" for word in match.groups())
    if code == "E":
        return "E", _EXTREMUM[match[1]]
    return code, match[0]


def _tokens(flat):
    tokens, at = [], 0
    while at < len(flat):
        pair = _pair(flat, at)
        if pair:
            tokens.append(("I", pair[0]))
            at = pair[1]
            continue
        for code, pattern in _TOKENS:
            match = pattern.match(flat, at)
            if match and code == "x" and _number(match[2]):  # x_{CĐ} = a: "cực đại tại x = a" in one formula
                tokens += [("E", _EXTREMUM[match[1].lower()]), ("t", ""), ("P", _number(match[2]))]
                break
            token = _token(code, match) if match and code != "x" else None
            if token:
                tokens.append(token)
                break
        else:
            match = _LETTERS.match(flat, at)
            if match:
                tokens.append(("k" if match[0] in _FILLERS else "w", match[0]))
        at = match.end() if match else at + 1
    return tokens


# ---- the statements in one sentence ----

_PLACE = r"k*[IR](?:(?:,a?|a|h)k*[IR])*"
_SIGN_ON = re.compile(rf"S[wk]{{0,2}}(?:,?m|n|>){_PLACE}")
_PLACES = re.compile(rf"n{_PLACE}|R(?:(?:,a?|a|h)k*[IR])*")
_IS_EXTREMUM = re.compile(r"Plk*E(?![,k]*[hE])")
_EXTREMUM_AT = re.compile(r"(?<![EhS])Ek*(?:(?:[tl:]k*)?[PI]|tk*B)")
_AT_EXTREMUM = re.compile(r"tk*P[,kw]{0,5}gk*E(?!k*[tl:]?k*[PIB])(?![,k]*[hE])")
_CHANGE_AT = re.compile(r"Ck*tk*[PB]")
_AT_CHANGE = re.compile(r"tk*[PB][,:kwdl]{0,6}C")


class _Sentence:
    def __init__(self, written):
        self.written, self.tokens = written, _tokens(_flat(written))
        self.codes = "".join(code for code, _ in self.tokens)
        self.statements, self.used, self.point = [], set(), {}  # point: token index -> the number the words put it at
        if not set("Xu") & set(self.codes):
            self._signs()
            self._extrema()

    def _find(self, pattern):
        """Matches over the tokens no earlier reading has taken."""
        codes = "".join("." if index in self.used else code for index, code in enumerate(self.codes))
        return list(pattern.finditer(codes))

    def _state(self, name=None, **statement):
        self.statements.append({"name": name, **statement})

    def _sign_on(self, at, places):
        sign, name = self.tokens[at][1]
        for low, high in places:
            self._state(name, kind="sign", sign=sign, low=low, high=high)

    def _signs(self):
        for at, (code, value) in enumerate(self.tokens):
            if code == "V":
                self._state(value[1], kind="sign_at", sign=value[0], at=value[2])
        for match in self._find(_SIGN_ON):
            start, end = match.span()
            before = re.search(r"nk*[IR][wk:]*$", self.codes[:start])  # «trên A thì y' > 0 trên B»: whose sign is it?
            after = re.match(r"[wk:,]{0,4}S(?![wk]{0,2}[nm>])", self.codes[end:])
            if before or (after and self.tokens[end + after.end() - 1][1][0] != self.tokens[start][1][0]):
                continue
            self._sign_on(start, self._places(start, end))
            self.used.update(range(start, end))
            reason = re.match(r",?v[wk]{0,3}S(?![wk]{0,2}[nm>])", self.codes[end:])  # «đồng biến trên A vì y' > 0»: the reason is about A too
            if reason:
                self._sign_on(end + reason.end() - 1, self._places(start, end))
                self.used.add(end + reason.end() - 1)
        for at, _ in self.free_signs():
            before = [match for match in self._find(_PLACES) if match.end() <= at]
            if before:
                places = self._places(*before[-1].span())
                if len(places) == 1 or len({sign for _, sign in self.free_signs()}) == 1:
                    self._sign_on(at, places)

    def _places(self, start, end):
        return [value for code, value in self.tokens[start:end] if code in "IR"]

    def free_signs(self):
        """(index, sign) of the signs that no place follows: the place, if any, came before them."""
        return [(at, value[0]) for at, (code, value) in enumerate(self.tokens)
                if code == "S" and at not in self.used and not re.match(r"[wk]{0,2}[nm>]", self.codes[at + 1:])]

    def _at(self, match, wanted):
        """(index, value) of the wanted tokens inside a match, in order."""
        return [(at, self.tokens[at][1]) for at in range(*match.span()) if self.codes[at] in wanted]

    def _extremum(self, match):
        (at, kind), = self._at(match, "E")
        (_, place), = self._at(match, "PIB")
        x, y = place if isinstance(place, tuple) else (place, None)
        self.used.update(range(*match.span()))
        if "oo" not in f"{x} {y}":
            self.point[at] = x
            self._state(kind="extremum", type=kind, at=x, value=y)

    def _change(self, match):
        (at, change), = self._at(match, "C")
        (_, x), = self._at(match, "PB")
        self.used.update(range(*match.span()))
        self.point[at] = x
        self._state(kind="change", change=change, at=x)

    def _extrema(self):
        for match in self._find(_CHANGE_AT):
            self._change(match)
        for match in self._find(_IS_EXTREMUM):
            self._extremum(match)
        for match in self._find(_EXTREMUM_AT):
            before = self.codes[:match.start()]
            if not re.search(r"Ek*[,ah]k*$|hk*$|d[wkg]{0,2}$", before):  # «cực đại, cực tiểu tại…», «y' đạt cực tiểu tại…»
                self._extremum(match)
        for match in self._find(_AT_EXTREMUM):
            self._extremum(match)
        for match in self._find(_AT_CHANGE):
            self._change(match)

    def rule_error(self):
        """What the sentence gets wrong for every function: a sign going from + to - (or f'' < 0) is a maximum, from - to + a minimum.
        Read only when changes and extrema alternate, so each belongs to its neighbour, and not when the two are put at different points
        or the change comes long after («Sau điểm cực đại, hàm số giảm cho tới khi…»)."""
        row = [(at, code, value) for at, (code, value) in enumerate(self.tokens) if code in "CDE"]
        if set("Xh") & set(self.codes) or len(row) % 2:
            return None
        for first, second in zip(row[::2], row[1::2]):
            if (first[1] == "E") == (second[1] == "E") or (first[1] == "E") != (row[0][1] == "E"):
                return None
        for pair in zip(row[::2], row[1::2]):
            (at_e, _, extremum), (at_c, code, change) = sorted(pair, key=lambda entry: entry[1] != "E")
            change, spot = change if code == "D" else (change, self.point.get(at_c))
            places = {self.point.get(at_e), spot} - {None}
            if at_c - at_e > 8:
                return None
            if change in ("+-", "-+") and len(places) < 2 and extremum != ("max" if change == "+-" else "min"):
                right = "cực đại" if change == "+-" else "cực tiểu"
                how = (f"đạo hàm cấp hai {'âm' if change == '+-' else 'dương'}" if code == "D"
                       else f"đạo hàm đổi dấu từ {'dương sang âm' if change == '+-' else 'âm sang dương'}")
                return f"{how} là dấu hiệu của {right}"
        return None


def _read(text, carry=False):
    """The sentences of a text. In one step of a solution (`carry`) a place named once also holds for the next sentences:
    «Trên khoảng $(0;2)$: chọn $x=1$, … Hàm số nghịch biến.»"""
    sentences = [_Sentence(written) for written in _sentences(text)]
    places = [(index, match) for index, sentence in enumerate(sentences) for match in _PLACES.finditer(sentence.codes)]
    if carry and len(places) == 1 and not any(set("Xu") & set(sentence.codes) for sentence in sentences):
        index, match = places[0]
        named = sentences[index]._places(*match.span())
        if len(named) == 1 and match.start() not in sentences[index].used:  # «y' > 0 trên A» is complete: A says nothing about later signs
            for sentence in sentences[index + 1:]:
                for at, _ in sentence.free_signs():
                    sentence._sign_on(at, named)
    return sentences


# ---- a whole draft ----


def _parts(block):
    """[(text, carry)]: the words the draft asserts. A problem or a question prompt only supposes, so it only names the function."""
    kind = block["kind"]
    if kind == "text":
        return [(block["text"], False)]
    if kind == "formula":
        return [(f"${block['latex']}$", False)]
    if kind == "worked_example":
        return [(step, True) for step in block["steps"]]
    if kind == "question":
        return [(step, True) for step in [*block["question"]["hints"], *block["question"]["solution_steps"]]]
    return []


def _defined(block):
    found = _Definitions()
    if block["kind"] == "visual":
        expression = str((block["visual"].get("data") or {}).get("expression", ""))
        try:
            found.add("y", False, expression, parse_expression(expression).root)
        except ExpressionError:
            pass  # no function in this figure
        return found
    given = block.get("problem") or (block["question"]["prompt"] if block["kind"] == "question" else "")
    for text in (given, *(text for text, _ in _parts(block))):
        found.read(unicodedata.normalize("NFC", text))
    return found


def _quoted(sentence):
    """The sentence for a message; one too long is cut where no formula is open."""
    if len(sentence) <= 200:
        return sentence
    cut = sentence[:200]
    return (cut if cut.count("$") % 2 == 0 else cut[:cut.rfind("$")]).rstrip() + "…"


def prose_errors(drafts):
    """(errors, unchecked) for the drafts of one step: errors[scene][block][place] is the list of messages, with place "block" or
    "narration"; unchecked is the set of scenes with statements the worker could not judge because it did not run."""
    errors, asked, wanted = [], {}, []
    for index, draft in enumerate(drafts):
        errors.append([{"block": [], "narration": []} for _ in draft["blocks"]])
        scene, own = _Definitions(), [_defined(block) for block in draft["blocks"]]
        for found in own:
            scene.merge(found)
        for at, block in enumerate(draft["blocks"]):
            narration = unicodedata.normalize("NFC", block.get("narration") or "")
            subject = (own[at] or scene).subject()
            spoken = _Definitions().read(narration)
            texts = [("block", subject, *part) for part in _parts(block)] + [("narration", spoken.subject() if spoken else subject, narration, False)]
            for place, about, text, carry in texts:
                for sentence in _read(unicodedata.normalize("NFC", text), carry):
                    messages = errors[index][at][place]
                    wrong = sentence.rule_error()
                    if wrong:
                        messages.append(f"Câu «{_quoted(sentence.written)}» sai quy tắc: {wrong}.")
                        continue
                    for statement in sentence.statements if about else ():
                        name = statement.pop("name")
                        if name in (None, "y", about[0]) or about[0] == "y":
                            key = tuple(about[1].items())
                            asked.setdefault(key, []).append(statement)
                            wanted.append((key, len(asked[key]) - 1, index, messages, sentence.written))
    if not asked:
        return errors, set()
    try:
        verdicts = get_runner().run("math.sign_statements", {"items": [{**dict(about), "statements": found} for about, found in asked.items()]})["items"]
    except ValueError:  # JobError: busy, timed out or crashed, which says nothing about the draft
        return errors, {index for _, _, index, _, _ in wanted}
    reasons = dict(zip(asked, verdicts))
    wrong = {}  # one message per sentence, with everything that is wrong in it
    for about, position, _, messages, written in wanted:
        reason = reasons[about][position]
        if reason:
            found = wrong.setdefault((id(messages), written), (messages, []))[1]
            found += [reason] if reason not in found else []
    for (_, written), (messages, found) in wrong.items():
        messages.append(f"Câu «{_quoted(written)}» sai: {'; '.join(found)}.")
    return errors, set()
