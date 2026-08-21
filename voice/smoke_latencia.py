"""Mede a latência que importa para a meta de ~2s da Fase 1.

- TTS: tempo até o áudio da PRIMEIRA sentença ficar pronto (unidade do streaming).
- STT: efeito do aquecimento (primeira transcrição vs. as seguintes).
"""

import asyncio
import time
from pathlib import Path

import cuda_dlls

cuda_dlls.registrar()

import edge_tts  # noqa: E402
from faster_whisper import WhisperModel  # noqa: E402

VOZ = "pt-BR-FranciscaNeural"
SENTENCAS = [
    "São onze e quarenta da noite.",
    "Criei o arquivo na sua pasta de trabalho.",
    "Achei três opções, a mais perto fica no Batel.",
]
TMP = Path(__file__).parent / "samples" / "_latencia.mp3"


async def medir_tts() -> None:
    print("TTS — tempo até a sentença estar pronta para tocar:")
    for i, frase in enumerate(SENTENCAS, 1):
        t0 = time.perf_counter()
        await edge_tts.Communicate(frase, VOZ).save(str(TMP))
        dt = (time.perf_counter() - t0) * 1000
        rotulo = " (inclui abrir conexão)" if i == 1 else ""
        print(f"  {dt:6.0f} ms  “{frase[:44]}”{rotulo}")


def medir_stt() -> None:
    print("\nSTT — efeito do aquecimento:")
    t0 = time.perf_counter()
    modelo = WhisperModel("large-v3-turbo", device="cuda", compute_type="int8_float16")
    print(f"  {(time.perf_counter() - t0) * 1000:6.0f} ms  carregar modelo (uma vez, no boot)")

    for i in range(3):
        t0 = time.perf_counter()
        segs, _ = modelo.transcribe(str(TMP), language="pt", beam_size=1)
        texto = " ".join(s.text.strip() for s in segs)
        dt = (time.perf_counter() - t0) * 1000
        rotulo = " ← aquecimento (o sidecar faz isso no boot)" if i == 0 else ""
        print(f"  {dt:6.0f} ms  transcrição {i + 1}{rotulo}")
    print(f"    último texto: {texto}")


if __name__ == "__main__":
    asyncio.run(medir_tts())
    medir_stt()
