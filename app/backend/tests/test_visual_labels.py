"""Labels of the figures a student reads: the exported Bảng biến thiên and the points of a graph (demo of 2026-12-25)."""
import pytest

from lessonai.services.visuals import workbench_visuals as wv


def _labels(expression):
    return wv._bbt_value_labels(wv.compute_verified_bbt({"expression": expression}))


def test_each_value_of_an_exported_table_is_written_once():
    labels, arrows = _labels("x^3 - 3*x")  # was drawn «2 2» and «−2−2», once per neighbouring interval
    assert [(item["column"], item["label"], item["side"]) for item in labels] == [(0, "-\\infty", 0), (1, "2", 0), (2, "−2", 0), (3, "+\\infty", 0)]
    assert arrows == [(0, 1), (1, 0), (0, 1)]


def test_a_pole_keeps_its_two_one_sided_limits():
    labels, arrows = _labels("(x^2 - x + 1)/(x - 1)")
    assert [(item["column"], item["label"], item["side"]) for item in labels] == [
        (0, "-\\infty", 0), (1, "−1", 0), (2, "-\\infty", -1), (2, "+\\infty", 1), (3, "3", 0), (4, "+\\infty", 0)]
    assert arrows == [(0, 1), (1, 0), (1, 0), (0, 1)]
    labels, arrows = _labels("(2*x + 1)/(x - 1)")
    assert [(item["column"], item["label"], item["side"]) for item in labels] == [(0, "2", 0), (1, "-\\infty", -1), (1, "+\\infty", 1), (2, "2", 0)]
    assert arrows == [(1, 0), (1, 0)]


def test_a_stationary_point_without_extremum_keeps_rising():
    labels, arrows = _labels("x^3")
    assert [item["level"] for item in labels] == [0, 0.5, 1]
    assert arrows == [(0, 0.5), (0.5, 1)]


@pytest.mark.parametrize("expression, expected", [
    ("x^3 - 3*x", ["(−√3; 0)", "(0; 0)", "(√3; 0)"]),
    ("x^2 - x - 1", ["(1/2 − √5/2; 0)", "(1/2 + √5/2; 0)", "(0; −1)"]),
])
def test_intercept_labels_are_plain_text(expression, expected):
    points = wv.compute_graph_special_points(expression)
    assert sorted(item["display"] for item in points["intercepts"]["items"]) == sorted(expected)


def test_extremum_and_asymptote_labels_are_plain_text():
    assert [item["display"] for item in wv.compute_graph_special_points("x^3 - 2*x")["extrema"]["items"]] == ["CĐ(−√6/3; 4√6/9)", "CT(√6/3; −4√6/9)"]
    assert [item["equation"] for item in wv.compute_graph_special_points("(x^2 + 1)/(2*x - 1)")["asymptotes"]["items"]] == ["x = 1/2", "y = x/2 + 1/4"]


def test_a_value_without_a_short_exact_form_says_it_is_rounded():
    import sympy as s
    assert wv.format_vn_plain(s.Integer(2) ** s.Rational(1, 3)) == "≈1,26"
    assert wv.format_vn_plain(3) == "3" and wv.format_vn_plain(s.Rational(-1, 2)) == "−1/2"


def test_exported_titles_and_labels_are_typeset_and_never_stop_an_export():
    assert wv._expression_title("x^3 - 3*x") == "$y = x^{3} - 3 x$"
    assert wv._expression_title("x +") == "y = x +"
    assert wv._bbt_label("-\\infty") == "-∞"
    assert wv._bbt_label("\\frac{\\sqrt{6}}{3}") == "$\\frac{\\sqrt{6}}{3}$"
    assert wv._mathtext("\\khongcolenhnay{x}", "x") == "x"
