"""LaTeX formulas as native Office math (OMML), shared by the PowerPoint and Word exporters, and as plain text for the notes of a slide.

`latex2mathml` and `mathml2omml` do most of the work. This module puts back what they lose: `mathml2omml` closes the tag of a vector
wrongly, so Office never received one, and both drop spaces, column alignment and the rows of some systems of equations.
"""
import copy
import re
import unicodedata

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
    latex = re.sub(r'\\\\\s*\[\s*-?[\d.]+\s*[a-z]{2}\s*\]', r'\\\\ ', latex)  # «\\[4pt]» sets the height of a row; latex2mathml prints it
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


# Plain text of a formula: its parts are (kind, text) pairs, and the kinds of two neighbours decide the space between them.
SUPERSCRIPTS = dict(zip('0123456789+-−=()abcdeikmntxy', '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁼⁽⁾ᵃᵇᶜᵈᵉⁱᵏᵐⁿᵗˣʸ'))
SUBSCRIPTS = dict(zip('0123456789+-−=()aehijklmnoprstuvx', '₀₁₂₃₄₅₆₇₈₉₊₋₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ'))
_KINDS = {char: kind for kind, chars in {
    'relation': '=<>≤≥⩽⩾≠≈≡~∼≅∈∉∋⊂⊃⊆⊇⊄⊥⟂∥∦∣:→←↦⇒⇐⇔↔⟶⟹⟺', 'operation': '+−±∓×÷∪∩·⋅*∗∖⧵\\', 'operator': '∫∬∭∮∑∏',
    'opening': '([{/', 'closing': ')]}!%°', 'bar': '|‖', 'comma': ',;',
}.items() for char in chars}
_COMMON = str.maketrans('⩽⩾∣⟂⟶⟹⟺⋅∗∖⧵⋯', '≤≥|⊥→⇒⇔·*\\\\…')  # symbols few text fonts have
_WORDS = {'function', 'name', 'operator'}  # «sin», «vectơ u», «∫» need a space from what they stand beside
_VALUES = {'symbol', 'closing', 'root'}
_NEEDS_OPERAND = {'opening', 'relation', 'operation', 'sign', 'comma', 'operator', 'function'}
_MARKS = f'[{"".join({*SUPERSCRIPTS.values(), *SUBSCRIPTS.values()})}′″‴!\u0300-\u036f]*'
_ONE_FACTOR = re.compile(rf'[√∛∜]?(?:\d+(?:[.,]\d+)?|(?:[A-Z]′*){{2,}}|\w|●){_MARKS}(?:_[\w′.]+|[_^]●)?')
_FUNCTION_VALUE = re.compile(rf'[^\W\d]{_MARKS}\(\w{_MARKS}\)')
_IN_TEXT = re.compile(r'\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$|\$([^$\n]+)\$')
_VIETNAMESE_WORD = re.compile(r'(?:^|\s)[^\W\d_]*[À-ÖØ-öø-ɏḀ-ỹ][^\W\d_]*\s|\s[^\W\d_]*[À-ÖØ-öø-ɏḀ-ỹ][^\W\d_]*$')
_SAID_BEFORE = {'vectơ': r'v[eé]c[- ]?t(?:ơ|or)(?:\s+(?:pháp tuyến|chỉ phương|đơn vị))?\s+$', 'góc': r'góc\s+$'}


def _outline(text: str) -> str:
    """`text` with «●» for each bracketed piece, to see what stands outside the brackets."""
    while (shorter := re.sub(r'\|[^()\[\]{}|]+\||[(\[{][^()\[\]{}]*[)\]}]', '●', text)) != text:
        text = shorter
    return text


def _bracketed(text: str) -> str:
    return text if text[:1] in {'(', '[', '{'} and _outline(text) == '●' else f'({text})'


def _index(text: str, letters: dict, mark: str) -> str:
    primes = re.match('[′″‴]*', text)[0]
    rest = text[len(primes):]
    if rest in {'', '∘', '*'}:
        return primes + rest.replace('∘', '°')
    if not re.search(r'\w \w', rest) and all(char in letters for char in rest.replace(' ', '')):
        return primes + ''.join(letters[char] for char in rest.replace(' ', ''))
    is_name = mark == '_' and re.fullmatch(r'[\w′]+(?:\.[A-Z][\w′]*)?', rest)  # y_CT, V_S.ABCD
    return primes + mark + (rest if len(rest) == 1 or is_name else _bracketed(rest))


def _marked(letters: str, mark: str):
    if mark == '→' and ' ' not in letters:
        return 'name', f'vectơ {letters}'
    if mark == '^' and letters != letters.lower():
        return 'name', f'góc {_bracketed(letters) if " " in letters else letters}'
    if mark in _BARS:
        return 'name', ''.join(char + '\u0305' for char in letters)
    if mark in set(_ACCENTS) - {'→', '←'} and len(letters) == 1:
        return 'symbol', letters + _ACCENTS[mark]
    raise ValueError(f'no plain text for {mark} over {letters}')


def _with_scripts(node, name: str):
    base, marks = _parts(node[0]), [_joined(_parts(mark)) for mark in node[1:]]
    kind, text = base[0] if len(base) == 1 else ('group', _joined(base))
    if name == 'mover' and kind != 'operator':
        return _marked(text, marks[0])
    if text in _LIMITS and name in {'msub', 'munder'}:
        return 'operator', text + _bracketed(marks[0].replace(' → ', '→'))
    if name in {'munder', 'munderover'} and kind != 'operator':
        raise ValueError('something below a formula')
    down = _index(marks[0], SUBSCRIPTS, '_') if 'sub' in name or 'under' in name else ''
    up = _index(marks[-1], SUPERSCRIPTS, '^') if 'sup' in name or 'over' in name else ''
    if kind in {'fraction', 'root'} or kind == 'name' and up or kind == 'group' and ' ' in text and base[-1][0] != 'closing':
        text = f'({text})'
    elif (outline := _outline(text)).endswith('|') and (re.search('[ /]', outline) or text.endswith('||')):
        text = f'({text[:-1]})|'  # the values of «x³/3 + x» between two bounds
    return 'symbol' if kind in {'fraction', 'root', 'group'} else kind, text + down + up


def _rows(table, opened: str) -> str:
    """The rows of a system or a matrix, one after the other."""
    if 'solid' in table.get('columnlines', '') + table.get('rowlines', ''):
        raise ValueError('a ruled table, such as a table of variations, means nothing without its columns')
    aligned, closed = table.get('columnspacing', '').startswith('0em'), table.getnext() is not None and table.getnext().text
    rows = []
    for row in table:
        line = []
        for column, cell in enumerate(map(_parts, row)):
            if line and cell and cell[0][0] != 'relation' and not (aligned and column % 2):
                line.append(('space', ' ') if cell[0][0] == 'space' else ('comma', ','))
            line += cell
        rows.append(_joined(line))
    if opened == '[' and not closed:
        return ' hoặc '.join(filter(None, rows))
    text = re.sub(r'; (?=[=<>≤≥≈⇒⇔])', ' ', '; '.join(filter(None, rows)))
    return '{' * (closed == '}' and opened != '{') + text + '}' * (opened == '{' and not closed)


def _parts(node) -> list:
    name, text = etree.QName(node).localname, (node.text or '').replace('\xa0', ' ')
    if name in {'math', 'mrow', 'mstyle', 'mpadded', 'mtd'} or name == 'mo' and len(node) or name == 'menclose' and node.get('notation') == 'box':
        parts = []
        for child in node:
            if child.tag == _MML + 'mtable':
                rows = _rows(child, parts[-1][1] if parts else '')
                if ' hoặc ' in rows and parts[-1:] == [('opening', '[')]:
                    parts.pop()  # «[» in front of a system means «or» to a Vietnamese reader
                parts.append(('symbol', rows))
            else:
                parts += _parts(child)
        return parts
    if name in {'mi', 'mn', 'mo'} and not re.match(r'\\\w', text):
        text = ''.join(unicodedata.normalize('NFKC', char) if char > '\uffff' else char for char in text)  # 𝒞 is C
        kind = 'function' if len(text) > 1 and text.isalpha() else _KINDS.get(text, 'symbol')
        kind = {'prefix': 'opening', 'postfix': 'closing'}.get(node.get('form'), kind) if kind == 'bar' else kind
        return [(kind, text.translate(_COMMON))] if text else []
    if name == 'mtext':
        return [('space', text)] if text else []
    if name == 'mfrac' and node.get('linethickness') is None:
        above, below = (_joined(_parts(part)) for part in node)
        above_is_one = not re.search('[ /]', _outline(above))
        below_is_one = _ONE_FACTOR.fullmatch(_outline(below)) or _FUNCTION_VALUE.fullmatch(below)
        if above[0] == 'd' and re.fullmatch(rf'd\w{_MARKS}', below):
            below_is_one = True  # dy/dx
        return [('fraction', f'{above if above_is_one else _bracketed(above)}/{below if below_is_one else _bracketed(below)}')]
    if name in {'msqrt', 'mroot'}:
        index = _joined(_parts(node[1])) if name == 'mroot' else ''
        inner = _joined(_parts(node[0]) if index else sum(map(_parts, node), []))
        sign = {'': '√', '3': '∛', '4': '∜'}.get(index) or _index(index, SUPERSCRIPTS, '^') + '√'
        return [('root', sign + (inner if re.fullmatch(r'\d+|\w', inner) else _bracketed(inner)))]
    if name in {'msub', 'msup', 'msubsup', 'munder', 'mover', 'munderover'}:
        return [_with_scripts(node, name)]
    raise ValueError(f'no plain text for {name} {text}')


def _joined(parts: list) -> str:
    text, before, open_bars = '', 'opening', 0
    for place, (kind, piece) in enumerate(parts):
        after, following = parts[place + 1] if place + 1 < len(parts) else ('closing', '')
        if kind == 'space':
            text += ' ' * (before == 'operator') + (piece if piece.strip() else ' ')
            before = before if not piece.strip() else 'symbol' if piece[-1].strip() else 'opening'
            continue
        if kind == 'bar':
            kind = 'opening' if len(piece) == 1 and (before in _NEEDS_OPERAND or not open_bars) else 'closing'
            open_bars = max(0, open_bars + (1 if kind == 'opening' else -1))
        if kind == 'fraction':  # (1/2)x is not 1/2x
            touches = before in _VALUES | {'function', 'name'} or after in _WORDS | {'symbol', 'opening', 'root', 'fraction'}
            kind, piece = 'symbol', f'({piece})' if touches or after == 'bar' and not open_bars else piece
        if kind == 'operation' and before in _NEEDS_OPERAND:
            kind = 'sign'
        if piece == ',' and place and re.fullmatch(r'[\d.]+', parts[place - 1][1]) and following[:1].isdecimal():
            kind = 'symbol'  # 0,4
        if kind in {'relation', 'operation'}:
            text += f' {piece} '
        elif kind in {'closing', 'comma'}:
            text += piece + ' ' * (kind == 'comma')
        else:
            after_word = before == 'operator' or before in _WORDS and kind != 'opening' and piece[:1] != '('
            after_root = before == 'root' and kind in {'symbol', 'root'} and text[-1:] != ')'  # √3 x
            text += ' ' * (after_word or after_root or before in _VALUES and kind in _WORDS) + piece
        before = kind
    return re.sub(r'\s+', ' ', text).strip()


def formulas_as_text(text: str) -> str:
    """`text` with its formulas in plain symbols: «$\\vec{u} = \\frac{1}{2}\\vec{v}$» reads «vectơ u = (1/2) vectơ v».

    For the notes of a slide: Microsoft promises only formatted text in PowerPoint's Presenter view, and an equation missing there would be
    missing without a word. A formula this module has no plain form for stays as it was written.
    """
    def plain(match) -> str:
        latex = next(filter(None, match.groups()))
        if _VIETNAMESE_WORD.search(re.sub(r'\{[^{}]*\}', '', latex)):
            return match[0]  # «vé người lớn 5$, trẻ em 3$»: these dollars are money
        latex = re.sub(r'(\\text\w*\{[^{}]*\})|(?<=\d),\s+(?=\d)', lambda found: found[1] or r',\ ', latex)  # «-1, 1» is not «-1,1»
        try:
            written = _joined(_parts(_to_mathml(repair_latex(latex), False)))
        except Exception:
            return match[0]
        first, _, rest = written.partition(' ')
        if first in _SAID_BEFORE and re.search(_SAID_BEFORE[first], text[:match.start()], re.IGNORECASE):
            written = rest
        return written or match[0]
    return _IN_TEXT.sub(plain, text)
