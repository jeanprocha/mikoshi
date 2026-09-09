"""Worker da Kokoro para o comparativo (etapa 9.8.3, docs/G9-CABINE.md §4).

Roda SEMPRE no venv original (`voice/.venv`), nunca no `.venv-qwen`: é o mesmo
caminho que o sidecar usa hoje (`sidecar.py::TTSKokoro`), só que aqui em lote
e medindo cada frase, para não misturar a build de torch de um venv com a do
outro (kokoro==0.9.4 e qwen-tts pinam versões diferentes).

Entrada: um JSON na linha de comando (arquivo) com a lista de frases.
Saída: um JSON no stdout com o wav (base64) e os tempos de cada frase, mais o
pico de VRAM do processo inteiro. `comparar_qwen.py` roda isto via
subprocess e decodifica o resultado.
"""

import base64
import io
import json
import sys
import time
from pathlib import Path

import cuda_dlls

cuda_dlls.registrar()

import torch  # noqa: E402
from kokoro import KPipeline  # noqa: E402


def main() -> None:
    pedido = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    frases: list[dict] = pedido["frases"]
    voz = pedido.get("voz", "pf_dora")

    usa_cuda = torch.cuda.is_available()
    if usa_cuda:
        torch.cuda.reset_peak_memory_stats()

    t0 = time.perf_counter()
    pipeline = KPipeline(lang_code="p", repo_id="hexgrad/Kokoro-82M", device="cuda" if usa_cuda else "cpu")
    ms_carregar = (time.perf_counter() - t0) * 1000

    resultados = []
    for item in frases:
        t0 = time.perf_counter()
        trechos = [audio for _, _, audio in pipeline(item["texto"], voice=voz)]
        t_primeiro = (time.perf_counter() - t0) * 1000  # só há 1 pedaço em frases curtas: 1º == total
        import numpy as np

        junto = np.concatenate(trechos) if len(trechos) > 1 else trechos[0]
        t_total = (time.perf_counter() - t0) * 1000

        buffer = io.BytesIO()
        import soundfile as sf

        sf.write(buffer, junto, 24000, format="WAV", subtype="PCM_16")
        wav_bytes = buffer.getvalue()

        resultados.append(
            {
                "id": item["id"],
                "engine": "kokoro",
                "voz": voz,
                "variante": "neutra",
                "ms_primeiro_audio": round(t_primeiro),
                "ms_total": round(t_total),
                "duracao_audio_s": round(len(junto) / 24000, 2),
                "wav_base64": base64.b64encode(wav_bytes).decode("ascii"),
            }
        )

    pico_vram_mb = round(torch.cuda.max_memory_allocated() / 1024 / 1024) if usa_cuda else None

    print(
        json.dumps(
            {
                "ms_carregar_modelo": round(ms_carregar),
                "pico_vram_mb": pico_vram_mb,
                "torch_version": torch.__version__,
                "resultados": resultados,
            }
        )
    )


if __name__ == "__main__":
    main()
