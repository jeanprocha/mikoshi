"""Gera amostras das vozes multilíngues do Edge falando português.

As nativas PT-BR são só 3 e não agradaram; as multilíngues têm entonação
mais moderna e costumam soar melhor, com leve sotaque.
"""

import asyncio
from pathlib import Path

import edge_tts

FRASE = (
    "Oi, Jean. Aqui é a Mikoshi. "
    "Criei o arquivo na sua pasta de trabalho e achei três opções perto do Batel. "
    "Quer que eu abra alguma coisa?"
)

# (voz, número da amostra, rótulo)
VOZES = [
    ("en-US-AvaMultilingualNeural", 7, "Ava (fem)"),
    ("en-US-EmmaMultilingualNeural", 8, "Emma (fem)"),
    ("de-DE-SeraphinaMultilingualNeural", 9, "Seraphina (fem)"),
    ("fr-FR-VivienneMultilingualNeural", 10, "Vivienne (fem)"),
    ("en-US-AndrewMultilingualNeural", 11, "Andrew (masc)"),
    ("en-US-BrianMultilingualNeural", 12, "Brian (masc)"),
    ("it-IT-GiuseppeMultilingualNeural", 13, "Giuseppe (masc)"),
    ("ko-KR-HyunsuMultilingualNeural", 14, "Hyunsu (masc)"),
    ("de-DE-FlorianMultilingualNeural", 15, "Florian (masc)"),
    ("fr-FR-RemyMultilingualNeural", 16, "Remy (masc)"),
    ("en-AU-WilliamMultilingualNeural", 17, "William (masc)"),
]

OUT = Path(__file__).parent / "samples" / "comparativo"


async def gerar(voz: str, numero: int, rotulo: str) -> None:
    destino = OUT / f"{numero} - EDGE {rotulo}.mp3"
    try:
        await edge_tts.Communicate(FRASE, voz).save(str(destino))
        print(f"  {numero:2d}  {rotulo}")
    except Exception as err:  # noqa: BLE001
        print(f"  {numero:2d}  {rotulo}: FALHOU ({type(err).__name__})")


async def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for voz, numero, rotulo in VOZES:
        await gerar(voz, numero, rotulo)
    print(f"\nem {OUT}")


if __name__ == "__main__":
    asyncio.run(main())
