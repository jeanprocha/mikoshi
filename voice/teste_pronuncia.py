"""Verifica se o Kokoro pronuncia bem o português — sobretudo til e cedilha.

Método: sintetiza cada frase e devolve ao Whisper. Se o texto volta igual,
a pronúncia está inteligível. Divergência grande = problema de pronúncia.
"""

import time
from pathlib import Path

import cuda_dlls

cuda_dlls.registrar()

import numpy as np  # noqa: E402
import soundfile as sf  # noqa: E402
from faster_whisper import WhisperModel  # noqa: E402
from kokoro import KPipeline  # noqa: E402

FRASES = [
    "Mikoshi, que horas são?",
    "Oi, Jean. Aqui é a Mikoshi.",
    "São onze e quarenta da noite.",
    "Achei três opções perto do Batel.",
    "Não consegui abrir a aplicação.",
    "Criei o arquivo na sua pasta de trabalho.",
    "Bom dia, Jean. Tudo certo por aqui.",
    "Você tem uma reunião amanhã de manhã.",
]

OUT = Path(__file__).parent / "samples" / "pronuncia"


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    print("carregando Kokoro (GPU) e Whisper...")
    kokoro = KPipeline(lang_code="p", repo_id="hexgrad/Kokoro-82M", device="cuda")
    whisper = WhisperModel("large-v3-turbo", device="cuda", compute_type="int8_float16")
    print()

    acertos = 0
    for i, frase in enumerate(FRASES, 1):
        t0 = time.perf_counter()
        trechos = [a for _, _, a in kokoro(frase, voice="pf_dora")]
        audio = np.concatenate(trechos) if len(trechos) > 1 else trechos[0]
        ms = (time.perf_counter() - t0) * 1000

        destino = OUT / f"{i}.wav"
        sf.write(str(destino), audio, 24000, subtype="PCM_16")

        segs, _ = whisper.transcribe(str(destino), language="pt", beam_size=1)
        volta = " ".join(s.text.strip() for s in segs).strip()

        igual = volta.lower().strip(".?!") == frase.lower().strip(".?!")
        acertos += igual
        print(f"{'OK ' if igual else 'DIF'} {ms:5.0f}ms  disse: {frase}")
        if not igual:
            print(f"              ouviu: {volta}")

    print(f"\n{acertos}/{len(FRASES)} frases voltaram idênticas")


if __name__ == "__main__":
    main()
