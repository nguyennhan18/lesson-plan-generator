"""Source import contract (T10.1 #77, docs/architecture/self-study-mvp-t03.md POST /sources, /resolve).

Additions to the T03 table, all optional or additive: `ref_id`, `candidates`, `reason`, `page_asset_id` on a reference,
and `units` / `warnings` on the import response (text, formulas and tables with a clear/unclear flag) so the scene
slice (#72) can verify what it uses. Nothing here ever says `resolved` on import: a person confirms position first.
"""
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

SourceFormat = Literal["docx", "pptx", "pdf_text"]
RefStatus = Literal["resolved", "needs_location_review", "needs_condition_review", "blocked"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Locator(Strict):
    kind: Literal["slide", "page"]
    index: int = Field(ge=1)
    snapshot_sha256: str | None = None  # DOCX: the rendered PDF the page number belongs to


class Region(Strict):
    x: float = Field(ge=0, le=1)  # normalized to the displayed page, origin top-left
    y: float = Field(ge=0, le=1)
    width: float = Field(gt=0, le=1)
    height: float = Field(gt=0, le=1)


class Candidate(Locator):
    """One place a figure may be (#72). The server made it: it names the region on the page of one render of one file.
    All extras are optional so a candidate stored before #72 (page only) still loads."""
    candidate_id: str | None = Field(default=None, max_length=64)  # stable for the same file, render and region
    original_sha256: str | None = Field(default=None, pattern=r"^[0-9a-f]{64}$")
    page_asset_id: str | None = None  # the page of this render, to show the region on
    box: Region | None = None


class Crop(Strict):
    asset_id: str
    x: float = Field(ge=0, le=1)  # normalized to the displayed page/slide, origin top-left
    y: float = Field(ge=0, le=1)
    width: float = Field(gt=0, le=1)
    height: float = Field(gt=0, le=1)


class RenderSnapshot(Strict):
    asset_id: str
    sha256: str
    renderer: str
    renderer_version: str


class Source(Strict):
    source_id: str
    content_sha256: str
    format: SourceFormat
    display_name: str
    original_asset_id: str
    render_snapshot: RenderSnapshot | None = None


class SourceFigureRef(Strict):
    ref_id: str
    source_id: str
    original_sha256: str
    figure_kind: Literal["raster", "vector_group"]
    locator: Locator | None = None
    candidates: list[Candidate] = Field(default_factory=list, max_length=50)  # several possible places: the person picks
    crop: Crop | None = None
    page_asset_id: str | None = None  # the page/slide as displayed, to open the source
    condition_locators: list[Locator] = Field(default_factory=list, max_length=20)
    status: RefStatus
    reason: str | None = None
    nearby_text: str | None = None  # text of the paragraph or slide the figure sits in, to find it again


class Unit(Strict):
    unit_id: str
    kind: Literal["paragraph", "table"]
    text: str
    rows: list[list[str]] | None = None
    locator: Locator | None = None
    status: Literal["clear", "unclear"]
    reason: str | None = None


class ImportResponse(Strict):
    source: Source
    references: list[SourceFigureRef]
    units: list[Unit]
    warnings: list[str] = Field(default_factory=list)


class ResolveRequest(Strict):
    request_id: str = Field(min_length=1, max_length=100)
    original_sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    reference: SourceFigureRef
    candidate_id: str | None = Field(default=None, max_length=64)  # a place the server offered; its region and crop are the server's, never the client's
    conditions_confirmed: bool = False  # the person states every condition the figure needs is in the crop or linked
