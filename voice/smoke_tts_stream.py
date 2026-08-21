"""Compara TTS "salvar tudo" vs. streaming por chunk.

O que importa para a sensação de resposta imediata é o tempo até o PRIMEIRO
pedaço de áudio — não até a sentença inteira estar sintetizada.
"""

import asyncio
import time

import edge_tts

VOZ = "pt-BR-FranciscaNeural"
FRASES = [
    "São onze e quarenta da noite.",
    "Pronto, criei o arquivo.",
    "Achei três opções aqui perto, a melhor fica no Batel.",
]


async def medir(frase: str) -> tuple[float, float, int]:
    """Devolve (ms até 1º chunk, ms até o fim, bytes totais)."""
    t0 = time.perf_counter()
    primeiro = None
    total = 0
    async for chunk in edge_tts.Communicate(frase, VOZ).stream():
        if chunk["type"] == "audio":
            if primeiro is None:
                primeiro = (time.perf_counter() - t0) * 1000
            total += len(chunk["data"])
    fim = (time.perf_counter() - t0) * 1000
    return primeiro or fim, fim, total


async def main() -> None:
    # Descarta a primeira medição: inclui abrir conexão TLS.
    await medir("Aquecendo.")

    print(f"Voz: {VOZ}\n")
    print(f"{'1º chunk':>10} {'completo':>10} {'KB':>7}  frase")
    for frase in FRASES:
        p, f, b = await medir(frase)
        print(f"{p:8.0f}ms {f:8.0f}ms {b / 1024:6.1f}  “{frase[:46]}”")


if __name__ == "__main__":
    asyncio.run(main())
