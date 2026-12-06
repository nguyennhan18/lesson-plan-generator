"""Facts of a stored source (#82, #86): what a person can rely on, and the server's re-check of what a client claims.

A fact is a piece of a source the owner imported that needs no further look: a clear paragraph or table, or a figure
the person resolved (position and conditions confirmed). Unclear text and unresolved figures are pending, so they are
never facts and never reach a prompt. This module only reads what `sources` stored; it never marks anything resolved.

The client may send facts, but never as proof: `verify_facts` rebuilds each one from the owner's stored source and
accepts it only when it is identical. A fact of another owner, of an unknown file, of a pending item or with any
changed field is rejected. Fact text is quoted source data for a prompt, never an instruction.
"""
from lessonai.services.self_study import sources

MAX_FACTS = 60           # per request: one prompt must stay small enough for the model
MAX_FACT_CHARS = 30000   # total text of the facts of one request


class FactRejected(ValueError):
    code = "invalid_request"


def _locator(locator):
    if not locator:
        return None
    return {key: locator[key] for key in ("kind", "index", "snapshot_sha256") if locator.get(key) is not None}


def facts_of_response(response):
    """The canonical facts of one stored import response, in reading order (units first, then figures)."""
    source = response["source"]
    base = {"source_id": source["source_id"], "original_sha256": source["content_sha256"], "display_name": source["display_name"]}
    facts = []
    for unit in response["units"]:
        if unit["status"] != "clear":
            continue
        fact = {"fact_id": unit["unit_id"], **base, "kind": unit["kind"], "text": unit["text"], "locator": _locator(unit["locator"]), "status": "clear"}
        if unit["kind"] == "table":
            fact["rows"] = unit["rows"]
        facts.append(fact)
    for ref in response["references"]:
        if ref["status"] == "resolved" and ref["locator"] and ref["crop"]:
            facts.append({"fact_id": ref["ref_id"], **base, "kind": "figure", "figure_kind": ref["figure_kind"], "text": ref["nearby_text"] or "",
                          "locator": _locator(ref["locator"]), "status": "resolved"})
    return facts


def _check_size(facts):
    if len(facts) > MAX_FACTS:
        raise FactRejected(f"Dữ kiện nguồn vượt tối đa {MAX_FACTS} mục mỗi yêu cầu. Hãy chọn ít dữ kiện hơn.")
    if sum(len(fact["text"]) for fact in facts if isinstance(fact, dict) and isinstance(fact.get("text"), str)) > MAX_FACT_CHARS:
        raise FactRejected(f"Dữ kiện nguồn vượt tối đa {MAX_FACT_CHARS} ký tự mỗi yêu cầu. Hãy chọn ít dữ kiện hơn.")


def verify_facts(owner, facts, item_ids=None):
    """Canonical facts, or FactRejected. `item_ids=None` is an outline request (facts name no Mục); otherwise each fact
    is attached to exactly one of those Mục through `item_id`, which is the only key a fact may carry beyond its own."""
    _check_size(facts)
    stored, verified = {}, []
    for fact in facts:
        if not isinstance(fact, dict):
            raise FactRejected("Dữ kiện nguồn không hợp lệ.")
        claimed = dict(fact)
        item = claimed.pop("item_id", None)
        if item_ids is None and item is not None:
            raise FactRejected("Dữ kiện của Dàn ý không gắn với Mục nào.")
        if item_ids is not None and item not in item_ids:
            raise FactRejected("Dữ kiện phải gắn với một Mục đang được dựng.")
        source_id = claimed.get("source_id")
        if source_id not in stored:
            try:
                stored[source_id] = {f["fact_id"]: f for f in facts_of_response(sources.stored_response(owner, source_id))}
            except (sources.SourceNotFound, ValueError, TypeError, KeyError):
                raise FactRejected("Dữ kiện không thuộc một nguồn bạn đã nhập.") from None
        canonical = stored[source_id].get(claimed.get("fact_id"))
        if canonical is None or canonical != claimed:
            raise FactRejected("Dữ kiện không khớp nguồn đã lưu hoặc chưa được đối chiếu. Nhập lại nguồn và chọn lại dữ kiện.")
        verified.append(canonical if item_ids is None else {**canonical, "item_id": item})
    return verified
