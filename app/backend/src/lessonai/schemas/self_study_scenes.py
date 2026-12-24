"""Scene contract of the self-study lesson (T06 #68, docs/architecture/self-study-mvp-t03.md).

What the model may answer with. Unknown fields and unknown block kinds are rejected, so an answer that
asks for an image is invalid output. Visual kinds stay free text on purpose: the gate blocks an
unsupported kind on that one scene instead of discarding the whole answer.
"""
from typing import Annotated, ClassVar, Literal

from pydantic import BaseModel, ConfigDict, Field

from lessonai.schemas.math_spec_schema import MathFunction

STAGES = ("visual", "definition", "example", "practice", "application", "advanced")  # default learning order


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Narrated(Strict):
    """Lời giảng: what the teacher says while the learner looks at this block (shown under it in Learn). AI text with no
    source and no machine check, like a text block; optional so answers recorded before it stay valid."""
    narration: str | None = Field(default=None, min_length=1, max_length=800)


class TextBlock(Narrated):
    kind: Literal["text"]
    text: str = Field(min_length=1, max_length=4000)


class ClaimSpec(Strict):
    function: MathFunction
    kind: str = Field(min_length=1, max_length=50)
    expression: str = Field(min_length=1, max_length=500)


class FormulaBlock(Narrated):
    kind: Literal["formula"]
    latex: str = Field(min_length=1, max_length=1000)
    conditions: list[str] = Field(default_factory=list, max_length=8)
    claim: ClaimSpec | None = None


class ExampleBlock(Narrated):
    kind: Literal["worked_example"]
    problem: str = Field(min_length=1, max_length=2000)
    steps: list[str] = Field(min_length=1, max_length=12)


class TableBlock(Narrated):
    kind: Literal["table"]
    header: list[str] = Field(min_length=1, max_length=8)
    rows: list[list[str]] = Field(min_length=1, max_length=12)


class VisualSpec(Strict):
    kind: str = Field(min_length=1, max_length=40)
    data: dict = Field(default_factory=dict)


class VisualBlock(Narrated):
    kind: Literal["visual"]
    visual: VisualSpec


class OptionDraft(Strict):
    option_id: str = Field(min_length=1, max_length=40)
    text: str = Field(min_length=1, max_length=500)
    claim: ClaimSpec | None = None  # optional machine-checkable statement that this option is the answer


class QuestionDraft(Strict):
    question_kind: Literal["single_choice", "self_check"]
    prompt: str = Field(min_length=1, max_length=2000)
    conditions: list[str] = Field(default_factory=list, max_length=8)
    hints: list[str] = Field(default_factory=list, max_length=5)
    solution_steps: list[str] = Field(default_factory=list, max_length=12)
    options: list[OptionDraft] | None = None
    answer_option_id: str | None = None
    equivalent_of_index: int | None = Field(default=None, ge=0, le=11)  # block index of the earlier question this one re-tests


class QuestionBlock(Narrated):
    kind: Literal["question"]
    question: QuestionDraft


Block = Annotated[TextBlock | FormulaBlock | ExampleBlock | TableBlock | VisualBlock | QuestionBlock, Field(discriminator="kind")]


class SceneDraft(Strict):
    title: str = Field(min_length=1, max_length=200)
    stage: Literal["visual", "definition", "example", "practice", "application", "advanced"]
    blocks: list[Block] = Field(min_length=1, max_length=12)


class ScenesDraft(Strict):
    # Gemini refuses the nested array caps below and leaves visual.data empty under its older schema format
    # (measured 2026-12-23), so llm/adapters/gemini.py sends this contract as an uncapped JSON Schema.
    gemini_uncapped_json_schema: ClassVar[bool] = True
    scenes: list[SceneDraft] = Field(min_length=1, max_length=8)
