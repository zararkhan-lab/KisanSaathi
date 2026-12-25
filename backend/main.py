import logging
import re
import time
from uuid import uuid4
from fastapi import FastAPI, Header, HTTPException, Query, Request
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from .config import ROOT
from .schemas import DiagnosisRequest, ChatRequest, CropIntentRequest, SyncRequest
from . import ai, store
from .weather import weather

app = FastAPI(title='KisanSaathi', version='1.0.0')
logger = logging.getLogger('uvicorn.error')


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    if request.url.path == '/api/diagnose':
        # The default validation response can contain the uploaded image or context.
        logger.warning('diagnosis stage=request_validation_failed errors=%d', len(exc.errors()))
        return JSONResponse(status_code=422, content={'detail': 'Invalid crop diagnosis request. Choose a valid crop photo under 8 MB and enter at most 1,200 characters of context.'})
    return await request_validation_exception_handler(request, exc)

def owner(authorization):
    if not authorization or not re.fullmatch(r'Bearer [a-f0-9]{64}', authorization):
        raise HTTPException(401, 'A valid private device token is required.')
    return store.owner_for(authorization[7:])

@app.get('/api/health')
def health():
    return {'ok': True, 'gemini_configured': ai.provider_ready()}

@app.post('/api/diagnose')
async def diagnosis(request: DiagnosisRequest):
    request_id = uuid4().hex[:12]
    started = time.monotonic()
    logger.info('diagnosis id=%s stage=request_received', request_id)
    try:
        report = await ai.diagnose(request, request_id)
    except HTTPException as exc:
        logger.warning('diagnosis id=%s stage=request_failed status=%d elapsed_ms=%d', request_id, exc.status_code, (time.monotonic()-started)*1000)
        raise
    except Exception as exc:
        logger.error('diagnosis id=%s stage=request_failed status=500 type=%s elapsed_ms=%d', request_id, type(exc).__name__, (time.monotonic()-started)*1000)
        raise HTTPException(500, 'Crop analysis encountered an internal backend error. Check the backend terminal and try again.') from None
    logger.info('diagnosis id=%s stage=request_complete status=200 elapsed_ms=%d', request_id, (time.monotonic()-started)*1000)
    return report

@app.post('/api/chat')
async def assistant(request: ChatRequest):
    if request.messages[-1].role != 'user':
        raise HTTPException(422, 'The last message must come from the farmer.')
    return await ai.chat(request)

@app.post('/api/crop-intent')
async def parse_crop(request: CropIntentRequest):
    try:
        return await ai.crop_intent(request)
    except ValueError:
        raise HTTPException(422, 'Invalid current date.')

@app.get('/api/weather')
def forecast(lat: float | None = Query(None, ge=-90, le=90), lon: float | None = Query(None, ge=-180, le=180), place: str = Query('', max_length=100)):
    return weather(lat, lon, place)

@app.get('/api/knowledge')
def knowledge():
    return ai.knowledge()

@app.post('/api/sync')
def sync(request: SyncRequest, authorization: str | None = Header(None)):
    try:
        return {'records': store.sync(owner(authorization), request.records)}
    except ValueError as exc:
        raise HTTPException(422, str(exc))

@app.delete('/api/records')
def delete(authorization: str | None = Header(None)):
    store.erase(owner(authorization))
    return {'deleted': True}

app.mount('/', StaticFiles(directory=ROOT / 'frontend', html=True), name='frontend')
