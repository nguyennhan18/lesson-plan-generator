import asyncio

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile

from lessonai.core import recovery
from lessonai.parsers.source_extract import NoTextLayer, SourceUnreadable
from lessonai.schemas.self_study_sources import ImportResponse, ResolveRequest, SourceFigureRef
from lessonai.services.self_study import sources
from lessonai.services.uploads import MAX_FILE

router = APIRouter(prefix="/api/v1/self-study/sources", tags=["Self-study sources"])

STATUS = {"unsupported_source": 415, "source_unreadable": 422, "source_no_text_layer": 422, "not_found": 404,
          "source_identity_mismatch": 409, "source_position_unresolved": 422}


def _fail(error):
    return HTTPException(STATUS[error.code], detail={"code": error.code, "message": str(error) or "Không tìm thấy trong phạm vi của bạn."})


@router.post("", response_model=ImportResponse, status_code=201)
async def import_source(file: UploadFile = File(...), owner: str = Depends(recovery.require_durable_owner)):
    try:
        buffer = bytearray()
        while chunk := await file.read(65536):
            buffer.extend(chunk)
            if len(buffer) > MAX_FILE:
                raise HTTPException(413, detail={"code": "upload_limit", "message": "Tệp vượt giới hạn tải lên."})
        if not buffer:
            raise HTTPException(400, detail={"code": "empty_file", "message": "Tệp rỗng."})
        return await asyncio.to_thread(sources.import_source, owner, file.filename or "", bytes(buffer))
    except (sources.UnsupportedSource, SourceUnreadable, NoTextLayer) as error:
        raise _fail(error) from error
    finally:
        await file.close()


@router.get("/{source_id}/assets/{asset_id}")
def get_asset(source_id: str, asset_id: str, owner: str = Depends(recovery.require_durable_owner)):
    try:
        data, media_type = sources.read_asset(owner, source_id, asset_id)
    except (sources.SourceNotFound, ValueError) as error:
        raise _fail(sources.SourceNotFound()) from error
    return Response(content=data, media_type=media_type, headers={"Cache-Control": "private, max-age=3600"})


@router.post("/{source_id}/resolve", response_model=SourceFigureRef)
def resolve(source_id: str, body: ResolveRequest, owner: str = Depends(recovery.require_durable_owner)):
    try:
        return sources.resolve(owner, source_id, body)
    except (sources.SourceNotFound, sources.SourceIdentityMismatch, sources.PositionUnresolved) as error:
        raise _fail(error) from error
    except ValueError as error:
        raise _fail(sources.SourceNotFound()) from error
