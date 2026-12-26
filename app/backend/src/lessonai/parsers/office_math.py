"""Conservative native Office math conversion. Unsupported nodes stay explicit."""
from typing import Dict, Optional, Tuple, Set, Any
import re
import unicodedata
from lxml import etree

M = 'http://schemas.openxmlformats.org/officeDocument/2006/math'

MATH_MAP: Dict[str, str] = {
    '−': '-',
    '×': r'\times ',
    '÷': r'\div ',
    '≤': r'\le ',
    '≥': r'\ge ',
    '≠': r'\neq ',
    '≈': r'\approx ',
    '∞': r'\infty ',
    '±': r'\pm ',
    '∓': r'\mp ',
    '∈': r'\in ',
    '∉': r'\notin ',
    '⊂': r'\subset ',
    '⊆': r'\subseteq ',
    '∪': r'\cup ',
    '∩': r'\cap ',
    '∅': r'\emptyset ',
    '∀': r'\forall ',
    '∃': r'\exists ',
    '⇒': r'\Rightarrow ',
    '⇔': r'\Leftrightarrow ',
    '→': r'\to ',
    '←': r'\leftarrow ',
    '⊥': r'\bot ',
    '∥': r'\parallel ',
    '…': r'\dots ',
    '′': "'",
    '″': "''",
    '°': r'^\circ ',
    'π': r'\pi ',
    'α': r'\alpha ',
    'β': r'\beta ',
    'γ': r'\gamma ',
    'θ': r'\theta ',
    'ω': r'\omega ',
    'λ': r'\lambda ',
    'σ': r'\sigma ',
    'φ': r'\varphi ',
    'Δ': r'\Delta ',
    'ε': r'\in ',
    '%': r'\%',
}

OPEN_DELIMS: Dict[str, str] = {
    '(': r'\left(',
    '[': r'\left[',
    '{': r'\left\{',
    '|': r'\left|',
    '': r'\left.',
}

CLOSE_DELIMS: Dict[str, str] = {
    ')': r'\right)',
    ']': r'\right]',
    '}': r'\right\}',
    '|': r'\right|',
    '': r'\right.',
}

# Marks over letters (`m:acc`): the combining characters Office writes, then other spellings seen in files.
ACCENTS: Dict[str, str] = {
    '\u0302': 'hat', '^': 'hat',
    '\u20D7': 'vec', '\u20D1': 'vec', '→': 'vec', '\u20D6': 'overleftarrow',
    '\u0305': 'overline', '¯': 'overline', '‾': 'overline',
    '\u0303': 'tilde', '~': 'tilde', '\u030C': 'check',
    '\u0307': 'dot', '.': 'dot', '\u0308': 'ddot', '..': 'ddot',
}

IGNORE_PROPERTIES: Set[str] = {
    'ctrlPr', 'rPr', 'dPr', 'fPr', 'sSupPr', 'sSubPr', 'sSubSupPr',
    'radPr', 'accPr', 'funcPr', 'limLowPr', 'limUppPr', 'barPr',
    'eqArrPr', 'naryPr', 'groupChrPr', 'boxPr', 'borderBoxPr', 'argPr',
}

STANDARD_FUNCTIONS: Set[str] = {
    'sin', 'cos', 'tan', 'cot', 'ln', 'lg', 'log', 'exp', 'lim', 'min', 'max',
    'arcsin', 'arccos', 'arctan', 'det', 'gcd', 'deg',
}
# A function name standing alone in a run; «sinx» typed as one word stays as it is.
FUNCTION_NAME = re.compile(rf"(?<![\\A-Za-z])({'|'.join(sorted(STANDARD_FUNCTIONS))})(?![A-Za-z])\s*")


def _is_stack(fraction: etree._Element) -> bool:
    """A fraction drawn without its bar: n over k in a binomial, not n divided by k."""
    kind = fraction.find(f'{{{M}}}fPr/{{{M}}}type')
    return kind is not None and kind.get(f'{{{M}}}val') == 'noBar'


def _only_stack(element: etree._Element) -> Optional[etree._Element]:
    """The stack that is all there is between two parentheses, or None."""
    while True:
        parts = [child for child in element if etree.QName(child).localname not in IGNORE_PROPERTIES]
        if len(parts) != 1:
            return None
        element = parts[0]
        tag = etree.QName(element).localname
        if tag == 'f':
            return element if _is_stack(element) else None
        if tag not in {'e', 'box'}:
            return None


def omml_to_latex(node: etree._Element) -> str:
    """Chuyển đổi cây XML công thức toán Office (OMML) sang cú pháp LaTeX chuẩn.
    
    Hỗ trợ đầy đủ các cấu trúc toán học phổ biến trong SGK Toán 12:
    - Phân số (`m:f`)
    - Lũy thừa, chỉ số dưới (`m:sSup`, `m:sSub`, `m:sSubSup`)
    - Dấu ngoặc, hệ phương trình (`m:d`)
    - Căn thức (`m:rad`)
    - Dấu phụ, vectơ, mũ góc (`m:acc`)
    - Hàm số lượng giác, logarit (`m:func`)
    - Giới hạn (`m:limLow`, `m:limUpp`)
    - Gạch đầu, gạch chân (`m:bar`)
    - Tích phân, tổng xích-ma (`m:nary`)
    - Khung đóng hộp (`m:borderBox`, `m:box`)
    - Dãy / hệ phương trình (`m:eqArr`)
    - Ma trận (`m:m`)
    
    Các nút không hợp lệ hoặc cấu trúc không được hỗ trợ sẽ raise ValueError tường minh.
    """
    def fraction_parts(element: etree._Element) -> Tuple[str, str]:
        num_el = element.find(f'{{{M}}}num')
        den_el = element.find(f'{{{M}}}den')
        if num_el is None or den_el is None:
            raise ValueError('Phân số thiếu num hoặc den')
        return convert(num_el), convert(den_el)

    def convert(element: etree._Element) -> str:
        qname = etree.QName(element)
        tag = qname.localname
        if qname.namespace != M:
            raise ValueError(f'Namespace công thức chưa hỗ trợ: {qname.namespace}')

        if tag in {
            'oMath', 'oMathPara', 'e', 'num', 'den', 'sup', 'sub',
            'deg', 'lim', 'fName', 'box',
        }:
            return ''.join(
                convert(child)
                for child in element
                if etree.QName(child).localname not in IGNORE_PROPERTIES
            )

        if tag == 'borderBox':
            inner = ''.join(
                convert(child)
                for child in element
                if etree.QName(child).localname not in IGNORE_PROPERTIES
            )
            return r'\boxed{' + inner + '}'

        if tag == 'r':
            text = ''.join(
                convert(child)
                for child in element
                if etree.QName(child).localname == 't'
            )
            is_words = element.find(f'{{{M}}}rPr/{{{M}}}nor') is not None and text.strip() not in STANDARD_FUNCTIONS
            return text if is_words else FUNCTION_NAME.sub(r'\\\1 ', text)

        if tag == 't':
            raw = element.text or ''
            raw = raw.replace('\u00A0', ' ')
            text = unicodedata.normalize('NFKD', raw)
            for k, v in MATH_MAP.items():
                text = text.replace(k, v)
            text = text.replace('{', r'\{').replace('}', r'\}')
            forbidden = {'$', '_', '#'}
            if any(char in text for char in forbidden):
                raise ValueError(f'Ký hiệu cần đối chiếu thủ công: {text}')
            return text

        if tag == 'f':
            num, den = fraction_parts(element)
            return '{' + num + r' \atop ' + den + '}' if _is_stack(element) else r'\frac{' + num + '}{' + den + '}'

        if tag in {'sSup', 'sSub', 'sSubSup'}:
            e_el = element.find(f'{{{M}}}e')
            if e_el is None:
                raise ValueError('Lũy thừa/chỉ số thiếu e')
            base = convert(e_el)
            is_function = base.startswith('\\') and base[1:].strip() in STANDARD_FUNCTIONS
            res = base.strip() if is_function else '{' + base + '}'
            if tag in {'sSub', 'sSubSup'}:
                sub_el = element.find(f'{{{M}}}sub')
                if sub_el is not None:
                    res += '_{' + convert(sub_el) + '}'
            if tag in {'sSup', 'sSubSup'}:
                sup_el = element.find(f'{{{M}}}sup')
                if sup_el is not None:
                    res += '^{' + convert(sup_el) + '}'
            return res

        if tag == 'rad':
            e_el = element.find(f'{{{M}}}e')
            if e_el is None:
                raise ValueError('Căn thức thiếu e')
            deg_el = element.find(f'{{{M}}}deg')
            rad_pr = element.find(f'{{{M}}}radPr')
            deg_hide = False
            if rad_pr is not None:
                deg_hide_el = rad_pr.find(f'{{{M}}}degHide')
                if deg_hide_el is not None and deg_hide_el.get(f'{{{M}}}val') in {'on', '1', 'true'}:
                    deg_hide = True
            deg_text = convert(deg_el).strip() if (deg_el is not None and not deg_hide) else ''
            if deg_text:
                return r'\sqrt[' + deg_text + ']{' + convert(e_el) + '}'
            return r'\sqrt{' + convert(e_el) + '}'

        if tag == 'acc':
            e_el = element.find(f'{{{M}}}e')
            if e_el is None:
                raise ValueError('Cấu trúc OMML chưa hỗ trợ: acc')
            acc_pr = element.find(f'{{{M}}}accPr')
            chr_val = '̂'
            if acc_pr is not None:
                chr_el = acc_pr.find(f'{{{M}}}chr')
                if chr_el is not None:
                    chr_val = chr_el.get(f'{{{M}}}val', '̂')
            if chr_val in {"'", '′'}:
                return '{' + convert(e_el) + '}\''
            if chr_val not in ACCENTS:
                raise ValueError(f'Dấu trên đầu chưa hỗ trợ: {chr_val!r}')
            return '\\' + ACCENTS[chr_val] + '{' + convert(e_el) + '}'

        if tag == 'd':
            d_pr = element.find(f'{{{M}}}dPr')
            beg = '('
            end = ')'
            sep = ','
            if d_pr is not None:
                beg_el = d_pr.find(f'{{{M}}}begChr')
                if beg_el is not None:
                    beg = beg_el.get(f'{{{M}}}val', '')
                end_el = d_pr.find(f'{{{M}}}endChr')
                if end_el is not None:
                    end = end_el.get(f'{{{M}}}val', '')
                sep_el = d_pr.find(f'{{{M}}}sepChr')
                if sep_el is not None:
                    sep = sep_el.get(f'{{{M}}}val', ',')

            stack = _only_stack(element) if (beg, end) == ('(', ')') else None
            if stack is not None:
                num, den = fraction_parts(stack)
                return r'\binom{' + num + '}{' + den + '}'

            left_delim = OPEN_DELIMS.get(beg, r'\left.' if beg == '' else beg)
            right_delim = CLOSE_DELIMS.get(end, r'\right.' if end == '' else end)

            e_elements = [child for child in element if etree.QName(child).localname == 'e']
            inner = (sep + ' ').join(convert(e) for e in e_elements)
            return left_delim + inner + right_delim

        if tag == 'func':
            fname_el = element.find(f'{{{M}}}fName')
            e_el = element.find(f'{{{M}}}e')
            if fname_el is None or e_el is None:
                raise ValueError('Hàm thiếu fName hoặc e')
            return convert(fname_el).strip() + ' ' + convert(e_el)

        if tag in {'limLow', 'limUpp'}:
            e_el = element.find(f'{{{M}}}e')
            lim_el = element.find(f'{{{M}}}lim')
            if e_el is None or lim_el is None:
                raise ValueError('Giới hạn thiếu e hoặc lim')
            e_str = convert(e_el).strip()
            lim_str = convert(lim_el).strip()
            if e_str in {r'\lim', r'\min', r'\max'}:
                return e_str + '_{' + lim_str + '}'
            return '{' + e_str + '}_{' + lim_str + '}'

        if tag == 'bar':
            e_el = element.find(f'{{{M}}}e')
            if e_el is None:
                raise ValueError('Bar thiếu e')
            bar_pr = element.find(f'{{{M}}}barPr')
            pos = 'top'
            if bar_pr is not None:
                pos_el = bar_pr.find(f'{{{M}}}pos')
                if pos_el is not None:
                    pos = pos_el.get(f'{{{M}}}val', 'top')
            inner = convert(e_el)
            return (r'\overline{' + inner + '}') if pos == 'top' else (r'\underline{' + inner + '}')

        if tag == 'eqArr':
            e_elements = [child for child in element if etree.QName(child).localname == 'e']
            lines = [convert(e).strip() for e in e_elements]
            return r'\begin{aligned} ' + ' \\\\ '.join(lines) + r' \end{aligned}'

        if tag == 'nary':
            nary_pr = element.find(f'{{{M}}}naryPr')
            chr_val = '∫'
            if nary_pr is not None:
                chr_el = nary_pr.find(f'{{{M}}}chr')
                if chr_el is not None:
                    chr_val = chr_el.get(f'{{{M}}}val', '∫')
            op = r'\int' if chr_val in {'∫', '∭', '∬'} else (r'\sum' if chr_val == '∑' else (r'\prod' if chr_val == '∏' else chr_val))
            sub_el = element.find(f'{{{M}}}sub')
            sup_el = element.find(f'{{{M}}}sup')
            e_el = element.find(f'{{{M}}}e')
            res = op
            if sub_el is not None:
                res += '_{' + convert(sub_el) + '}'
            if sup_el is not None:
                res += '^{' + convert(sup_el) + '}'
            if e_el is not None:
                res += ' ' + convert(e_el)
            return res

        if tag == 'groupChr':
            e_el = element.find(f'{{{M}}}e')
            if e_el is None:
                raise ValueError('GroupChr thiếu e')
            g_pr = element.find(f'{{{M}}}groupChrPr')
            pos = 'bot'
            if g_pr is not None:
                pos_el = g_pr.find(f'{{{M}}}pos')
                if pos_el is not None:
                    pos = pos_el.get(f'{{{M}}}val', 'bot')
            inner = convert(e_el)
            return (r'\overbrace{' + inner + '}') if pos == 'top' else (r'\underbrace{' + inner + '}')

        if tag == 'm':
            rows = []
            for mr in element:
                if etree.QName(mr).localname == 'mr':
                    row_cells = [convert(e).strip() for e in mr if etree.QName(e).localname == 'e']
                    rows.append(' & '.join(row_cells))
            return r'\begin{matrix} ' + ' \\\\ '.join(rows) + r' \end{matrix}'

        raise ValueError(f'Cấu trúc OMML chưa hỗ trợ: {tag}')

    value = re.sub(' {2,}', ' ', convert(node))
    if not value.strip():
        raise ValueError('Công thức rỗng')
    return value


W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main'
SCRIPT_MARKS = {'superscript': '^', 'subscript': '_'}


# Characters LaTeX would read as markup, written so KaTeX shows the character itself; never a bare `$`, which would end the span early.
SCRIPT_ESCAPES = str.maketrans({'\\': r'\backslash{}', '{': r'\{', '}': r'\}', '_': r'\_', '%': r'\%', '#': r'\#', '&': r'\&',
                                '^': r'\char94{}', '~': r'\char126{}', '$': r'\char36{}'})


class _Script(tuple):
    """(mark, text) of a raised or lowered run, waiting to be joined with its neighbours by `_joined`."""


def _pieces(part):
    """A script without its outer spaces (they stay plain text, where a reader sees them); a blank script is just its spaces."""
    if not isinstance(part, _Script):
        return [part]
    mark, text = part
    core = text.strip()
    if not core:
        return [text]
    return [text[:len(text) - len(text.lstrip())], _Script((mark, core.translate(SCRIPT_ESCAPES))), text[len(text.rstrip()):]]


def _joined(parts):
    """The text of a paragraph whose parts are strings or `_Script`. A stretch of adjacent scripts becomes ONE `$...$` (two spans in a row
    would read as the display marker `$$`): runs of the same mark share a group, `{}` puts the next group beside it as the document shows it.
    Nothing else is inferred: no base is attached, no formula is rebuilt."""
    out, stretch = [], []
    for part in [piece for item in parts for piece in _pieces(item) if piece] + ['']:
        if isinstance(part, _Script):
            if stretch and stretch[-1][0] == part[0]:
                stretch[-1] = (part[0], stretch[-1][1] + part[1])
            else:
                stretch.append(tuple(part))
            continue
        if stretch:
            out.append('$' + '{}'.join(mark + '{' + text + '}' for mark, text in stretch) + '$')
            stretch = []
        out.append(part)
    return ''.join(out)


def _w(name):
    return f'{{{W_NS}}}{name}'


class DocxStyles:
    """Run properties Word takes from styles.xml (S5.1b): the run's own value first, then its character style, then its paragraph's style
    (the default paragraph style when it names none or an id the file lacks), each with its `basedOn` chain, then `docDefaults`.
    A `basedOn` loop or an unknown id ends a chain; nothing is guessed beyond what the styles declare."""

    def __init__(self, root=None):
        self._by_id, self._default_paragraph, self._defaults = {}, None, None
        if root is None:
            return
        for style in root.iter(_w('style')):
            style_id = style.get(_w('styleId'))
            if style_id and style_id not in self._by_id:
                self._by_id[style_id] = style
            if style.get(_w('type')) == 'paragraph' and style.get(_w('default')) in ('1', 'true', 'on') and self._default_paragraph is None:
                self._default_paragraph = style_id
        self._defaults = root.find(f"{_w('docDefaults')}/{_w('rPrDefault')}/{_w('rPr')}")

    def chain(self, style_id):
        """The style elements from `style_id` up its `basedOn` chain."""
        seen, found = set(), []
        while style_id in self._by_id and style_id not in seen:
            seen.add(style_id)
            found.append(self._by_id[style_id])
            based = self._by_id[style_id].find(_w('basedOn'))
            style_id = based.get(_w('val')) if based is not None else None
        return found

    def run_value(self, run, paragraph, name):
        """The `w:val` of property `name` (vertAlign, position) that applies to a run of `paragraph`, or None."""
        own = run.find(_w('rPr'))
        layers = [own] if own is not None else []
        character = own.find(_w('rStyle')) if own is not None else None
        if character is not None:
            layers += [style.find(_w('rPr')) for style in self.chain(character.get(_w('val')))]
        named = paragraph.find(f"{_w('pPr')}/{_w('pStyle')}")
        named = named.get(_w('val')) if named is not None else None
        layers += [style.find(_w('rPr')) for style in self.chain(named if named in self._by_id else self._default_paragraph)]
        layers.append(self._defaults)
        for layer in layers:
            found = layer.find(_w(name)) if layer is not None else None
            if found is not None:
                return found.get(_w('val'))
        return None

    def table_shifted(self, table):
        """True when the table's style (or a style it is based on), in its own or a conditional part, raises, lowers or shifts text."""
        named = table.find(f"{_w('tblPr')}/{_w('tblStyle')}")
        for style in self.chain(named.get(_w('val')) if named is not None else None):
            for layer in [style.find(_w('rPr')), *style.findall(f"{_w('tblStylePr')}/{_w('rPr')}")]:
                if layer is None:
                    continue
                align, shift = layer.find(_w('vertAlign')), layer.find(_w('position'))
                if (align is not None and align.get(_w('val')) in SCRIPT_MARKS) or (shift is not None and _moved(shift.get(_w('val')))):
                    return True
        return False


def _moved(value):
    """A `w:position` value that moves text off the line: anything but 0; a value that is not a number is taken as moved."""
    if value is None:
        return False
    try:
        return int(value) != 0
    except ValueError:
        return True


def docx_shifted_text(p_elem: Any, styles: 'DocxStyles | None' = None) -> bool:
    """True when a run with text of this paragraph (as `extract_docx_paragraph_text` reads it) is raised or lowered by `w:position`, its own or
    from a style. Such text may be an exponent or an index; its place is not turned into LaTeX (S5.1b): the caller marks the paragraph unclear."""
    styles = styles or DocxStyles()
    runs = [*p_elem.findall(_w('r')), *p_elem.findall(f"{_w('hyperlink')}/{_w('r')}")]
    return any(''.join(t.text or '' for t in run.findall(_w('t'))).strip() and _moved(styles.run_value(run, p_elem, 'position')) for run in runs)


def extract_docx_paragraph_text(p_elem: Any, styles: 'DocxStyles | None' = None) -> str:
    """Trích xuất văn bản có cấu trúc từ thẻ paragraph Word (<w:p>),
    tự động chuyển đổi các công thức toán OMML (<m:oMath>, <m:oMathPara>) sang LaTeX.
    
    Bảo toàn tính liên tục ngữ nghĩa của câu văn chứa công thức inline ($...$)
    hoặc khối công thức trưng bày ($$...$$).
    """
    if p_elem is None:
        return ''
    parts = []
    styles = styles or DocxStyles()

    def _traverse(node):
        for child in node:
            qname = etree.QName(child)
            tag = qname.localname
            ns = qname.namespace

            if tag == 'r' and (ns == W_NS or 'wordprocessingml' in str(ns)):
                text = ''.join(t.text for t in child.findall(f'{{{W_NS}}}t') if t.text)
                mark = SCRIPT_MARKS.get(styles.run_value(child, p_elem, 'vertAlign'))
                if mark:
                    parts.append(_Script((mark, text)))
                elif text:
                    parts.append(text)
            elif tag == 'hyperlink':
                _traverse(child)
            elif tag == 'oMath' and ns == M:
                try:
                    latex = omml_to_latex(child)
                    parts.append(f' ${latex}$ ')
                except Exception:
                    raw = ''.join(child.itertext()).strip()
                    if raw:
                        parts.append(f' {raw} ')
            elif tag == 'oMathPara' and ns == M:
                math_children = child.findall(f'{{{M}}}oMath')
                if math_children:
                    para_latex = []
                    for mc in math_children:
                        try:
                            para_latex.append(omml_to_latex(mc))
                        except Exception:
                            raw = ''.join(mc.itertext()).strip()
                            if raw:
                                para_latex.append(raw)
                    if para_latex:
                        parts.append(f"\n$$\n{' '.join(para_latex)}\n$$\n")
                else:
                    try:
                        latex = omml_to_latex(child)
                        parts.append(f'\n$$\n{latex}\n$$\n')
                    except Exception:
                        raw = ''.join(child.itertext()).strip()
                        if raw:
                            parts.append(f' {raw} ')
            elif tag == 'br':
                parts.append('\n')
            elif tag == 'tab':
                parts.append('\t')

    _traverse(p_elem)
    return _joined(parts)


def _baseline_mark(run_properties):
    """PowerPoint raises or lowers a run by `baseline` (thousandths of a percent of the font size): above 0 is superscript, below is subscript."""
    value = run_properties.get('baseline', '0') if run_properties is not None else '0'
    try:
        baseline = float(value[:-1]) if value.endswith('%') else int(value)  # Strict OOXML writes a percentage such as "30%"
    except ValueError:
        return None
    return '^' if baseline > 0 else '_' if baseline < 0 else None


def extract_pptx_paragraph_text(p_elem: Any) -> str:
    """Trích xuất văn bản có cấu trúc từ thẻ paragraph PowerPoint (<a:p>),
    tự động phát hiện và chuyển đổi các công thức toán OMML trong DrawingML (<a14:m>, <m:oMath>) sang LaTeX.
    """
    if p_elem is None:
        return ''
    parts = []

    for child in p_elem:
        qname = etree.QName(child)
        tag = qname.localname
        ns = qname.namespace

        if tag == 'r' and (ns == A_NS or 'drawingml' in str(ns)):
            t = child.find(f'{{{A_NS}}}t')
            text = t.text if t is not None and t.text else ''
            mark = _baseline_mark(child.find(f'{{{A_NS}}}rPr'))
            if mark:
                parts.append(_Script((mark, text)))
            elif text:
                parts.append(text)
        elif tag == 'br':
            parts.append('\n')
        elif tag in {'m', 'oMath'}:
            math_node = child if tag == 'oMath' else child.find(f'.//{{{M}}}oMath')
            if math_node is not None:
                try:
                    latex = omml_to_latex(math_node)
                    parts.append(f' ${latex}$ ')
                except Exception:
                    raw = ''.join(math_node.itertext()).strip()
                    if raw:
                        parts.append(f' {raw} ')
            else:
                math_para = child.find(f'.//{{{M}}}oMathPara')
                if math_para is not None:
                    try:
                        latex = omml_to_latex(math_para)
                        parts.append(f' $${latex}$$ ')
                    except Exception:
                        raw = ''.join(math_para.itertext()).strip()
                        if raw:
                            parts.append(f' {raw} ')

    return _joined(parts)
