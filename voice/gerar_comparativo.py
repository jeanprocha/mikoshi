"""Gera a MESMA frase nas duas engines para o Jean escolher a voz de ouvido.

Saída em samples/comparativo/ — arquivos nomeados com engine e latência típica.
"""

import asyncio
import shutil
import wave
from pathlib import Path

import edge_tts
from piper import PiperVoice

FRASE = (
    "Oi, Jean. Aqui é a Mikoshi. "
    "Criei o arquivo na sua pasta de trabalho e achei três opções perto do Batel. "
    "Quer que eu abra alguma coisa?"
)

EDGE = ["pt-BR-FranciscaNeural", "pt-BR-ThalitaMultilingualNeural", "pt-BR-AntonioNeural"]
PIPER = ["pt_BR-faber-medium", "pt_BR-cadu-medium", "pt_BR-jeff-medium"]

BASE = Path(__file__).parent
OUT = BASE / "samples" / "comparativo"
MODELOS = BASE / "modelos"


async def main() -> None:
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)

    for voz in EDGE:
        nome = voz.replace("pt-BR-", "").replace("Neural", "")
        await edge_tts.Communicate(FRASE, voz).save(str(OUT / f"EDGE-{nome}-1200ms.mp3"))
        print(f"  EDGE  {nome}")

    for voz in PIPER:
        nome = voz.replace("pt_BR-", "").replace("-medium", "")
        modelo = PiperVoice.load(str(MODELOS / f"{voz}.onnx"))
        with wave.open(str(OUT / f"PIPER-{nome}-120ms.wav"), "wb") as wav:
            modelo.synthesize_wav(FRASE, wav)
        print(f"  PIPER {nome}")

    print(f"\nArquivos em {OUT}")


if __name__ == "__main__":
    asyncio.run(main())
