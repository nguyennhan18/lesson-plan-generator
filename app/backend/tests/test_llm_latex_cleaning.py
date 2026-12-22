r"""The cleaning every model answer goes through before its JSON is parsed (`llm/gateway.py`): LaTeX backslashes.

A model has two opposite habits. It forgets to escape a backslash (`\frac` where JSON needs `\\frac`), or it escapes each one twice over
(`\\\\frac` in the JSON text, DR-H1): the parser then returns TWO backslashes, and KaTeX draws a line break followed by the letters "frac".
Each case below is written as the formula the model MEANT and what the cleaned, parsed value must be; none recomputes the repair.
"""
import json

import pytest

from lessonai.llm.gateway import fix_latex_backslashes, strip_markdown_json_fence


def parsed(raw):
    """The gateway's own two cleaning steps, then the JSON parser."""
    return json.loads(strip_markdown_json_fence(fix_latex_backslashes(raw)))["v"]


def encoded(value):
    """What a model that JSON-encodes `value` exactly writes."""
    return json.dumps({"v": value})


@pytest.mark.parametrize("meant, wrote", [
    (r"\frac{d}{dx}x^{n}=n x^{n-1}", r"\\frac{d}{dx}x^{n}=n x^{n-1}"),               # real answer, gpt-oss-120b call 2
    (r"x \in \mathbb{R}", r"x \\in \\mathbb{R}"),                                       # real answer, gpt-oss-20b call 2: every command doubled
    (r"f'(3)=2\cdot3=6 \Rightarrow x", r"f'(3)=2\\cdot3=6 \\Rightarrow x"),             # real answer, gpt-oss-20b call 4
    (r"\lim_{x \to 2}\frac{x^2-4}{x-2}", r"\\lim_{x \\to 2}\\frac{x^2-4}{x-2}"),        # a command followed by `_`, `{` or a space still ends at its last letter
    (r"\sum_{i=1}^{n} \sin\theta", r"\\sum_{i=1}^{n} \\sin\\theta"),
])
def test_a_model_that_escapes_each_backslash_twice_is_read_as_it_meant(meant, wrote):
    assert parsed(encoded(wrote)) == meant


@pytest.mark.parametrize("value", [
    r"\frac{1}{2}",                  # escaped once, correctly: one backslash after parsing
    r"a \\ b",                       # a row break between spaces
    r"a&b\\c&d",                     # a row break, then a cell starting with a letter that is no command
    r"x\\\frac{1}{2}",               # a row break directly followed by a command (three backslashes)
    r"\\",                           # a lone row break
    r"\begin{cases}x&1\\y&2\end{cases}",
])
def test_correct_latex_is_never_changed(value):
    assert parsed(encoded(value)) == value


def test_a_model_that_forgets_to_escape_is_still_repaired():
    assert parsed(r'{"v": "\frac{1}{2}\sqrt{x}"}') == r"\frac{1}{2}\sqrt{x}"
