"""Script de MEDIÇÃO (descartável, não faz parte do produto — mesmo padrão
de _medir_parcial.py) para a Entrega 2 do G.10.8 (docs/G10-CONVERSA.md
§10.8, full-duplex): a voz da Mikoshi mudou em 2026-09-09 (mistura
af_nova:0.15 sobre pf_dora, velocidade 0.85 — ver o topo de sidecar.py) e um
teste ao vivo pegou o Whisper transcrevendo errado o bastante para o filtro
de eco de escuta.ts (`similaridade`, `LIMIAR_SIMILARIDADE_ECO`) talvez não
reconhecer a própria voz dela como eco.

Método: sintetiza frases típicas da Mikoshi com a voz de PRODUÇÃO de hoje
(mesmas env vars que sidecar.py usa por padrão), transcreve de volta com o
faster-whisper (mesmo modelo do sidecar), e mede a similaridade — a MESMA
conta de escuta.ts (Levenshtein normalizado), reproduzida aqui porque
escuta.ts é TypeScript e não dá para importar direto de um script Python.

Achado de 2026-09-10 (rode de novo se a voz mudar outra vez): de 10 frases
típicas, 9 saem com similaridade 0,966-1,000, mas "Mikoshi, que horas são?"
volta transcrita "Mikoshi e que oração?" — similaridade 0,714, ABAIXO do
limiar antigo (0,72). Por isso `LIMIAR_SIMILARIDADE_ECO` caiu para 0,65 —
ver o comentário na constante, em escuta.ts, e o caso injetado no teste seco
(scripts/testar-escuta.mjs).
"""

import io
import sys
import time

import cuda_dlls

cuda_dlls.registrar()

import numpy as np  # noqa: E402
import soundfile as sf  # noqa: E402
from faster_whisper import WhisperModel  # noqa: E402
from kokoro import KPipeline  # noqa: E402
from huggingface_hub import hf_hub_download  # noqa: E402
import torch  # noqa: E402

# Mesmos padrões de sidecar.py (VOZ_KOKORO, MISTURA_KOKORO_PADRAO, VELOCIDADE_KOKORO).
VOZ_BASE = "pf_dora"
VOZ_EXTRA = "af_nova"
PESO_EXTRA = 0.15
VELOCIDADE = 0.85

LIMIAR_ATUAL = 0.65  # mantenha igual a LIMIAR_SIMILARIDADE_ECO em escuta.ts

FRASES = [
    "Mikoshi, que horas são?",
    "Oi, Jean. Aqui é a Mikoshi.",
    "O deploy da homologação passou.",
    "Já deixei pronto o resumo do e-mail, se você quiser ler.",
    "A reunião com o Jonathan foi remarcada para quinta às três.",
    "Não consegui abrir a aplicação.",
    "Bom dia, Jean. Tudo certo por aqui.",
    "Você tem uma reunião amanhã de manhã.",
    "Isso vai derrubar a homologação, o log de ontem mostra o mesmo padrão. Faço mesmo assim?",
    "Criei o arquivo na sua pasta de trabalho.",
]


def normalizar(s: str) -> str:
    """Mesma normalização de chamado.ts/escuta.ts: minúsculas, sem acento, só letras/espaço/dígitos."""
    import unicodedata

    s = unicodedata.normalize("NFD", s.lower())
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    s = "".join(c if c.isalnum() or c.isspace() else " " for c in s)
    return " ".join(s.split())


def levenshtein(a: str, b: str) -> int:
    if a == b:
        return 0
    if not a:
        return len(b)
    if not b:
        return len(a)
    anterior = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        atual = [i] + [0] * len(b)
        for j, cb in enumerate(b, 1):
            custo = 0 if ca == cb else 1
            atual[j] = min(atual[j - 1] + 1, anterior[j] + 1, anterior[j - 1] + custo)
        anterior = atual
    return anterior[-1]


def similaridade(a: str, b: str) -> float:
    na, nb = normalizar(a), normalizar(b)
    if not na and not nb:
        return 1.0
    if not na or not nb:
        return 0.0
    dist = levenshtein(na, nb)
    return 1 - dist / max(len(na), len(nb))


def montar_voz(pipeline: KPipeline):
    caminho_base = hf_hub_download(repo_id="hexgrad/Kokoro-82M", filename=f"voices/{VOZ_BASE}.pt")
    caminho_extra = hf_hub_download(repo_id="hexgrad/Kokoro-82M", filename=f"voices/{VOZ_EXTRA}.pt")
    t_base = torch.load(caminho_base, weights_only=True)
    t_extra = torch.load(caminho_extra, weights_only=True)
    return t_base * (1.0 - PESO_EXTRA) + t_extra * PESO_EXTRA


def sintetizar(pipeline: KPipeline, voz, texto: str) -> np.ndarray:
    trechos = [audio for _, _, audio in pipeline(texto, voice=voz, speed=VELOCIDADE)]
    junto = np.concatenate(trechos) if len(trechos) > 1 else trechos[0]
    buf = io.BytesIO()
    sf.write(buf, junto, 24000, format="WAV", subtype="PCM_16")
    buf.seek(0)
    amostras, taxa = sf.read(buf, dtype="float32", always_2d=True)
    mono = amostras.mean(axis=1)
    destino = int(len(mono) * 16000 / taxa)
    mono16k = np.interp(np.linspace(0, len(mono) - 1, destino), np.arange(len(mono)), mono)
    return mono16k.astype(np.float32)


def main() -> None:
    print("carregando Kokoro (mistura af_nova:0.15 sobre pf_dora) e Whisper large-v3-turbo (GPU)...", file=sys.stderr)
    pipeline = KPipeline(lang_code="p", repo_id="hexgrad/Kokoro-82M", device="cuda")
    voz = montar_voz(pipeline)
    whisper = WhisperModel("large-v3-turbo", device="cuda", compute_type="int8_float16")
    print(file=sys.stderr)

    resultados = []
    for texto in FRASES:
        audio = sintetizar(pipeline, voz, texto)
        t0 = time.perf_counter()
        segmentos, _ = whisper.transcribe(
            audio, language="pt", beam_size=1, vad_filter=True,
            initial_prompt="Conversa em português com a assistente Mikoshi.",
        )
        transcrito = " ".join(s.text.strip() for s in segmentos).strip()
        ms = (time.perf_counter() - t0) * 1000
        sim = similaridade(texto, transcrito)
        resultados.append((sim, texto, transcrito))
        marca = "OK   " if sim >= LIMIAR_ATUAL else "BAIXO"
        print(f"[{marca}] sim={sim:.3f} ({ms:.0f}ms)  \"{texto}\"  ->  \"{transcrito}\"", file=sys.stderr)

    resultados.sort(key=lambda x: x[0])
    pior_sim = resultados[0][0]
    media = sum(r[0] for r in resultados) / len(resultados)
    print(f"\npior similaridade: {pior_sim:.3f}  |  média: {media:.3f}  |  limiar atual: {LIMIAR_ATUAL}", file=sys.stderr)
    if pior_sim < LIMIAR_ATUAL:
        print(
            f"ATENÇÃO: a própria voz da Mikoshi cairia ABAIXO do limiar em pelo menos 1 frase "
            f"— o filtro de eco não reconheceria \"{resultados[0][1]}\" -> \"{resultados[0][2]}\" como eco. "
            "Considere baixar LIMIAR_SIMILARIDADE_ECO em escuta.ts.",
            file=sys.stderr,
        )
    else:
        print("Todas as frases ficaram acima do limiar — folga OK.", file=sys.stderr)


if __name__ == "__main__":
    main()
