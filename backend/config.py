import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
try:
    from dotenv import load_dotenv
except ImportError:
    DOTENV_AVAILABLE = False
else:
    DOTENV_AVAILABLE = True
    load_dotenv(dotenv_path=ROOT / '.env', encoding='utf-8-sig', override=False)

DISCLAIMER = 'This is an AI generated response and should be verified before applying'
LANGUAGES = {'en': 'English', 'hi': 'Hindi', 'raj': 'Rajasthani/Marwari'}
DB_PATH = ROOT / os.getenv('DATABASE_PATH', 'data/kisansaathi.sqlite3')
