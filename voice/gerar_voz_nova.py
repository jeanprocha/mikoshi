# -*- coding: utf-8 -*-
"""Gera as amostras da voz NOVA (mistura + velocidade) para o Jean ouvir.

Contexto: `voice/ajustar_kokoro.py` mediu velocidade (0.85) e mistura de vozes
(pf_dora + af_nova) como experimentos SEPARADOS — o Jean aprovou cada um
ouvindo o outro no padrão de hoje (velocidade ouvida com a voz pura; mistura
ouvida em velocidade 1.0). As duas juntas, que é o que `voice/sidecar.py`
(`TTSKokoro`) passou a usar em produção em 2026-09-09, nunca foram geradas.
Este script fecha essa lacuna, para o Jean poder ouvir exatamente o que vai
para produção antes de fechar o app e reabrir.

Roda no venv de produção (`voice/.venv`), só para LER: nada novo instalado.

Uso:
    voice/.venv/Scripts/python.exe voice/gerar_voz_nova.py

Gera em voice/samples/voz-nova/, para cada uma das 9 frases (as 6 de
`voice/comparar_qwen.py` + as 3 técnicas 7/8/9 de `voice/ajustar_kokoro.py`,
que são as mais difíceis — número, hora, dinheiro, código, sigla, inglês):

    <id>-a-hoje.wav   — pf_dora pura, speed 1.0 (a voz de produção ANTES desta mudança)
    <id>-b-mix.wav    — só a mistura (pf_dora 0.85 + af_nova 0.15), speed 1.0
    <id>-c-final.wav  — a combinação final: mistura + speed 0.85 (o que vai para produção)

    relatorio.json — latência e duração por variante
"""

import json
import time
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
from huggingface_hub import hf_hub_download
from kokoro import KPipeline

BASE = Path(__file__).parent
OUT = BASE / "samples" / "voz-nova"
SR = 24000
REPO_ID = "hexgrad/Kokoro-82M"

VOZ_BASE = "pf_dora"
VOZ_EXTRA = "af_nova"
PESO_EXTRA = 0.15  # a mistura de produção: pf_dora 0.85 + af_nova 0.15
VELOCIDADE_FINAL = 0.85  # a velocidade de produção

# As 6 frases de voice/comparar_qwen.py.
FRASES = [
    {"id": 1, "texto": "Jean, o deploy da homologação passou."},
    {"id": 2, "texto": "Já deixei pronto o resumo do e-mail do Rafael, se quiser ler."},
    {"id": 3, "texto": "A reunião com o Jonathan foi remarcada para quinta às três."},
    {"id": 4, "texto": "Rafael respondeu o e-mail do orçamento."},
    {
        "id": 5,
        "texto": (
            "Isso vai derrubar a homologação, o log de ontem mostra o mesmo "
            "padrão. Faço mesmo assim?"
        ),
    },
    {"id": 6, "texto": "Mandei."},
]

# As 3 frases técnicas de voice/ajustar_kokoro.py (número, hora, dinheiro,
# código, sigla, inglês técnico — o vocabulário mais difícil para o G2P).
FRASES_TECNICAS = [
    {
        "id": 7,
        "texto": "O deploy da branch passou, o commit ficou em BR-277 e custou US$ 31,70 às 15h.",
    },
    {"id": 8, "texto": "Subi via SSH na VPS, a API respondeu em 638 milissegundos."},
    {"id": 9, "texto": "Fiz o merge, o push falhou, e o log da DKT mostrou 3 erros no build."},
]

TODAS_AS_FRASES = FRASES + FRASES_TECNICAS


def log(msg: str) -> None:
    print(msg, flush=True)


def carregar_tensor_voz(nome_voz: str) -> torch.Tensor:
    caminho = hf_hub_download(repo_id=REPO_ID, filename=f"voices/{nome_voz}.pt")
    return torch.load(caminho, weights_only=True)


def gerar(pipeline: KPipeline, texto: str, voice, speed: float):
    t0 = time.perf_counter()
    trechos = [audio for _, _, audio in pipeline(texto, voice=voice, speed=speed)]
    dt_ms = (time.perf_counter() - t0) * 1000
    if not trechos:
        raise RuntimeError(f"Kokoro não gerou áudio para: {texto!r}")
    audio = np.concatenate(trechos) if len(trechos) > 1 else trechos[0]
    duracao_s = round(len(audio) / SR, 3)
    return audio, round(dt_ms), duracao_s


def salvar(nome: str, audio) -> None:
    sf.write(str(OUT / nome), audio, SR, subtype="PCM_16")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for antigo in OUT.glob("*.wav"):
        antigo.unlink()

    dispositivo = "cuda" if torch.cuda.is_available() else "cpu"
    if dispositivo == "cpu":
        log("AVISO: sem CUDA disponível — rodando na CPU, vai ficar bem mais lento.")

    log(f"== carregando pipeline (lang_code='p', device={dispositivo}) ==")
    t0 = time.perf_counter()
    pipeline = KPipeline(lang_code="p", repo_id=REPO_ID, device=dispositivo)
    ms_carregar = round((time.perf_counter() - t0) * 1000)
    log(f"  pronto em {ms_carregar} ms")

    log(f"== montando a mistura de produção ({VOZ_BASE} {1 - PESO_EXTRA:.2f} + {VOZ_EXTRA} {PESO_EXTRA:.2f}) ==")
    tensor_base = carregar_tensor_voz(VOZ_BASE)
    tensor_extra = carregar_tensor_voz(VOZ_EXTRA)
    mistura = tensor_base * (1.0 - PESO_EXTRA) + tensor_extra * PESO_EXTRA

    resultados: list[dict] = []
    variantes = [
        ("a-hoje", VOZ_BASE, 1.0, "pf_dora pura, speed 1.0 — a voz de produção ANTES desta mudança"),
        ("b-mix", mistura, 1.0, "mistura pf_dora 0.85 + af_nova 0.15, speed 1.0 — só a mistura"),
        ("c-final", mistura, VELOCIDADE_FINAL, "mistura + speed 0.85 — a combinação final de produção"),
    ]

    for f in TODAS_AS_FRASES:
        log(f"\nfrase {f['id']}: {f['texto']!r}")
        for sufixo, voz, speed, descricao in variantes:
            audio, ms, dur = gerar(pipeline, f["texto"], voz, speed=speed)
            nome = f"{f['id']}-{sufixo}.wav"
            salvar(nome, audio)
            log(f"  {sufixo:10s} {ms:6d} ms  ({dur}s de áudio)  -> {nome}")
            resultados.append(
                {
                    "id": f["id"],
                    "variante": sufixo,
                    "descricao": descricao,
                    "arquivo": nome,
                    "texto": f["texto"],
                    "ms_geracao": ms,
                    "duracao_audio_s": dur,
                }
            )

    relatorio = {
        "gerado_em": time.strftime("%Y-%m-%d %H:%M:%S"),
        "dispositivo": dispositivo,
        "ms_carregar_pipeline": ms_carregar,
        "voz_base": VOZ_BASE,
        "voz_extra": VOZ_EXTRA,
        "peso_extra": PESO_EXTRA,
        "velocidade_final": VELOCIDADE_FINAL,
        "frases": FRASES,
        "frases_tecnicas": FRASES_TECNICAS,
        "resultados": resultados,
    }
    (OUT / "relatorio.json").write_text(
        json.dumps(relatorio, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    log(f"\nrelatório em {OUT / 'relatorio.json'}")
    log(f"áudios em {OUT}")


if __name__ == "__main__":
    main()
