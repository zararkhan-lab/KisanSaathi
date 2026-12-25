import hashlib
import json
import sqlite3
from contextlib import closing
from . import config
from .schemas import Record

def connect():
    config.DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(config.DB_PATH, timeout=15)
    db.execute('''CREATE TABLE IF NOT EXISTS records (
        owner TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL,
        revision INTEGER NOT NULL, deleted INTEGER NOT NULL, data TEXT NOT NULL,
        PRIMARY KEY(owner, id))''')
    return db

def owner_for(token):
    return hashlib.sha256(token.encode()).hexdigest()

def sync(owner: str, records: list[Record]):
    with closing(connect()) as db, db:
        for record in records:
            payload = json.dumps(record.data if not record.deleted else {}, ensure_ascii=False)
            if len(payload.encode()) > 100_000:
                raise ValueError('Record exceeds the sync size limit')
            db.execute('''INSERT INTO records VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(owner, id) DO UPDATE SET kind=excluded.kind,
                revision=excluded.revision, deleted=excluded.deleted, data=excluded.data
                WHERE excluded.revision > records.revision''',
                (owner, record.id, record.kind, record.revision, record.deleted, payload))
        return [dict(id=r[0], kind=r[1], revision=r[2], deleted=bool(r[3]), data=json.loads(r[4]))
                for r in db.execute('SELECT id,kind,revision,deleted,data FROM records WHERE owner=?', (owner,))]

def erase(owner):
    with closing(connect()) as db, db:
        db.execute('DELETE FROM records WHERE owner=?', (owner,))
