"""Testa o Piper (TTS local) como alternativa ao edge-tts.

Vantagens em jogo: latência sem rede e nenhum texto de resposta saindo da máquina.
Custo: vozes PT-BR menos naturais que as neurais do Edge.
"""

import sys
import time
import wave
from pathlib import Path

from piper import PiperVoice
from piper.download_voices import download_voice

VOZES = ["pt_BR-faber-medium", "pt_BR-cadu-medium", "pt_BR-jeff-medium"]
FRASES = [
    "São onze e quarenta da noite.",
    "Pronto, criei o arquivo.",
    "Achei três opções aqui perto, a melhor fica no Batel.",
]
OUT = Path(__file__).parent / "samples"
MODELOS = Path(__file__).parent / "modelos"


def main() -> int:
    OUT.mkdir(exist_ok=True)
    MODELOS.mkdir(exist_ok=True)

    for nome in VOZES:
        try:
            if not (MODELOS / f"{nome}.onnx").exists():
                print(f"baixando {nome}...")
                download_voice(nome, MODELOS)
            t0 = time.perf_counter()
            voz = PiperVoice.load(str(MODELOS / f"{nome}.onnx"))
            carga = (time.perf_counter() - t0) * 1000

            print(f"\n{nome} (carregou em {carga:.0f} ms)")
            for frase in FRASES:
                destino = OUT / f"piper-{nome}.wav"
                t0 = time.perf_counter()
                with wave.open(str(destino), "wb") as wav:
                    voz.synthesize_wav(frase, wav)
                dt = (time.perf_counter() - t0) * 1000
                print(f"  {dt:6.0f} ms  “{frase[:44]}”")
        except Exception as err:  # noqa: BLE001
            print(f"{nome}: FALHOU — {type(err).__name__}: {err}")

    return 0


if __name__ == "__main__":
    sys.exit(main())
