"""Sidecar de voz da Mikoshi: STT na GPU + TTS, falando JSONL por stdin/stdout.

Protocolo (uma linha JSON por mensagem):

  ← {"id":"1","cmd":"transcribe","audio":"<base64 PCM16 16k mono>"}
  → {"id":"1","ok":true,"text":"que horas são","ms":220}

  ← {"id":"2","cmd":"speak","text":"São onze e quarenta.","engine":"piper"}
  → {"id":"2","ok":true,"audio":"<base64>","format":"wav","ms":118}

  ← {"id":"3","cmd":"ping"}          → {"id":"3","ok":true,"pong":true}

No boot emite {"event":"ready", ...} depois de carregar E aquecer o modelo —
sem o aquecimento, a primeira transcrição real custaria segundos.
Erros nunca derrubam o processo: viram {"ok":false,"erro":"..."}.
"""

import asyncio
import base64
import io
import json
import os
import sys
import threading
import time
import wave
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

import cuda_dlls

DLLS = cuda_dlls.registrar()

import numpy as np  # noqa: E402

BASE = Path(__file__).parent
MODELOS = BASE / "modelos"

MODELO_STT = os.environ.get("MIKOSHI_STT_MODEL", "large-v3-turbo")
# Voz escolhida pelo Jean: Kokoro/Dora — feminina, PT-BR e 100% local.
ENGINE_PADRAO = os.environ.get("MIKOSHI_TTS_ENGINE", "kokoro")
VOZ_KOKORO = os.environ.get("MIKOSHI_KOKORO_VOICE", "pf_dora")
VOZ_PIPER = os.environ.get("MIKOSHI_PIPER_VOICE", "pt_BR-faber-medium")
VOZ_EDGE = os.environ.get("MIKOSHI_EDGE_VOICE", "pt-BR-FranciscaNeural")

_escrita = threading.Lock()


def responder(payload: dict[str, Any]) -> None:
    """Escreve uma linha JSON no stdout (thread-safe)."""
    with _escrita:
        sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")
        sys.stdout.flush()


def log(msg: str) -> None:
    """Diagnóstico vai para o stderr: o stdout é só protocolo."""
    print(msg, file=sys.stderr, flush=True)


class STT:
    """faster-whisper na GPU, com fallback para CPU."""

    def __init__(self) -> None:
        from faster_whisper import WhisperModel

        self.dispositivo = "cuda"
        try:
            self.modelo = WhisperModel(MODELO_STT, device="cuda", compute_type="int8_float16")
        except Exception as err:  # noqa: BLE001
            log(f"GPU indisponível ({type(err).__name__}: {err}); usando CPU")
            self.dispositivo = "cpu"
            self.modelo = WhisperModel(MODELO_STT, device="cpu", compute_type="int8")

    def aquecer(self) -> float:
        """Roda uma transcrição descartável: tira o custo dos kernels do 1º uso real."""
        t0 = time.perf_counter()
        silencio = np.zeros(16000, dtype=np.float32)
        list(self.modelo.transcribe(silencio, language="pt", beam_size=1)[0])
        return (time.perf_counter() - t0) * 1000

    def transcrever(self, pcm16: bytes) -> str:
        audio = np.frombuffer(pcm16, dtype=np.int16).astype(np.float32) / 32768.0
        segmentos, _ = self.modelo.transcribe(
            audio,
            language="pt",
            beam_size=1,
            vad_filter=True,  # descarta silêncio/ruído nas bordas
            condition_on_previous_text=False,  # evita alucinação em áudio curto
            # "Mikoshi" não existe no vocabulário comum: sem esta dica o modelo
            # transcreve "Nikuxi", "Micoshi" e afins.
            initial_prompt="Conversa em português com a assistente Mikoshi.",
        )
        return " ".join(s.text.strip() for s in segmentos).strip()


class TTSKokoro:
    """Voz da Mikoshi: Kokoro/Dora na GPU — feminina, PT-BR, offline."""

    formato = "wav"

    def __init__(self, voz: str) -> None:
        import torch
        from kokoro import KPipeline

        self.voz = voz
        self.dispositivo = "cuda" if torch.cuda.is_available() else "cpu"
        if self.dispositivo == "cpu":
            log("Kokoro sem GPU: a síntese ficará ~10x mais lenta")
        self.pipeline = KPipeline(
            lang_code="p",  # 'p' = português brasileiro
            repo_id="hexgrad/Kokoro-82M",
            device=self.dispositivo,
        )

    def sintetizar(self, texto: str) -> bytes:
        import numpy as np
        import soundfile as sf

        trechos = [audio for _, _, audio in self.pipeline(texto, voice=self.voz)]
        if not trechos:
            raise RuntimeError("Kokoro não gerou áudio")
        junto = np.concatenate(trechos) if len(trechos) > 1 else trechos[0]
        buffer = io.BytesIO()
        sf.write(buffer, junto, 24000, format="WAV", subtype="PCM_16")
        return buffer.getvalue()


class TTSPiper:
    """TTS local alternativo: ~60 ms, mas só tem vozes masculinas em PT-BR."""

    formato = "wav"

    def __init__(self, voz: str) -> None:
        from piper import PiperVoice
        from piper.download_voices import download_voice

        MODELOS.mkdir(exist_ok=True)
        if not (MODELOS / f"{voz}.onnx").exists():
            log(f"baixando voz {voz}...")
            download_voice(voz, MODELOS)
        self.voz = PiperVoice.load(str(MODELOS / f"{voz}.onnx"))

    def sintetizar(self, texto: str) -> bytes:
        buffer = io.BytesIO()
        with wave.open(buffer, "wb") as wav:
            self.voz.synthesize_wav(texto, wav)
        return buffer.getvalue()


class TTSEdge:
    """TTS neural da Microsoft: mais natural, ~1,2 s, exige internet."""

    formato = "mp3"

    def __init__(self, voz: str) -> None:
        self.nome_voz = voz

    def sintetizar(self, texto: str) -> bytes:
        import edge_tts

        async def _run() -> bytes:
            pedacos = bytearray()
            async for chunk in edge_tts.Communicate(texto, self.nome_voz).stream():
                if chunk["type"] == "audio":
                    pedacos.extend(chunk["data"])
            return bytes(pedacos)

        return asyncio.run(_run())


class Sidecar:
    def __init__(self) -> None:
        self.stt = STT()
        self.tts: dict[str, Any] = {}
        self.pool = ThreadPoolExecutor(max_workers=3, thread_name_prefix="voz")

    def motor_tts(self, engine: str) -> Any:
        """Instancia sob demanda: não paga o custo da engine que o Jean não usa."""
        if engine not in self.tts:
            if engine == "edge":
                self.tts[engine] = TTSEdge(VOZ_EDGE)
            elif engine == "piper":
                self.tts[engine] = TTSPiper(VOZ_PIPER)
            else:
                self.tts[engine] = TTSKokoro(VOZ_KOKORO)
        return self.tts[engine]

    def tratar(self, req: dict[str, Any]) -> None:
        rid = req.get("id")
        cmd = req.get("cmd")
        t0 = time.perf_counter()
        try:
            if cmd == "ping":
                responder({"id": rid, "ok": True, "pong": True})
                return

            if cmd == "transcribe":
                pcm = base64.b64decode(req.get("audio", ""))
                texto = self.stt.transcrever(pcm)
                responder(
                    {
                        "id": rid,
                        "ok": True,
                        "text": texto,
                        "ms": round((time.perf_counter() - t0) * 1000),
                    }
                )
                return

            if cmd == "speak":
                texto = (req.get("text") or "").strip()
                if not texto:
                    responder({"id": rid, "ok": False, "erro": "texto vazio"})
                    return
                motor = self.motor_tts(req.get("engine") or ENGINE_PADRAO)
                audio = motor.sintetizar(texto)
                responder(
                    {
                        "id": rid,
                        "ok": True,
                        "audio": base64.b64encode(audio).decode("ascii"),
                        "format": motor.formato,
                        "ms": round((time.perf_counter() - t0) * 1000),
                    }
                )
                return

            responder({"id": rid, "ok": False, "erro": f"comando desconhecido: {cmd}"})

        except Exception as err:  # noqa: BLE001
            log(f"erro em {cmd}: {type(err).__name__}: {err}")
            responder({"id": rid, "ok": False, "erro": f"{type(err).__name__}: {err}"})

    def aquecer_tts(self) -> float:
        """Carrega e exercita a engine padrão: sem isso, a 1ª fala custaria ~2 s."""
        t0 = time.perf_counter()
        try:
            self.motor_tts(ENGINE_PADRAO).sintetizar("Pronta.")
        except Exception as err:  # noqa: BLE001
            log(f"aquecimento do TTS falhou: {type(err).__name__}: {err}")
        return (time.perf_counter() - t0) * 1000

    def rodar(self) -> None:
        aquecimento = self.stt.aquecer()
        aquecimento_tts = self.aquecer_tts()
        responder(
            {
                "event": "ready",
                "stt": MODELO_STT,
                "device": self.stt.dispositivo,
                "warmup_ms": round(aquecimento),
                "tts_engine": ENGINE_PADRAO,
                "tts_warmup_ms": round(aquecimento_tts),
                "cuda_dlls": len(DLLS),
            }
        )

        for linha in sys.stdin:
            linha = linha.strip()
            if not linha:
                continue
            try:
                req = json.loads(linha)
            except json.JSONDecodeError as err:
                responder({"ok": False, "erro": f"JSON inválido: {err}"})
                continue
            # Em paralelo: uma síntese longa não pode travar a próxima transcrição.
            self.pool.submit(self.tratar, req)


if __name__ == "__main__":
    Sidecar().rodar()
