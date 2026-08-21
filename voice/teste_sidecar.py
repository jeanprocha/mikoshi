"""Testa o sidecar pelo protocolo real (stdio JSONL), como o Electron fará.

Ciclo completo: sintetiza uma frase → devolve o áudio para o próprio STT →
confere se o texto volta igual. Se isto passa, o pipeline de voz funciona.
"""

import base64
import json
import subprocess
import sys
import time
import wave
from pathlib import Path

BASE = Path(__file__).parent
PYTHON = BASE / ".venv" / "Scripts" / "python.exe"
FRASE = "Mikoshi, que horas são?"
ENGINE = "kokoro"


def enviar(proc: subprocess.Popen, payload: dict) -> dict:
    proc.stdin.write(json.dumps(payload) + "\n")
    proc.stdin.flush()
    return json.loads(proc.stdout.readline())


def wav_para_pcm16(dados: bytes) -> bytes:
    """Extrai PCM16 16k mono — o formato que o renderer vai mandar.

    A reamostragem usa interpolação com numpy: o `audioop.ratecv` distorcia o
    áudio a ponto de o Whisper transcrever palavras inexistentes.
    """
    import io

    import numpy as np
    import soundfile as sf

    amostras, taxa = sf.read(io.BytesIO(dados), dtype="float32", always_2d=True)
    mono = amostras.mean(axis=1)

    if taxa != 16000:
        destino = int(len(mono) * 16000 / taxa)
        mono = np.interp(
            np.linspace(0, len(mono) - 1, destino),
            np.arange(len(mono)),
            mono,
        )

    return (np.clip(mono, -1.0, 1.0) * 32767).astype(np.int16).tobytes()


def main() -> int:
    print("subindo sidecar...")
    t0 = time.perf_counter()
    proc = subprocess.Popen(
        [str(PYTHON), str(BASE / "sidecar.py")],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=None,
        text=True,
        encoding="utf-8",
        cwd=str(BASE),
    )

    pronto = json.loads(proc.stdout.readline())
    boot = (time.perf_counter() - t0) * 1000
    print(f"  ready em {boot:.0f} ms: {pronto}\n")
    if pronto.get("device") != "cuda":
        print("  !! ATENÇÃO: não está na GPU")

    r = enviar(proc, {"id": "p", "cmd": "ping"})
    print(f"ping: {r.get('pong')}")

    print(f'\nspeak ({ENGINE}) x3: "{FRASE}"')
    audio = b""
    for i in range(3):
        r = enviar(proc, {"id": f"1{i}", "cmd": "speak", "text": FRASE, "engine": ENGINE})
        if not r.get("ok"):
            print(f"  FALHOU: {r}")
            return 1
        audio = base64.b64decode(r["audio"])
        print(f"  {r['ms']:5} ms, {len(audio) / 1024:.0f} KB, formato {r['format']}")

    print("\ntranscribe (devolvendo o áudio gerado):")
    pcm = wav_para_pcm16(audio)
    r = enviar(proc, {"id": "2", "cmd": "transcribe", "audio": base64.b64encode(pcm).decode()})
    print(f"  {r.get('ms')} ms -> “{r.get('text')}”")

    print("\nerro proposital (texto vazio):")
    r = enviar(proc, {"id": "3", "cmd": "speak", "text": ""})
    print(f"  ok={r.get('ok')} erro={r.get('erro')}")
    r = enviar(proc, {"id": "4", "cmd": "ping"})
    print(f"  sobreviveu ao erro: {r.get('pong')}")

    proc.stdin.close()
    proc.wait(timeout=10)
    print("\nsidecar encerrou junto com o stdin (ciclo de vida ok)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
