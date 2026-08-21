"""Smoke test do STT: confirma que o faster-whisper roda na GPU e transcreve PT-BR.

Uso: .venv\\Scripts\\python.exe smoke_stt.py
Transcreve as amostras geradas pelo smoke_tts.py e mede o tempo por áudio.
"""

import sys
import time
from pathlib import Path

import cuda_dlls

cuda_dlls.registrar()

from faster_whisper import WhisperModel  # noqa: E402

MODELO = "large-v3-turbo"
AMOSTRAS = Path(__file__).parent / "samples"


def main() -> int:
    arquivos = sorted(AMOSTRAS.glob("*.mp3"))
    if not arquivos:
        print("Rode smoke_tts.py antes (precisa de áudio de teste).")
        return 1

    print(f"Carregando {MODELO} na GPU (primeira vez baixa ~1,6 GB)...")
    t0 = time.perf_counter()
    modelo = WhisperModel(MODELO, device="cuda", compute_type="int8_float16")
    print(f"  modelo pronto em {time.perf_counter() - t0:.1f}s\n")

    for arq in arquivos:
        t0 = time.perf_counter()
        segmentos, info = modelo.transcribe(str(arq), language="pt", beam_size=1)
        texto = " ".join(s.text.strip() for s in segmentos)
        dt = (time.perf_counter() - t0) * 1000
        print(f"  {arq.stem[:34]:34s} {dt:6.0f} ms  áudio {info.duration:.1f}s")
        print(f"    -> {texto}\n")

    return 0


if __name__ == "__main__":
    sys.exit(main())
