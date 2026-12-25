import asyncio
import base64
import io
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from backend import config, ai
from backend.main import app
from backend.schemas import CropIntent, Diagnosis

client = TestClient(app)

def test_shell_and_knowledge():
    assert client.get('/').status_code == 200
    assert client.get('/sw.js').status_code == 200
    data = client.get('/api/knowledge').json()
    assert data['centres'] and all(c['source'].startswith('https://') for c in data['centres'])

def test_sync_isolated_idempotent_and_deletion(tmp_path, monkeypatch):
    monkeypatch.setattr(config, 'DB_PATH', tmp_path / 'records.sqlite3')
    one = {'Authorization': 'Bearer ' + 'a' * 64}
    two = {'Authorization': 'Bearer ' + 'b' * 64}
    record = {'id':'crop-1','kind':'crop','revision':1,'data':{'crop':'Potato'}}
    def send(records, headers=one):
        return client.post('/api/sync', json={'records': records}, headers=headers)
    assert send([record]).status_code == 200
    assert len(send([record]).json()['records']) == 1
    assert send([], two).json()['records'] == []
    newer = {**record,'revision':2,'data':{'crop':'Wheat'}}
    assert send([newer]).json()['records'][0]['data']['crop'] == 'Wheat'
    assert send([record]).json()['records'][0]['data']['crop'] == 'Wheat'
    assert send([{**newer,'revision':3,'deleted':True}]).json()['records'][0]['deleted']
    assert client.delete('/api/records', headers=one).status_code == 200
    assert send([]).json()['records'] == []
    assert send([], {}).status_code == 401

def test_unconfigured_ai_and_invalid_photo(monkeypatch):
    monkeypatch.delenv('GEMINI_API_KEY', raising=False)
    assert client.post('/api/chat',json={'messages':[{'role':'user','text':'Help'}]}).status_code == 503
    assert client.post('/api/diagnose',json={'image':'data:image/jpeg;base64,'+'a'*40}).status_code == 422
    buffer=io.BytesIO(); Image.new('RGB',(200,200)).save(buffer,format='PNG')
    photo='data:image/png;base64,'+base64.b64encode(buffer.getvalue()).decode()
    assert client.post('/api/diagnose',json={'image':photo}).status_code == 503

def test_gemini_error_messages_do_not_expose_provider_details():
    for code, message, expected_status, expected_text in (
        (400, 'API key not valid', 502, 'rejected the API key'),
        (401, 'Unauthenticated', 502, 'rejected the API key'),
        (403, 'Permission denied', 502, 'access denied'),
        (404, 'Model not found', 502, 'model is unavailable'),
        (429, 'Resource exhausted', 429, 'quota or rate limit'),
        (503, 'Unavailable', 503, 'temporarily unavailable'),
        (504, 'Timeout', 504, 'timed out'),
        (500, 'Internal failure', 502, 'API request failed'),
    ):
        error=ai.gemini_api_error(SimpleNamespace(code=code, message=f'{message} secret-marker'))
        assert error.status_code == expected_status
        assert expected_text in error.detail
        assert 'secret-marker' not in error.detail

def test_gemini_client_uses_backend_configuration(monkeypatch):
    genai=pytest.importorskip('google.genai')
    monkeypatch.setenv('GEMINI_API_KEY', ' test-only-key ')
    monkeypatch.setenv('GEMINI_MODEL', 'test-model')
    sdk_client=MagicMock()
    sdk_instance=sdk_client.return_value.__enter__.return_value.aio.__aenter__.return_value
    sdk_instance.models.generate_content=AsyncMock(return_value=SimpleNamespace(text='{"crop":"Potato","field":"","sowing_date":""}'))
    monkeypatch.setattr(genai, 'Client', sdk_client)
    result=asyncio.run(ai.generate(CropIntent, 'Test request'))
    assert result.crop == 'Potato'
    assert sdk_client.call_args.kwargs['api_key'] == 'test-only-key'
    assert sdk_client.call_args.kwargs['vertexai'] is False
    assert sdk_instance.models.generate_content.call_args.kwargs['model'] == 'test-model'
    assert sdk_client.call_args.kwargs['http_options'].retry_options.attempts == 1
    assert sdk_instance.models.generate_content.call_args.kwargs['config'].automatic_function_calling.disable is True

def test_crop_doctor_recovers_from_missing_models(monkeypatch):
    genai=pytest.importorskip('google.genai')
    from google.genai import errors
    monkeypatch.setenv('GEMINI_API_KEY', 'test-only-key')
    monkeypatch.setenv('GEMINI_MODEL', 'retired-model')
    sdk_client=MagicMock()
    sdk_instance=sdk_client.return_value.__enter__.return_value.aio.__aenter__.return_value
    model_missing=errors.ClientError(404, {'error':{'message':'Model not found','status':'NOT_FOUND'}})
    result=Diagnosis(crop='Unknown',possible_problem='Unknown',problem_type='Unknown',symptoms_detected=[],severity='Unknown',confidence='Low',image_quality='Unsuitable',inconclusive=True,next_steps=[],treatment_ids=[])
    sdk_instance.models.generate_content=AsyncMock(side_effect=[model_missing, model_missing, SimpleNamespace(text=result.model_dump_json())])
    listed_models=[
        SimpleNamespace(name='models/gemini-3.1-flash-lite', supported_actions=['generateContent']),
        SimpleNamespace(name='models/gemini-3.5-flash-image', supported_actions=['generateContent']),
        SimpleNamespace(name='models/gemini-3.7-flash', supported_actions=['generateContent']),
        SimpleNamespace(name='models/gemini-4.1-flash-lite', supported_actions=['embedContent']),
    ]
    async def model_pager():
        for model in listed_models:
            yield model
    sdk_instance.models.list=AsyncMock(return_value=model_pager())
    monkeypatch.setattr(genai, 'Client', sdk_client)
    buffer=io.BytesIO(); Image.new('RGB',(200,200)).save(buffer,format='PNG')
    photo='data:image/png;base64,'+base64.b64encode(buffer.getvalue()).decode()
    response=client.post('/api/diagnose',json={'image':photo})
    assert response.status_code==200
    assert response.json()['inconclusive'] is True
    assert [call.kwargs['model'] for call in sdk_instance.models.generate_content.call_args_list] == [
        'retired-model', ai.DEFAULT_GEMINI_MODEL, 'gemini-3.1-flash-lite']
    uploaded = sdk_instance.models.generate_content.call_args.kwargs['contents'][1].inline_data
    assert uploaded.mime_type == 'image/png'
    assert uploaded.data == buffer.getvalue()

def test_model_fallback_does_not_retry_quota_errors(monkeypatch):
    pytest.importorskip('google.genai')
    from google.genai import errors
    monkeypatch.setenv('GEMINI_MODEL', 'gemini-3.1-flash-lite')
    sdk_instance=MagicMock()
    sdk_instance.models.generate_content=AsyncMock(side_effect=errors.ClientError(429, {'error':{'message':'Quota exhausted'}}))
    with pytest.raises(errors.APIError):
        asyncio.run(ai.generate_with_model_fallback(sdk_instance, errors, 'test', {}))
    sdk_instance.models.list.assert_not_called()
    sdk_instance.models.generate_content.assert_called_once()


def test_diagnosis_deadline_cancels_hanging_gemini_request(monkeypatch, caplog):
    genai = pytest.importorskip('google.genai')
    monkeypatch.setenv('GEMINI_API_KEY', 'secret-test-key')
    monkeypatch.setattr(ai, 'GEMINI_TOTAL_TIMEOUT_SECONDS', 0.05)
    cancelled = False

    async def hang(**kwargs):
        nonlocal cancelled
        try:
            await asyncio.sleep(10)
        finally:
            cancelled = True

    sdk_client = MagicMock()
    sdk_instance = sdk_client.return_value.__enter__.return_value.aio.__aenter__.return_value
    sdk_instance.models.generate_content = AsyncMock(side_effect=hang)
    monkeypatch.setattr(genai, 'Client', sdk_client)
    buffer = io.BytesIO()
    Image.new('RGB', (200, 200)).save(buffer, format='PNG')
    photo = 'data:image/png;base64,' + base64.b64encode(buffer.getvalue()).decode()
    with caplog.at_level('INFO', logger='uvicorn.error'):
        response = client.post('/api/diagnose', json={'image': photo, 'context': 'secret-context'})
    assert response.status_code == 504
    assert 'Gemini timed out' in response.json()['detail']
    assert cancelled
    sdk_instance.models.generate_content.assert_awaited_once()
    assert all(stage in caplog.text for stage in ('request_received', 'image_validated', 'client_ready', 'model_request', 'timeout', 'request_failed'))
    assert all(secret not in caplog.text for secret in ('secret-test-key', 'secret-context', photo))


@pytest.mark.parametrize('provider_error, expected_status, expected_message', [
    (httpx.ConnectError('private network detail'), 502, 'Cannot connect to Gemini'),
    (httpx.ReadTimeout('private timeout detail'), 504, 'Gemini timed out'),
])
def test_diagnosis_transport_errors_are_returned_to_frontend(monkeypatch, provider_error, expected_status, expected_message):
    genai = pytest.importorskip('google.genai')
    monkeypatch.setenv('GEMINI_API_KEY', 'secret-test-key')
    sdk_client = MagicMock()
    sdk_instance = sdk_client.return_value.__enter__.return_value.aio.__aenter__.return_value
    sdk_instance.models.generate_content = AsyncMock(side_effect=provider_error)
    monkeypatch.setattr(genai, 'Client', sdk_client)
    buffer = io.BytesIO()
    Image.new('RGB', (200, 200)).save(buffer, format='PNG')
    photo = 'data:image/png;base64,' + base64.b64encode(buffer.getvalue()).decode()
    response = client.post('/api/diagnose', json={'image': photo})
    assert response.status_code == expected_status
    assert expected_message in response.json()['detail']
    assert 'private' not in response.json()['detail']


def test_invalid_diagnosis_body_does_not_echo_upload():
    image = 'sensitive-image-value'
    response = client.post('/api/diagnose', json={'image': image, 'language': 'invalid-language'})
    assert response.status_code == 422
    assert image not in response.text

def test_structured_response_and_reference_filter():
    result=Diagnosis(crop='Potato',possible_problem='Unknown',problem_type='Unknown',symptoms_detected=[],severity='High',confidence='High',image_quality='Poor',inconclusive=False,next_steps=[],treatment_ids=['blight-dry'])
    report=ai.build_report(result)
    assert report['inconclusive'] and report['severity']=='Unknown' and report['confidence']=='Low'
    assert report['expert_verification_required'] and report['disclaimer']==config.DISCLAIMER
    assert [a['id'] for a in report['recommended_actions']]==['scout']
    assert [r['id'] for r in ai.verified_actions(['fabricated'])] == ['scout']
    assert 'verified local adviser' in ai.safe_text('Use 20 ml')

def test_validation():
    assert client.get('/api/weather?lat=100&lon=100').status_code == 422
    assert client.post('/api/chat',json={'messages':[]}).status_code == 422

def test_weather_provider_mapping(monkeypatch):
    import importlib
    weather_module=importlib.import_module('backend.weather')
    import httpx
    original=httpx.Client
    def handler(request):
        if request.url.path.endswith('/search'):
            return httpx.Response(200,json={'results':[{'name':'Jaipur','admin1':'Rajasthan','country_code':'IN','latitude':26.9,'longitude':75.8}]})
        return httpx.Response(200,json={'current':{'temperature_2m':36,'relative_humidity_2m':85,'precipitation':0},'daily':{'time':['2026-12-17'],'temperature_2m_max':[36],'temperature_2m_min':[20],'precipitation_sum':[2],'precipitation_probability_max':[70]}})
    monkeypatch.setattr(weather_module.httpx,'Client',lambda **kwargs:original(transport=httpx.MockTransport(handler),**kwargs))
    report=weather_module.weather(None,None,'Jaipur')
    assert report['place']=='Jaipur, Rajasthan'
    assert len(report['suggestions'])==4 and report['updated_at']
