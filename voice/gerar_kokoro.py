"""Testa o Kokoro (TTS local moderno) com as vozes de português brasileiro.

Diferencial: é o único TTS local que tem voz FEMININA em PT-BR — o Piper só
tem masculinas. Roda offline; a qualidade costuma superar a do Piper.
"""

import time
from pathlib import Path

import soundfile as sf
from kokoro import KPipeline

FRASE = (
    "Oi, Jean. Aqui é a Mikoshi. "
    "Criei o arquivo na sua pasta de trabalho e achei três opções perto do Batel. "
    "Quer que eu abra alguma coisa?"
)

# 'p' = português brasileiro no Kokoro.
VOZES = [
    ("pf_dora", 18, "Dora (fem)"),
    ("pm_alex", 19, "Alex (masc)"),
    ("pm_santa", 20, "Santa (masc)"),
]

OUT = Path(__file__).parent / "samples" / "comparativo"


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    print("carregando pipeline pt-br...")
    t0 = time.perf_counter()
    pipeline = KPipeline(lang_code="p")
    print(f"  pronto em {time.perf_counter() - t0:.1f}s\n")

    for voz, numero, rotulo in VOZES:
        try:
            t0 = time.perf_counter()
            audio_total = []
            for _, _, audio in pipeline(FRASE, voice=voz):
                audio_total.append(audio)
            dt = (time.perf_counter() - t0) * 1000

            import numpy as np

            junto = np.concatenate(audio_total)
            sf.write(str(OUT / f"{numero} - KOKORO {rotulo}.wav"), junto, 24000)
            print(f"  {numero}  {rotulo:14s} {dt:6.0f} ms")
        except Exception as err:  # noqa: BLE001
            print(f"  {numero}  {rotulo:14s} FALHOU: {type(err).__name__}: {err}")

    print(f"\nem {OUT}")


if __name__ == "__main__":
    main()
