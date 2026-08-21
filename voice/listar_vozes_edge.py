"""Lista todas as vozes do edge-tts que falam português.

Inclui as PT-BR nativas e as multilíngues (que falam PT com sotaque próprio
mas costumam ter entonação bem mais natural).
"""

import asyncio

import edge_tts


async def main() -> None:
    vozes = await edge_tts.list_voices()

    nativas = [v for v in vozes if v["Locale"].startswith("pt-")]
    multi = [v for v in vozes if "Multilingual" in v["ShortName"]]

    print(f"=== PT nativas ({len(nativas)}) ===")
    for v in sorted(nativas, key=lambda x: x["ShortName"]):
        genero = v["Gender"][:1]
        print(f"  {v['ShortName']:44s} {genero}")

    print(f"\n=== Multilíngues ({len(multi)}) — falam PT também ===")
    for v in sorted(multi, key=lambda x: x["ShortName"]):
        genero = v["Gender"][:1]
        print(f"  {v['ShortName']:44s} {genero}")


if __name__ == "__main__":
    asyncio.run(main())
