"""Contract an LLM adapter satisfies (ADR 0015).

An adapter's job is narrow: given a route and a prompt, make the one network
call and return a parsed structured result. It must raise the underlying SDK
exception unchanged (never wrap or swallow it) so `llm/provider_errors.classify()`
can read the original exception's attributes (`.status_code`, `.code`, `.response`,
`__cause__`). Everything about *why a call failed and what to do next* — backoff,
switching routes, tracing, provenance — stays in `llm/gateway.py`/the dispatcher
that owns the retry loop and the deadline; an adapter never sleeps or retries.
"""
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class AdapterResult:
    result: Any      # the parsed Pydantic BaseModel instance
    raw_text: str     # the provider's raw text, for tracing/logging and re-parsing on failure
    usage_source: Any  # the SDK's own response object, passed to tracing.extract_usage_details
