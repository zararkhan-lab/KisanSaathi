# KisanSaathi

Your Intelligent Farming Companion — a mobile-first farming assistant and Android-installable Progressive Web App (PWA) with a FastAPI backend.

## Start the application

Prerequisites: Python 3.11+, a modern browser, and internet access for installing dependencies. In PowerShell, from the project folder:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

Open [KisanSaathi](http://127.0.0.1:8000/) or [API documentation](http://127.0.0.1:8000/docs). FastAPI serves the frontend, so a separate Node development server is unnecessary. For local Android testing serve the project using HTTPS and open its URL in Chrome to install it. The service worker requires a secure context (localhost is also supported). Initial loading requires access to the server.

### Gemini setup

Create an API key in [Google AI Studio](https://aistudio.google.com/app/apikey). Put the key in `.env` and restart FastAPI. Keep `.env` private. The Gemini SDK is loaded only by the backend.

The backend locates `.env` relative to the project directory. Run the server with the Python interpreter that has both `python-dotenv` and `google-genai` installed. To verify that the key was loaded, visit [the backend health endpoint](http://127.0.0.1:8000/api/health) and check that `gemini_configured` is `true`. No credentials are returned by this endpoint.

Crop Doctor sends a JSON image request to `POST /api/diagnose`. The backend logs image validation, Gemini initialization, model attempts, response validation and the final HTTP status with a request ID and elapsed time. Gemini requests have a 75-second transport timeout, a 90-second overall deadline and a single SDK attempt per model. The browser waits up to 120 seconds for AI requests, allowing backend error messages to reach the UI. Restart the backend and refresh the browser after updating the app so the service worker can load the new frontend files.

| Environment variable | Purpose |
|---|---|
| `GEMINI_API_KEY` | Required for chat, crop photo diagnosis and description extraction |
| `GEMINI_MODEL` | Configurable model, default `gemini-flash-lite-latest`. If the model is unavailable, the backend queries the models accessible to the API key and tries compatible Flash-Lite or Flash models, preferring stable versions. |
| `DATABASE_PATH` | Server SQLite path, default `data/kisansaathi.sqlite3` |
| `WEATHER_API_URL` | Open-Meteo forecast endpoint |
| `WEATHER_GEOCODING_URL` | Open-Meteo location search endpoint |

## Farmer journey

1. Set language and save your farmer profile under Settings.
2. Register a crop under My Crops. Enter a field name and sowing date, or extract crop details from a description using configured Gemini.
3. Review its indicative lifecycle, record the observed stage, and record crop activities. Daily inspection reminders are generated locally.
4. In Crop Doctor choose a photo and consent to online analysis. The validated Gemini report contains symptoms, uncertainty, approximate severity, source-linked guidance and the requested disclaimer. Listen using the browser speech engine.
5. Review Farm History, or use Soil Health, Weather, the Rajasthan guide and verified KVK contacts.
6. To enable cross-device server sync, turn it on in Settings. Keep the private recovery key securely. Restoring it on a different device syncs records with the same server. To use offline, load the app once online, then use its cached shell, records and references.

## Architecture

```text
KisanSaathi/
├── backend/
│   ├── main.py            API routes and static frontend
│   ├── ai.py              Gemini service and verified-reference selection
│   ├── schemas.py         Pydantic input and output validation
│   ├── weather.py         Open-Meteo service
│   ├── store.py           Private-token SQLite sync
│   └── config.py          Environment configuration
├── frontend/
│   ├── index.html         Application shell
│   ├── app.js             Navigation and application actions
│   ├── views.js           Reusable UI and views
│   ├── store.js           Local records, reminders, photo storage and sync
│   ├── i18n.js            Core translated UI labels
│   ├── knowledge.json     Sourced agricultural references and KVK directory
│   ├── offline-model.js   Optional ONNX Runtime Web integration
│   ├── styles.css         Responsive design tokens and visual components
│   ├── sw.js              Offline application cache
│   └── manifest.webmanifest
├── tests/
├── .env.example
├── requirements.txt
└── README.md
```

## Feature status and external dependencies

| Feature | Status |
|---|---|
| Offline crop profiles, history, crop calendar, reminders and guide | Implemented using browser storage and service worker |
| Multilingual assistant, image analysis, uncertainty and severity | Gemini API integration implemented. Live requests need a valid SDK installation, model and key. AI visual severity is approximate. |
| Hindi/English/Marwari | Core navigation and offline tips translated. Full interface and professional Marwari localization remain future work. Browser speech/voice quality varies. |
| Treatment guidance | Initial four-entry source-linked reference set, without chemical dosing. Expand and locally review the knowledge base with agricultural experts. |
| Location/weather | Manual town search and optional device geolocation. Live requests need access to Open-Meteo. Cached weather is timestamped. |
| Soil health | Measured profile storage and basic pH interpretation. Use lab recommendations for amendments and fertiliser calculations. |
| Regional guidance | Initial Rajasthan and pearl millet references; further district/crop coverage needs verified data. |
| Nearby KVK and alternative support | Four published Rajasthan KVKs, searchable by district/state, with call/email/map actions. District matching is approximate and distance ranking requires verified coordinates. |
| Expert consultation | Local request draft, photo attachment and email workflow. No actual expert messaging or response service is connected. |
| Synchronization | Optional private-token SQLite server sync, revision-based idempotence, tombstones and retry. Deploy the backend on an HTTPS server for remote/cloud sync. |
| Offline model | Integration foundation in `offline-model.js`; no validated compatible model or runtime has been supplied. Crop diagnosis reports unavailable offline until configured. |
| Notifications | Local reminder dates, completion, editing, snooze and disabling. Browser notification permission and an open app are required for delivery. Native/background notification scheduling requires a mobile wrapper. |
| Lifecycle | Daily crop observation reminders, indicative sourced example calendar for potatoes; other crops support manually recorded field stages. No fixed irrigation or pesticide schedule. |
| Data privacy | Local private device storage, consent for image submission, opt-in record sync, per-token record isolation and record deletion. For production use HTTPS, rate limits, account/access management, encrypted backups and secure hosting. |

This pilot uses Georgia as the reliable serif fallback, with Anthropic Serif and Source Serif 4 preferred when legally installed. The offline model must be supplied with a validated NCHW float32 RGB classifier, calibrated output, runtime and manifest. The model manifest must be cached at `/models/manifest.json`, with `validated`, `calibrated`, `runtime`, `model`, `input`, `output`, `size`, `mean`, `std`, `threshold` and `labels` (entries containing `crop` and `problem`). The actual model and runtime must be precached and tested before enabling inference. No model or model predictions are included.

## Checks

```powershell
python -m pytest tests/test_backend.py -q
node --test tests/frontend.test.mjs
```

The backend tests use FastAPI's in-process client and a temporary database. The frontend tests cover local persistence, lifecycle, reminders and rendering each view. Gemini and live weather require credentials/network access, respectively.

## References

- [Google Gemini structured output](https://ai.google.dev/gemini-api/docs/structured-output) and [image understanding](https://ai.google.dev/gemini-api/docs/image-understanding)
- [Open-Meteo forecast](https://open-meteo.com/en/docs)
- [SKNAU official contacts](https://www.sknau.ac.in/office) and [ICAR Rajasthan contingency preparedness](https://icar.gov.in/en/state-level-interface-meeting-agricultural-contingency-preparedness-rajasthan-2022-organized)
- [Government of India Soil Health Card](https://soilhealth.dac.gov.in/files/FAQ_Final_English.pdf) and [FAO crop water needs](https://www.fao.org/4/s2022e/s2022e07.htm)
- [University of Minnesota Extension early blight guidance](https://extension.umn.edu/agriculture/specialty-crops/vegetable-farming/disease-management/early-blight-in-tomato-and-potato)
