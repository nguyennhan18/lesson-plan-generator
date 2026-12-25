"""LaTeX formulas as native Office math (OMML), shared by the PowerPoint and Word exporters.

`latex2mathml` and `mathml2omml` do most of the work. This module puts back what they lose: `mathml2omml` closes the tag of a vector
wrongly, so Office never received one, and both drop spaces, column alignment and the rows of some systems of equations.
"""
import copy
import re

import latex2mathml.converter
import mathml2omml
from lxml import etree
from lxml.builder import ElementMaker

OMML = 'http://schemas.openxmlformats.org/officeDocument/2006/math'
_MML = '{http://www.w3.org/1998/Math/MathML}'
_E = ElementMaker(namespace=OMML, nsmap={'m': OMML})

_REPAIRS = [
    (re.compile(r'(?<![\\a-zA-Z])rac(?=\{)'), r'\\frac'),
    (re.compile(r'(?<![\\a-zA-Z])ext(?=\{)'), r'\\text'),
    (re.compile(r'(?<![\\a-zA-Z])qrt(?=\{)'), r'\\sqrt'),
    (re.compile(r'(?<![\\a-zA-Z])boxed(?=\{)'), r'\\boxed'),
    (re.compile(r'(?<![\\a-zA-Z])begin(?=\{)'), r'\\begin'),
    (re.compile(r'(?<![\\a-zA-Z])le(?=[\s\d_a-zA-Z\\])'), r'\\le'),
    (re.compile(r'(?<![\\a-zA-Z])ge(?=[\s\d_a-zA-Z\\])'), r'\\ge'),
    (re.compile(r'[\x00-\x08\x0B\x0C\x0E-\x1F]'), ''),
]
# Environments KaTeX shows and latex2mathml does not know, as the ones it does.
_ENVIRONMENTS = {'aligned': 'split', 'gathered': 'matrix', 'gather': 'matrix', 'gather*': 'matrix', 'dcases': 'cases', 'darray': 'array'}
_LIMITS = {'lim', 'max', 'min', 'sup', 'inf'}
_ACCENTS = {'→': '\u20d7', '←': '\u20d6', '^': '\u0302', 'ˇ': '\u030c', '~': '\u0303', '˙': '\u0307', '¨': '\u0308'}
_BARS = {'¯', '―'}
_SCRIPTS = {'sSup', 'sSub', 'sSubSup', 'limLow'}
_WITH_PROPERTIES = _SCRIPTS | {'acc', 'bar', 'borderBox', 'box', 'd', 'eqArr', 'f', 'groupChr', 'limUpp', 'm', 'nary', 'phant', 'rad', 'sPre'}


def _tag(name: str) -> str:
    return f'{{{OMML}}}{name}'


def _val(name: str, value: str):
    return _E(name, {_tag('val'): value})


def _text(node) -> str:
    return ''.join(node.itertext())


def repair_latex(latex: str) -> str:
    """Undo the damage a model's JSON escapes do to LaTeX, such as «\\frac» arriving as «rac»."""
    latex = latex.strip()
    for pattern, replacement in _REPAIRS:
        latex = pattern.sub(replacement, latex)
    return latex


def _space(width: str) -> str:
    if width.startswith(('-', 'negative')):
        return ''
    size = float(width[:-2]) if re.fullmatch(r'[\d.]+em', width) else 1.0
    return '\u2003' * int(size) + next((char for least, char in ((.27, '\u2005'), (.2, '\u205f'), (.1, '\u2009')) if size % 1 >= least), '')


def _to_mathml(latex: str, display: bool):
    latex = re.sub(r'(\\(?:begin|end))\{(%s)\}' % '|'.join(map(re.escape, _ENVIRONMENTS)), lambda m: f'{m[1]}{{{_ENVIRONMENTS[m[2]]}}}', latex)
    if r'\\' in latex and r'\begin' not in latex and r'\substack' not in latex:
        latex = r'\begin{matrix}%s\end{matrix}' % latex  # lines of a formula without an environment, which KaTeX also shows centred
    math = etree.fromstring(latex2mathml.converter.convert(latex.replace('{,}', ',')))
    for fraction in math.iter(_MML + 'mfrac'):
        if fraction.get('linethickness') == '0':
            fraction.set('linethickness', '0pt')  # mathml2omml draws a bar otherwise, and «n choose k» reads as n/k
    for space in list(math.iter(_MML + 'mspace')):
        if space.get('linebreak'):
            raise ValueError('a row break in an environment latex2mathml does not know would glue two rows into one')
        space.tag, space.text = _MML + 'mtext', _space(space.get('width', '1em'))
    for script in list(math.iter(_MML + 'msub')):
        if _text(script[0]) in _LIMITS and (display or any(style.get('displaystyle') == 'true' for style in script.iterancestors(_MML + 'mstyle'))):
            script.tag = _MML + 'munder'
    if len(math) == 1 and math[0].tag == _MML + 'mrow':
        math[:] = list(math[0])  # Office cannot break a long formula that sits in one box
    return math


def _hide_empty_places(omml) -> None:
    """Office shows a dotted square where a degree or a limit is missing; PowerPoint reads «on» here, not «1»."""
    for root in omml.iter(_tag('rad')):
        if root.find(_tag('deg')) is None:
            root[:0] = [_E.radPr(_val('degHide', 'on')), _E.deg()]
    for operator in omml.iter(_tag('nary')):
        for side in ('sub', 'sup'):
            if not len(operator.find(_tag(side))):
                operator.find(_tag('naryPr')).append(_val(side + 'Hide', 'on'))


def _fix_accents(omml) -> None:
    for node in list(omml.iter(_tag('groupChr'), _tag('limUpp'), _tag('limLow'))):
        properties = node.find(_tag('groupChrPr'))
        mark = _text(node.find(_tag('lim'))) if properties is None else properties.find(_tag('chr')).get(_tag('val'))
        side = 'bot' if node.tag == _tag('limLow') or (properties is not None and properties.find(_tag('pos')).get(_tag('val')) == 'bot') else 'top'
        if mark in _BARS:
            node.getparent().replace(node, _E.bar(_E.barPr(_val('pos', side)), node.find(_tag('e'))))
        elif mark in _ACCENTS and side == 'top':
            node.getparent().replace(node, _E.acc(_E.accPr(_val('chr', _ACCENTS[mark])), node.find(_tag('e'))))
        elif properties is not None and side == 'top':
            properties.append(_val('vertJc', 'bot'))


def _fix_tables(math, omml) -> None:
    for table, matrix in zip(list(math.iter(_MML + 'mtable')), list(omml.iter(_tag('m'))), strict=True):
        for cell in matrix.findall(f'{_tag("mr")}/{_tag("e")}'):
            cell[:] = list(cell.find(f'{_tag("box")}/{_tag("e")}'))  # an empty box shows as a dotted square
        if table.get('columnspacing', '').startswith('0em'):
            first, between = '', '&'
        elif {cell.get('columnalign') for cell in table.iter(_MML + 'mtd')} == {'left'}:
            first, between = '&', '&&\u2003'  # PowerPoint centres the columns of a matrix whatever its properties say
        else:
            matrix.insert(0, _E.mPr(_val('plcHide', 'on')))
            continue
        array = _E.eqArr()
        for row in matrix:
            line = etree.SubElement(array, _tag('e'))
            for index, cell in enumerate(row):
                line.extend([_E.r(_E.t(mark)) for mark in [between if index else first] if mark] + list(cell))
        matrix.getparent().replace(matrix, array)


def _is_function(node) -> bool:
    while node is not None and etree.QName(node).localname in _SCRIPTS:
        node = next(iter(node.find(_tag('e'))), None)
    if node is None or node.tag != _tag('r') or node.find(f'{_tag("rPr")}/{_tag("nor")}') is not None:
        return False
    return len(_text(node)) > 1 and _text(node).isalpha()


def _space_functions(omml) -> None:
    """Thin spaces around «cos», «ln», «lim» as LaTeX sets them; Office's own function object also leaves a gap before the next comma."""
    for name in [node for node in omml.iter() if _is_function(node)]:
        before, after = name.getprevious(), name.getnext()
        if after is not None and (after.tag != _tag('r') or _text(after)[:1].isalnum() or _text(after)[:1] in {'|', '∞'}):
            name.addnext(_E.r(_E.t('\u2009')))
        if before is not None and (before.tag != _tag('r') or _text(before)[-1:].isalnum() or _text(before)[-1:] in {')', ']'}):
            name.addprevious(_E.r(_E.t('\u2009')))


def latex_to_omml(latex: str, display: bool = False):
    """The formula as an `m:oMath` element, or None when it cannot be converted whole; the caller then shows its LaTeX source.

    `display` is for a formula standing on its own line: the condition of a limit goes below «lim», as the app shows it.
    """
    try:
        math = _to_mathml(repair_latex(latex), display)
        source = mathml2omml.convert(etree.tostring(math, encoding='unicode'))
        source = re.sub(r'(<m:pos m:val="\w+"/>)</m:groupChr>', r'\1</m:groupChrPr>', source)
        omml = etree.fromstring(source.replace('<m:oMath>', f'<m:oMath xmlns:m="{OMML}">', 1))
        for run in [run for run in omml.iter(_tag('r')) if not _text(run)]:
            run.getparent().remove(run)
        _hide_empty_places(omml)
        _fix_tables(math, omml)
        _fix_accents(omml)
        _space_functions(omml)
        return omml
    except Exception:
        return None


def set_run_properties(omml, properties) -> None:
    """Give every symbol, fraction bar, root and bracket the look of the text around the formula; Office uses its own default otherwise."""
    for node in list(omml.iter()):
        name = etree.QName(node).localname
        if name == 'r':
            node.insert(int(node.find(_tag('rPr')) is not None), copy.deepcopy(properties))
        elif name in _WITH_PROPERTIES:
            own = node.find(_tag(name + 'Pr'))
            if own is None:
                own = _E(name + 'Pr')
                node.insert(0, own)
            own.append(_E.ctrlPr(copy.deepcopy(properties)))
