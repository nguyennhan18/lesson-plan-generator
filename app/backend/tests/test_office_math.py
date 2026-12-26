from xml.sax.saxutils import escape

from lxml import etree
import pytest
from lessonai.parsers.office_math import omml_to_latex

NS = 'http://schemas.openxmlformats.org/officeDocument/2006/math'


def test_omml_fraction_and_power():
    xml = f"""
    <m:oMath xmlns:m="{NS}">
        <m:f>
            <m:num><m:sSup><m:e><m:r><m:t>x</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup></m:num>
            <m:den><m:r><m:t>3</m:t></m:r></m:den>
        </m:f>
    </m:oMath>
    """
    assert omml_to_latex(etree.fromstring(xml)) == r'\frac{{x}^{2}}{3}'


def test_omml_sub_and_sub_sup():
    xml = f"""
    <m:oMath xmlns:m="{NS}">
        <m:sSubSup>
            <m:e><m:r><m:t>x</m:t></m:r></m:e>
            <m:sub><m:r><m:t>1</m:t></m:r></m:sub>
            <m:sup><m:r><m:t>2</m:t></m:r></m:sup>
        </m:sSubSup>
    </m:oMath>
    """
    assert omml_to_latex(etree.fromstring(xml)) == r'{x}_{1}^{2}'


def test_omml_radical_square_and_cubic():
    # Square root (degHide)
    xml_sqrt = f"""
    <m:oMath xmlns:m="{NS}">
        <m:rad>
            <m:radPr><m:degHide m:val="on"/></m:radPr>
            <m:deg/>
            <m:e><m:r><m:t>x+1</m:t></m:r></m:e>
        </m:rad>
    </m:oMath>
    """
    assert omml_to_latex(etree.fromstring(xml_sqrt)) == r'\sqrt{x+1}'

    # Cubic root
    xml_cbrt = f"""
    <m:oMath xmlns:m="{NS}">
        <m:rad>
            <m:deg><m:r><m:t>3</m:t></m:r></m:deg>
            <m:e><m:r><m:t>x</m:t></m:r></m:e>
        </m:rad>
    </m:oMath>
    """
    assert omml_to_latex(etree.fromstring(xml_cbrt)) == r'\sqrt[3]{x}'


def test_omml_accent_vector_and_hat():
    # Vector: chr="⃗"
    xml_vec = f"""
    <m:oMath xmlns:m="{NS}">
        <m:acc>
            <m:accPr><m:chr m:val="⃗"/></m:accPr>
            <m:e><m:r><m:t>u</m:t></m:r></m:e>
        </m:acc>
    </m:oMath>
    """
    assert omml_to_latex(etree.fromstring(xml_vec)) == r'\vec{u}'

    # Hat: chr="̂"
    xml_hat = f"""
    <m:oMath xmlns:m="{NS}">
        <m:acc>
            <m:accPr><m:chr m:val="̂"/></m:accPr>
            <m:e><m:r><m:t>A</m:t></m:r></m:e>
        </m:acc>
    </m:oMath>
    """
    assert omml_to_latex(etree.fromstring(xml_hat)) == r'\hat{A}'

    # Empty acc without <m:e> raises ValueError containing 'chưa hỗ trợ'
    with pytest.raises(ValueError, match='chưa hỗ trợ'):
        omml_to_latex(etree.fromstring(f'<m:oMath xmlns:m="{NS}"><m:acc/></m:oMath>'))


def test_marks_over_letters_are_read_as_written_and_unknown_ones_refused():
    def read(mark):
        return omml_to_latex(etree.fromstring(
            f'<m:oMath xmlns:m="{NS}"><m:acc><m:accPr><m:chr m:val="{mark}"/></m:accPr><m:e><m:r><m:t>x</m:t></m:r></m:e></m:acc></m:oMath>'))
    # What Word writes for its bar and tilde accents; a guess would turn a mean into a vector.
    assert (read('\u0305'), read('\u0303')) == (r'\overline{x}', r'\tilde{x}')
    with pytest.raises(ValueError, match='chưa hỗ trợ'):
        read('\u033f')


def test_a_stack_without_a_bar_is_not_read_as_a_division():
    def read(inner):
        return omml_to_latex(etree.fromstring(f'<m:oMath xmlns:m="{NS}">{inner}</m:oMath>'))
    part = '<m:num><m:r><m:t>n</m:t></m:r></m:num><m:den><m:r><m:t>k</m:t></m:r></m:den>'
    stack = f'<m:f><m:fPr><m:type m:val="noBar"/></m:fPr>{part}</m:f>'
    # Word's own binomial from its formula gallery: parentheses are the default and are not written out.
    assert read(f'<m:d><m:e>{stack}</m:e></m:d>') == r'\binom{n}{k}'
    assert read(stack) == r'{n \atop k}'
    assert read(f'<m:d><m:e><m:f>{part}</m:f></m:e></m:d>') == r'\left(\frac{n}{k}\right)'
    assert read(f'<m:d><m:e><m:r><m:t>2</m:t></m:r>{stack}</m:e></m:d>') == r'\left(2{n \atop k}\right)'
    with pytest.raises(ValueError, match='thiếu num hoặc den'):
        read('<m:d><m:e><m:f><m:fPr><m:type m:val="noBar"/></m:fPr></m:f></m:e></m:d>')


def test_omml_delimiter_parentheses_and_cases():
    # Standard parentheses: (a, b)
    xml_paren = f"""
    <m:oMath xmlns:m="{NS}">
        <m:d>
            <m:dPr><m:begChr m:val="("/><m:endChr m:val=")"/><m:sepChr m:val=";"/></m:dPr>
            <m:e><m:r><m:t>1</m:t></m:r></m:e>
            <m:e><m:r><m:t>2</m:t></m:r></m:e>
        </m:d>
    </m:oMath>
    """
    assert omml_to_latex(etree.fromstring(xml_paren)) == r'\left(1; 2\right)'

    # System of equations brace: begChr="{", endChr=""
    xml_cases = f"""
    <m:oMath xmlns:m="{NS}">
        <m:d>
            <m:dPr><m:begChr m:val="{{"/><m:endChr m:val=""/></m:dPr>
            <m:e>
                <m:eqArr>
                    <m:e><m:r><m:t>x+y=1</m:t></m:r></m:e>
                    <m:e><m:r><m:t>x-y=0</m:t></m:r></m:e>
                </m:eqArr>
            </m:e>
        </m:d>
    </m:oMath>
    """
    assert omml_to_latex(etree.fromstring(xml_cases)) == (
        r'\left\{\begin{aligned} x+y=1 \\ x-y=0 \end{aligned}\right.'
    )


def test_omml_function_and_limit():
    # Function sin(x)
    xml_func = f"""
    <m:oMath xmlns:m="{NS}">
        <m:func>
            <m:fName><m:r><m:t>sin</m:t></m:r></m:fName>
            <m:e><m:r><m:t>x</m:t></m:r></m:e>
        </m:func>
    </m:oMath>
    """
    assert omml_to_latex(etree.fromstring(xml_func)) == r'\sin x'

    # Limit: lim_{x -> 0} f(x)
    xml_lim = f"""
    <m:oMath xmlns:m="{NS}">
        <m:limLow>
            <m:e><m:r><m:t>lim</m:t></m:r></m:e>
            <m:lim><m:r><m:t>x→0</m:t></m:r></m:lim>
        </m:limLow>
    </m:oMath>
    """
    assert omml_to_latex(etree.fromstring(xml_lim)) == r'\lim_{x\to 0}'


def _run(text, look=''):
    return f'<m:r><m:rPr>{look}</m:rPr><m:t>{text}</m:t></m:r>'


def _script(kind, base, mark):
    part = {'sSup': 'sup', 'sSub': 'sub'}[kind]
    return f'<m:{kind}><m:e>{base}</m:e><m:{part}>{_run(mark)}</m:{part}></m:{kind}>'


UPRIGHT = '<m:sty m:val="p"/>'


@pytest.mark.parametrize('written, expected', [
    # Typed in Word: a function object whose name carries the power or the index.
    (f'<m:func><m:fName>{_script("sSup", _run("sin", UPRIGHT), "2")}</m:fName><m:e>{_run("x")}</m:e></m:func>', r'\sin^{2} x'),
    (f'<m:func><m:fName>{_script("sSub", _run("log", UPRIGHT), "2")}</m:fName><m:e>{_run("x")}</m:e></m:func>', r'\log_{2} x'),
    (f'<m:func><m:fName>{_run("lg", UPRIGHT)}</m:fName><m:e>{_run("x")}</m:e></m:func>', r'\lg x'),
    # Without that object, as this app and other programs write them.
    (_script('sSub', _run('max', UPRIGHT), '[0;2]') + _run('f(x)'), r'\max_{[0;2]}f(x)'),
    (_run('2') + _run('sin', UPRIGHT) + _run('x'), r'2\sin x'),
    (_run('sin x+2cos x'), r'\sin x+2\cos x'),
    (_run('sin', '<m:nor/>') + _run('x'), r'\sin x'),
    # Not a function name: letters typed together, and words.
    (_run('sinx') + _script('sSup', _run('x'), '2'), r'sinx{x}^{2}'),
    (_run('tan ra', '<m:nor/>'), 'tan ra'),
])
def test_a_function_name_is_read_as_a_function_not_as_letters(written, expected):
    assert omml_to_latex(etree.fromstring(f'<m:oMath xmlns:m="{NS}">{written}</m:oMath>')) == expected


def test_omml_integral_and_sum():
    # Integral: \int_{0}^{1} x
    xml_int = f"""
    <m:oMath xmlns:m="{NS}">
        <m:nary>
            <m:naryPr><m:chr m:val="∫"/></m:naryPr>
            <m:sub><m:r><m:t>0</m:t></m:r></m:sub>
            <m:sup><m:r><m:t>1</m:t></m:r></m:sup>
            <m:e><m:r><m:t>xdx</m:t></m:r></m:e>
        </m:nary>
    </m:oMath>
    """
    assert omml_to_latex(etree.fromstring(xml_int)) == r'\int_{0}^{1} xdx'


def test_omml_unicode_alphanumerics_normalization():
    # Mathematical bold italic small x: 𝑥 (U+1D465) and minus − (U+2212)
    xml_unicode = f"""
    <m:oMath xmlns:m="{NS}">
        <m:r><m:t>𝑥−𝟐≤0</m:t></m:r>
    </m:oMath>
    """
    assert omml_to_latex(etree.fromstring(xml_unicode)) == r'x-2\le 0'


def test_omml_empty_raises_value_error():
    with pytest.raises(ValueError, match='Công thức rỗng'):
        omml_to_latex(etree.fromstring(f'<m:oMath xmlns:m="{NS}"/>'))


# ---------------------------------------------------------------- W10 (B1): superscript and subscript runs outside OMML

W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
A = 'http://schemas.openxmlformats.org/drawingml/2006/main'


def docx_paragraph(*runs):
    """A <w:p> of runs given as (text, vertAlign or None), the way Word writes x² typed with Ctrl+Shift+=."""
    body = ''.join(
        f'<w:r>{f"<w:rPr><w:vertAlign w:val=\"{align}\"/></w:rPr>" if align else ""}<w:t xml:space="preserve">{escape(text)}</w:t></w:r>'
        for text, align in runs)
    return etree.fromstring(f'<w:p xmlns:w="{W}">{body}</w:p>')


def test_a_docx_superscript_run_keeps_its_exponent():
    from lessonai.parsers.office_math import extract_docx_paragraph_text
    assert extract_docx_paragraph_text(docx_paragraph(('y = x', None), ('2', 'superscript'), (' + 1', None))) == 'y = x$^{2}$ + 1'


def test_a_docx_subscript_run_keeps_its_index():
    from lessonai.parsers.office_math import extract_docx_paragraph_text
    assert extract_docx_paragraph_text(docx_paragraph(('u', None), ('1', 'subscript'), (' = 3', None))) == 'u$_{1}$ = 3'


def test_adjacent_docx_runs_of_one_script_are_one_group_and_a_switch_starts_a_new_one():
    from lessonai.parsers.office_math import extract_docx_paragraph_text
    split = docx_paragraph(('10', None), ('-', 'superscript'), ('3', 'superscript'), (' và a', None), ('n', 'subscript'), ('+1', 'subscript'), ('2', 'superscript'))
    # one stretch of raised/lowered text is one $...$ (two in a row would read as the display marker $$); `{}` keeps sub then sup side by side, as Word shows them
    assert extract_docx_paragraph_text(split) == '10$^{-3}$ và a$_{n+1}{}^{2}$'


def test_empty_or_blank_script_runs_add_no_formula_and_spaces_stay_outside_the_group():
    from lessonai.parsers.office_math import extract_docx_paragraph_text
    assert extract_docx_paragraph_text(docx_paragraph(('x', None), ('', 'superscript'), (' + 1', None))) == 'x + 1'
    assert extract_docx_paragraph_text(docx_paragraph(('a', None), (' ', 'superscript'), ('b', None))) == 'a b'
    assert extract_docx_paragraph_text(docx_paragraph(('x', None), (' 2 ', 'superscript'), ('y', None))) == 'x $^{2}$ y'


def test_latex_special_characters_inside_a_script_are_escaped_not_read_as_markup():
    from lessonai.parsers.office_math import extract_docx_paragraph_text
    text = extract_docx_paragraph_text(docx_paragraph(('e', None), ('{a}_b^c%#&~\\$2', 'superscript')))
    # KaTeX renders this group as exactly the glyphs { a } _ b ^ c % # & ~ \ $ 2 (checked with the app's katex)
    assert text == r'e$^{\{a\}\_b\char94{}c\%\#\&\char126{}\backslash{}\char36{}2}$'
    assert text.count('$') == 2  # the only dollars are the two around the span: a `\$` would be a third one to a $...$ scanner such as MathText


def pptx_paragraph(*runs):
    """An <a:p> of runs given as (text, baseline or None); PowerPoint writes superscript as baseline="30000" and subscript as "-25000"."""
    body = ''.join(f'<a:r><a:rPr lang="vi-VN"{f" baseline=\"{base}\"" if base is not None else ""}/><a:t>{escape(text)}</a:t></a:r>' for text, base in runs)
    return etree.fromstring(f'<a:p xmlns:a="{A}">{body}</a:p>')


def test_pptx_runs_keep_superscript_and_subscript_from_their_baseline():
    from lessonai.parsers.office_math import extract_pptx_paragraph_text
    paragraph = pptx_paragraph(('S = x', None), ('2', 30000), (' + a', None), ('n', -25000), ('1', 8000), (' và b', None), ('0', 0))
    assert extract_pptx_paragraph_text(paragraph) == 'S = x$^{2}$ + a$_{n}{}^{1}$ và b0'


def test_a_strict_ooxml_percentage_baseline_is_read_the_same_way():
    from lessonai.parsers.office_math import extract_pptx_paragraph_text
    assert extract_pptx_paragraph_text(pptx_paragraph(('x', None), ('3', '30%'), (' y', None), ('k', '-25%'))) == 'x$^{3}$ y$_{k}$'
