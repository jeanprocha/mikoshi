"""Smoke test do TTS: gera amostras PT-BR para o Jean escolher a voz da Mikoshi.

Uso: .venv\\Scripts\\python.exe smoke_tts.py
Gera samples/<voz>.mp3 e imprime o tempo de síntese de cada uma.
"""

import asyncio
import time
from pathlib import Path

import edge_tts

FRASE = (
    "Oi, Jean. Aqui é a Mikoshi. "
    "São vinte e três horas e quarenta minutos de quinta-feira. "
    "Quer que eu abra alguma coisa pra você?"
)

VOZES = [
    ("pt-BR-FranciscaNeural", "feminina, tom acolhedor"),
    ("pt-BR-ThalitaMultilingualNeural", "feminina, mais moderna/multilingue"),
    ("pt-BR-AntonioNeural", "masculina"),
]

OUT = Path(__file__).parent / "samples"


async def gerar(voz: str, descricao: str) -> None:
    destino = OUT / f"{voz}.mp3"
    t0 = time.perf_counter()
    comunicador = edge_tts.Communicate(FRASE, voz)
    await comunicador.save(str(destino))
    dt = (time.perf_counter() - t0) * 1000
    kb = destino.stat().st_size / 1024
    print(f"  {voz:38s} {dt:7.0f} ms  {kb:6.1f} KB  ({descricao})")


async def main() -> None:
    OUT.mkdir(exist_ok=True)
    print(f'Sintetizando: "{FRASE[:60]}..."\n')
    for voz, descricao in VOZES:
        await gerar(voz, descricao)
    print(f"\nAmostras em: {OUT}")


if __name__ == "__main__":
    asyncio.run(main())
