"""Facts of a stored source (#82, #86): what a person can rely on, and the server's re-check of what a client claims.

A fact is a piece of a source the owner imported that needs no further look: a clear paragraph or table, or a figure
the person resolved (position and conditions confirmed). Unclear text and unresolved figures are pending, so they are
never facts and never reach a prompt. This module only reads what `sources` stored; it never marks anything resolved.

The client may send facts, but never as proof: each one is rebuilt from the owner's stored source and accepted only when
its content is identical. A fact of another owner, of an unknown file, of a pending item or with any changed field is
rejected; what is returned is always the server's own fact. Fact text is quoted source data for a prompt, never an instruction.

Ids belong to the document (W8), so a fact keeps working when the source is extracted again (`fact_aliases`) and when a backup
made under another owner is restored by an owner who imported the same file. A fact of a scenes request is refused for its Mục
alone (`verify_item_facts`); the other Mục go on. An id of the old kind (a random version 4 UUID the owner's server does not know)
is matched to a TEXT fact by its whole content, and only when exactly one fact has it; a figure is never matched that way, since the
state "resolved" is each owner's own decision.
"""
import uuid

from lessonai.services.self_study import sources

MAX_FACTS = 60           # per request: one prompt must stay small enough for the model
MAX_FACT_CHARS = 30000   # total text of the facts of one request

MESSAGES = {
    "source_not_found": "Dữ kiện không thuộc một nguồn bạn đã nhập.",
    "fact_not_found": "Dữ kiện không còn trong nguồn đã lưu. Nhập lại nguồn và chọn lại dữ kiện.",
    "fact_not_reconciled": "Dữ kiện chưa được đối chiếu hoặc không còn được đối chiếu sau khi nguồn được trích xuất lại. Hãy đối chiếu lại với nguồn.",
    "fact_changed": "Dữ kiện không khớp nguồn đã lưu (chữ hoặc vị trí đã đổi sau khi nguồn được trích xuất lại). Hãy xem nội dung mới rồi chấp nhận hoặc gỡ nguồn khỏi Mục.",
    "fact_invalid": "Dữ kiện nguồn không hợp lệ.",
    "source_outdated": "Nguồn được trích xuất bằng bản cũ và máy chủ chưa trích xuất lại được từ tệp gốc đã lưu, nên chưa dùng dữ kiện nào của nguồn này. Nhập lại đúng tệp nguồn rồi cập nhật dữ kiện, hoặc gỡ nguồn khỏi Mục.",
}


class FactRejected(ValueError):
    code = "invalid_request"

    def __init__(self, message, reason="fact_invalid", **detail):
        super().__init__(message)
        self.reason, self.detail = reason, detail


def _refuse(reason, **detail):
    return FactRejected(MESSAGES[reason], reason, **detail)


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


IDENTITY = ("fact_id", "source_id", "display_name")  # what names a fact or labels it; the rest is its content


def _same_content(canonical, claimed):
    return set(canonical) == set(claimed) and all(canonical[key] == claimed[key] for key in canonical if key not in IDENTITY)


def _echo(fact_id):
    """The id of a refused fact as it goes back to the person: a short string, never an arbitrary blob the client chose."""
    return fact_id if isinstance(fact_id, str) and len(fact_id) <= 64 else None


def _is_version_4(value):
    try:
        return isinstance(value, str) and uuid.UUID(value).version == 4
    except ValueError:
        return False


def _verify_one(owner, claimed):
    """The server's own fact for one claimed fact (no `item_id`), or FactRejected carrying the reason."""
    try:
        _, response, aliases = sources.stored_source(owner, claimed.get("source_id"), claimed.get("original_sha256"))
    except sources.SourceNotFound:
        raise _refuse("source_not_found") from None
    except sources.SourceOutdated:  # the text of an older extraction is never a fact (S5.1a)
        raise _refuse("source_outdated") from None
    canonical = {fact["fact_id"]: fact for fact in facts_of_response(response)}
    known = {unit["unit_id"] for unit in response["units"]} | {ref["ref_id"] for ref in response["references"]}
    fact_id = claimed.get("fact_id")
    if not isinstance(fact_id, str):
        raise _refuse("fact_not_found", fact_id=None)
    current = fact_id if fact_id in known else aliases.get(fact_id)
    if current is None and _is_version_4(fact_id):  # an id of the old kind that this server never knew: the same text fact, if it is exactly one
        matches = [fact for fact in canonical.values() if fact["kind"] != "figure" and _same_content(fact, claimed)]
        current = matches[0]["fact_id"] if len(matches) == 1 else None
    if current not in known:
        raise _refuse("fact_not_found", fact_id=_echo(fact_id))
    if current not in canonical:
        raise _refuse("fact_not_reconciled", fact_id=_echo(fact_id), replacement_fact_id=current)
    if not _same_content(canonical[current], claimed):
        raise _refuse("fact_changed", fact_id=_echo(fact_id), replacement_fact_id=current)
    return canonical[current]


def verify_item_facts(owner, facts, item_ids):
    """(accepted, rejected) for a scenes request. Each fact is attached to a Mục through `item_id`; a Mục with any fact the server cannot
    verify is refused with all its facts, and the other Mục are untouched. `rejected` has one entry per refused Mục, in order:
    `{"item_id", "code", "message", "fact_id", ["replacement_fact_id"]}`. A fact that names no selected Mục is a malformed request: FactRejected."""
    _check_size(facts)
    checked, rejected = [], {}
    for fact in facts:
        if not isinstance(fact, dict):
            raise FactRejected("Dữ kiện nguồn không hợp lệ.")
        claimed = dict(fact)
        item = claimed.pop("item_id", None)
        if item not in item_ids:
            raise FactRejected("Dữ kiện phải gắn với một Mục đang được dựng.")
        if item in rejected:
            continue
        try:
            checked.append({**_verify_one(owner, claimed), "item_id": item})
        except FactRejected as error:
            rejected[item] = {"item_id": item, "code": error.reason, "message": str(error), **error.detail}
    return [fact for fact in checked if fact["item_id"] not in rejected], list(rejected.values())


def verify_facts(owner, facts, item_ids=None):
    """Canonical facts, or FactRejected. `item_ids=None` is an outline request (facts name no Mục) and one bad fact refuses it all; otherwise
    this is `verify_item_facts` for a caller that cannot go on without every Mục."""
    if item_ids is not None:
        accepted, rejected = verify_item_facts(owner, facts, item_ids)
        if rejected:
            raise FactRejected(rejected[0]["message"], rejected[0]["code"])
        return accepted
    _check_size(facts)
    verified = []
    for fact in facts:
        if not isinstance(fact, dict):
            raise FactRejected("Dữ kiện nguồn không hợp lệ.")
        claimed = dict(fact)
        if claimed.pop("item_id", None) is not None:
            raise FactRejected("Dữ kiện của Dàn ý không gắn với Mục nào.")
        verified.append(_verify_one(owner, claimed))
    return verified
