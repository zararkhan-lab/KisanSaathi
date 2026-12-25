from typing import Literal
from pydantic import BaseModel, Field

Language = Literal['en', 'hi', 'raj']

class DiagnosisRequest(BaseModel):
    image: str = Field(min_length=20, max_length=12_000_000)
    language: Language = 'en'
    context: str = Field(default='', max_length=1200)

class Diagnosis(BaseModel):
    crop: str = Field(min_length=1, max_length=120)
    possible_problem: str = Field(min_length=1, max_length=200)
    problem_type: Literal['Disease', 'Pest', 'Nutrient deficiency', 'Other', 'Unknown']
    symptoms_detected: list[str] = Field(max_length=10)
    severity: Literal['Low', 'Moderate', 'High', 'Critical', 'Unknown']
    confidence: Literal['Low', 'Medium', 'High']
    image_quality: Literal['Clear', 'Poor', 'Unsuitable']
    inconclusive: bool
    next_steps: list[str] = Field(max_length=6)
    treatment_ids: list[str] = Field(max_length=5)

class Message(BaseModel):
    role: Literal['user', 'assistant']
    text: str = Field(min_length=1, max_length=4000)

class ChatRequest(BaseModel):
    messages: list[Message] = Field(min_length=1, max_length=16)
    language: Language = 'en'
    context: str = Field(default='', max_length=1200)

class AssistantResponse(BaseModel):
    answer: str = Field(min_length=1, max_length=4000)
    treatment_ids: list[str] = Field(max_length=5)

class CropIntentRequest(BaseModel):
    description: str = Field(min_length=2, max_length=1000)
    today: str = Field(pattern=r'^\d{4}-\d{2}-\d{2}$')
    language: Language = 'en'

class CropIntent(BaseModel):
    crop: str = Field(max_length=100)
    sowing_date: str = Field(max_length=10)
    field: str = Field(max_length=100)

class Record(BaseModel):
    id: str = Field(pattern=r'^[a-zA-Z0-9_-]{1,80}$')
    kind: Literal['profile', 'crop', 'activity', 'diagnosis', 'reminder', 'soil', 'consultation']
    revision: int = Field(ge=1, le=9_000_000_000_000_000)
    deleted: bool = False
    data: dict = Field(default_factory=dict)

class SyncRequest(BaseModel):
    records: list[Record] = Field(max_length=100)
