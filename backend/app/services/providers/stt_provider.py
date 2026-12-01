from abc import ABC, abstractmethod
from typing import Any, Dict, List, Optional
import httpx

from app.core.config import settings


class BaseSTTProvider(ABC):
    name: str = "base"
    is_demo: bool = False

    @abstractmethod
    async def transcribe_chunk(
        self,
        audio_bytes: bytes,
        language: str = "en",
        mime_type: str = "audio/webm",
        chunk_index: int = 0,
    ) -> Optional[Dict[str, Any]]:
        """Process an audio chunk and return transcript event or None."""


class DeepgramSTTProvider(BaseSTTProvider):
    name = "deepgram"
    is_demo = False

    async def transcribe_chunk(
        self,
        audio_bytes: bytes,
        language: str = "en",
        mime_type: str = "audio/webm",
        chunk_index: int = 0,
    ) -> Optional[Dict[str, Any]]:
        if not audio_bytes or len(audio_bytes) < 512:
            return None

        dg_lang = "hi" if language in ("hi", "hinglish") else ("multi" if language == "auto" else language)
        params = {
            "model": "nova-2",
            "diarize": "true",
            "punctuate": "true",
            "smart_format": "true",
            "language": dg_lang,
        }
        headers = {
            "Authorization": f"Token {settings.DEEPGRAM_API_KEY}",
            "Content-Type": mime_type or "audio/webm",
        }
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                "https://api.deepgram.com/v1/listen",
                params=params,
                headers=headers,
                content=audio_bytes,
            )
            resp.raise_for_status()
            data = resp.json()

        channel = (data.get("results", {}).get("channels") or [{}])[0]
        alt = (channel.get("alternatives") or [{}])[0]
        transcript = (alt.get("transcript") or "").strip()
        if not transcript:
            return None

        words = alt.get("words") or []
        turns: List[Dict[str, Any]] = []
        if words and any("speaker" in w for w in words):
            curr_sp = int(words[0].get("speaker", 0))
            curr_words: List[str] = []
            for w in words:
                sp = int(w.get("speaker", curr_sp))
                tok = (w.get("punctuated_word") or w.get("word") or "").strip()
                if not tok:
                    continue
                if sp != curr_sp and curr_words:
                    turns.append({
                        "speaker_label": f"Speaker {curr_sp + 1}",
                        "text": " ".join(curr_words),
                    })
                    curr_words = []
                    curr_sp = sp
                curr_words.append(tok)
            if curr_words:
                turns.append({
                    "speaker_label": f"Speaker {curr_sp + 1}",
                    "text": " ".join(curr_words),
                })

        speaker_num = words[0].get("speaker", 0) + 1 if words and "speaker" in words[0] else 1
        return {
            "speaker_label": f"Speaker {speaker_num}",
            "text": transcript,
            "turns": turns if turns else [{"speaker_label": f"Speaker {speaker_num}", "text": transcript}],
            "is_final": True,
            "confidence": float(alt.get("confidence", 0.92)),
            "language": language,
            "provider": self.name,
            "is_demo": False,
        }


class AzureSpeechSTTProvider(BaseSTTProvider):
    name = "azure"
    is_demo = False

    async def transcribe_chunk(
        self,
        audio_bytes: bytes,
        language: str = "en",
        mime_type: str = "audio/webm",
        chunk_index: int = 0,
    ) -> Optional[Dict[str, Any]]:
        if not audio_bytes or len(audio_bytes) < 512:
            return None

        locale_map = {"en": "en-US", "hi": "hi-IN", "hinglish": "en-IN", "auto": "en-US"}
        locale = locale_map.get(language, "en-US")
        url = (
            f"https://{settings.AZURE_SPEECH_REGION}.stt.speech.microsoft.com/"
            f"speech/recognition/conversation/cognitiveservices/v1?language={locale}"
        )
        headers = {
            "Ocp-Apim-Subscription-Key": settings.AZURE_SPEECH_KEY,
            "Content-Type": "audio/wav; codecs=audio/pcm; samplerate=16000",
        }
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(url, headers=headers, content=audio_bytes)
            resp.raise_for_status()
            data = resp.json()

        text = (data.get("DisplayText") or "").strip()
        if not text:
            return None
        return {
            "speaker_label": "Speaker 1",
            "text": text,
            "is_final": True,
            "confidence": 0.9,
            "language": language,
            "provider": self.name,
            "is_demo": False,
        }


class DemoSTTProvider(BaseSTTProvider):
    """
    Clearly labeled Demo Mode STT provider.
    Never pretends simulated transcripts are real live speech recognition.
    """

    name = "demo-simulation"
    is_demo = True

    SAMPLE_SCRIPTS: Dict[str, List[Dict[str, str]]] = {
        "meeting1": [
            {"speaker": "Speaker 1", "text": "Welcome everyone to the Sprint 1 Kickoff. Let's finalize the core launch timeline and budget."},
            {"speaker": "Speaker 2", "text": "Our frontend architecture is ready. I will complete the frontend login page and studio UI by December 5."},
            {"speaker": "Speaker 1", "text": "Great, Rahul. Let's officially approve the project deadline as December 10."},
            {"speaker": "Speaker 1", "text": "Also, we are approving the Q4 cloud and tooling budget at ₹50,000."},
            {"speaker": "Speaker 2", "text": "One open question: when will the backend API staging server be ready for integration testing?"},
            {"speaker": "Speaker 1", "text": "Good catch. If backend staging slips past December 3, frontend integration could be delayed."},
        ],
        "meeting2": [
            {"speaker": "Speaker 1", "text": "Thanks for joining the Mid-Sprint Sync. We need to review scope updates and infrastructure costs."},
            {"speaker": "Speaker 2", "text": "Because of the new real-time WebSocket diarization requirements, I propose moving the project deadline to December 15."},
            {"speaker": "Speaker 1", "text": "That changes our earlier December 10 plan. Also, Deepgram and GPU compute estimates suggest a budget proposal of ₹75,000."},
            {"speaker": "Speaker 2", "text": "I will also write the API documentation and integration tests by Friday."},
            {"speaker": "Speaker 1", "text": "Let's flag the ₹75,000 budget increase and December 15 shift for final stakeholder review before overwriting approved baselines."},
        ],
    }

    async def transcribe_chunk(
        self,
        audio_bytes: bytes,
        language: str = "en",
        mime_type: str = "audio/webm",
        chunk_index: int = 0,
    ) -> Optional[Dict[str, Any]]:
        # Only returns a clearly labeled demo notice if raw microphone bytes are sent without STT keys
        if len(audio_bytes) == 0:
            return None
        return {
            "speaker_label": "Speaker 1",
            "text": (
                "[Demo Mode: Live audio stream received by server, "
                "but no Deepgram/Azure Speech API key is configured. "
                "Use Browser Web Speech Assist or Guided Demo Stream, or add STT keys in .env.]"
            ),
            "is_final": True,
            "confidence": 1.0,
            "language": language,
            "provider": self.name,
            "is_demo": True,
        }


def get_stt_provider() -> BaseSTTProvider:
    active = settings.active_stt_provider
    if active == "deepgram":
        return DeepgramSTTProvider()
    if active == "azure":
        return AzureSpeechSTTProvider()
    return DemoSTTProvider()
