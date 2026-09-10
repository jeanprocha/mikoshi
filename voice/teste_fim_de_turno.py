"""Teste do detector de fim de turno (G.10.7, docs/G10-CONVERSA.md §10.7) —
roda o Smart Turn v2 DE VERDADE (GPU, sem mock) sobre amostras reais de
`voice/samples/`, mede quanto a inferência custa na 4060 Ti, quanta VRAM ela
ocupa por cima do que o STT/TTS já usam, e projeta o `guarda_ms` esperado do
desenho híbrido contra o SILENCIO_MS fixo de hoje (450ms).

Importa `FimDeTurno` direto de `sidecar.py` (mesmo módulo de produção — não
uma segunda cópia da classe) e só ELA, sem instanciar `STT`/TTS: mais rápido
e mais leve de VRAM do que subir o `Sidecar` inteiro só para testar isto.

Amostras: `voice/samples/pronuncia/*.wav` (frases faladas reais — bem,
sintetizadas pelo Kokoro, mas é a voz real de produção passando por áudio de
verdade, não silêncio ou ruído sintético) medem tempo e comportamento em
áudio com conteúdo real. Um punhado de frases COMPLETAS vs. deliberadamente
TRUNCADAS mede a discriminação do modelo — com uma ressalva importante (ver
o comentário perto de `FRASES_TRUNCADAS` abaixo): TTS não reproduz a
prosódia real de alguém que foi interrompido, então esse pedaço é só
informativo, não uma prova de acerto.

Rode com:
  voice/.venv/Scripts/python.exe voice/teste_fim_de_turno.py
"""

import io
import statistics
import sys
import time
from pathlib import Path

import cuda_dlls

cuda_dlls.registrar()

import numpy as np  # noqa: E402
import soundfile as sf  # noqa: E402
import torch  # noqa: E402

sys.path.insert(0, str(Path(__file__).parent))
from sidecar import FimDeTurno  # noqa: E402 — a classe de PRODUÇÃO, não uma cópia

BASE = Path(__file__).parent
AMOSTRAS = BASE / "samples" / "pronuncia"

# Frases sintetizadas na hora (mesmo padrão de teste_pronuncia.py: "para não
# depender de gravação real") para checar se o modelo discrimina completo vs.
# incompleto em português. RESSALVA HONESTA: um TTS lendo uma frase cortada
# no meio não reproduz a prosódia de alguém REALMENTE interrompido (entonação
# suspensa, sem a queda de tom do fim de frase) — testado em 2026-09-10:
# nas 3 frases completas o modelo acertou (prob. 0,55-0,97), mas nas 3
# truncadas ele também disse "completo" (o TTS lê a frase cortada com
# entonação de frase pronta). Isto NÃO é um defeito da integração — é o
# limite conhecido de testar um modelo sensível a prosódia com áudio
# sintético. A prova de verdade fica para o Jean, ao vivo (ver o roteiro de
# teste do relatório desta entrega).
FRASES_COMPLETAS = [
    "Jean, o deploy da homologação passou.",
    "Que horas são agora em Curitiba?",
    "Já deixei pronto o resumo do e-mail, se você quiser ler.",
]
FRASES_TRUNCADAS = [
    "Jean, eu queria te perguntar uma coisa sobre o",
    "Acho que o certo seria a gente",
    "Se você puder, dá uma olhada n",
]

TAXA = 16000


def wav_para_pcm16_16k(caminho: Path) -> bytes:
    amostras, taxa = sf.read(str(caminho), dtype="float32", always_2d=True)
    mono = amostras.mean(axis=1)
    if taxa != TAXA:
        destino = int(len(mono) * TAXA / taxa)
        mono = np.interp(np.linspace(0, len(mono) - 1, destino), np.arange(len(mono)), mono)
    pcm = np.clip(mono, -1.0, 1.0)
    pcm16 = (pcm * (32767 if pcm.max() >= 0 else 32768)).astype(np.int16)
    return pcm16.tobytes()


def medir(detector: FimDeTurno, pcm16: bytes, repeticoes: int = 10) -> dict:
    # 1 chamada de aquecimento fora da medição (kernels já aquecidos no boot,
    # mas o tamanho de entrada muda por amostra — CUDA pode recompilar).
    detector.prever(pcm16)
    tempos = []
    resultado = None
    for _ in range(repeticoes):
        t0 = time.perf_counter()
        resultado = detector.prever(pcm16)
        tempos.append((time.perf_counter() - t0) * 1000)
    tempos.sort()
    return {
        "mediana_ms": statistics.median(tempos),
        "min_ms": tempos[0],
        "max_ms": tempos[-1],
        "resultado": resultado,
    }


def vram_mb() -> tuple[float, float] | None:
    if not torch.cuda.is_available():
        return None
    return torch.cuda.memory_allocated() / 1e6, torch.cuda.memory_reserved() / 1e6


def main() -> None:
    print("=== G.10.7 — Smart Turn v2: carregamento ===", file=sys.stderr)
    t0 = time.perf_counter()
    detector = FimDeTurno()
    carregar_ms = (time.perf_counter() - t0) * 1000
    print(f"carregar: {carregar_ms:.0f}ms  (dispositivo: {detector.dispositivo})", file=sys.stderr)

    antes = vram_mb()
    t0 = time.perf_counter()
    aquecer_ms = detector.aquecer()
    depois = vram_mb()
    print(f"aquecer (1ª inferência, silêncio 1s): {aquecer_ms:.0f}ms", file=sys.stderr)
    if depois:
        print(
            f"VRAM só do Smart Turn v2 — alocada: {depois[0]:.0f}MB  reservada: {depois[1]:.0f}MB"
            + (f"  (antes de carregar: {antes[0]:.0f}/{antes[1]:.0f}MB, se STT/TTS já estavam de pé neste processo)" if antes else ""),
            file=sys.stderr,
        )

    print("\n=== amostras reais (voice/samples/pronuncia) ===", file=sys.stderr)
    medianas: list[float] = []
    if not AMOSTRAS.is_dir():
        print(f"AVISO: {AMOSTRAS} não existe — pulando amostras reais", file=sys.stderr)
    else:
        for caminho in sorted(AMOSTRAS.glob("*.wav")):
            pcm16 = wav_para_pcm16_16k(caminho)
            duracao_s = len(pcm16) / 2 / TAXA
            m = medir(detector, pcm16)
            medianas.append(m["mediana_ms"])
            r = m["resultado"]
            print(
                f"{caminho.name:12s} ({duracao_s:.2f}s áudio)  "
                f"mediana={m['mediana_ms']:.1f}ms  min={m['min_ms']:.1f}ms  max={m['max_ms']:.1f}ms  "
                f"-> completo={r['completo']}  prob={r['probabilidade']:.3f}",
                file=sys.stderr,
            )
        if medianas:
            print(f"\nmediana geral da inferência (amostras reais): {statistics.median(medianas):.1f}ms", file=sys.stderr)

    print("\n=== discriminação completo/incompleto (sintetizado — ver a ressalva no topo do arquivo) ===", file=sys.stderr)
    try:
        from kokoro import KPipeline

        pipeline = KPipeline(lang_code="p", repo_id="hexgrad/Kokoro-82M", device=detector.dispositivo)

        def sintetizar(texto: str) -> bytes:
            trechos = [a for _, _, a in pipeline(texto, voice="pf_dora", speed=0.85)]
            junto = np.concatenate(trechos) if len(trechos) > 1 else trechos[0]
            buf = io.BytesIO()
            sf.write(buf, junto, 24000, format="WAV", subtype="PCM_16")
            buf.seek(0)
            amostras, taxa = sf.read(buf, dtype="float32", always_2d=True)
            mono = amostras.mean(axis=1)
            destino = int(len(mono) * TAXA / taxa)
            mono16k = np.interp(np.linspace(0, len(mono) - 1, destino), np.arange(len(mono)), mono)
            pcm16 = np.clip(mono16k, -1, 1)
            return (pcm16 * 32767).astype(np.int16).tobytes()

        acertos = 0
        total = 0
        for texto in FRASES_COMPLETAS:
            r = detector.prever(sintetizar(texto))
            total += 1
            acertos += r["completo"] is True
            marca = "OK" if r["completo"] else "ERRO"
            print(f"[{marca}] completa   prob={r['probabilidade']:.3f}  \"{texto}\"", file=sys.stderr)
        for texto in FRASES_TRUNCADAS:
            r = detector.prever(sintetizar(texto))
            total += 1
            acertos += r["completo"] is False
            marca = "OK" if not r["completo"] else "ERRO (esperado — ver a ressalva)"
            print(f"[{marca}] truncada   prob={r['probabilidade']:.3f}  \"{texto}\"", file=sys.stderr)
        print(f"{acertos}/{total} corretos (truncada errada != bug — ver a ressalva no topo)", file=sys.stderr)
    except Exception as err:  # noqa: BLE001
        print(f"(pulado — Kokoro indisponível: {type(err).__name__}: {err})", file=sys.stderr)

    print("\n=== guarda_ms projetado (híbrido vs. SILENCIO_MS fixo) ===", file=sys.stderr)
    inferencia_tipica_ms = statistics.median(medianas) if medianas else aquecer_ms
    guarda_projetado_ms = 200 + inferencia_tipica_ms  # SILENCIO_CURTO_MS + inferência (sem contar o IPC)
    print(
        f"Caso comum (o modelo confirma 'completo' já na 1ª pergunta): "
        f"guarda_ms ≈ SILENCIO_CURTO_MS (200ms) + inferência já aquecida "
        f"(mediana medida acima: {inferencia_tipica_ms:.0f}ms) ≈ {guarda_projetado_ms:.0f}ms — "
        f"não conta o IPC (renderer -> main -> sidecar -> main -> renderer), que só dá para medir "
        "com o app rodando de verdade (ver o roteiro de teste do relatório).",
        file=sys.stderr,
    )
    print(
        f"Contra o SILENCIO_MS fixo de hoje (sempre 450ms), a projeção é uma queda de "
        f"~{450 - guarda_projetado_ms:.0f}ms no caso comum (~{(1 - guarda_projetado_ms / 450) * 100:.0f}%). "
        "O ganho real do dia a dia — e o que importa de verdade, o número de vezes que ela corta no "
        "meio de uma frase — só sai do log 'voz-latencia' (campo guarda_ms) depois do Jean testar no app.",
        file=sys.stderr,
    )

    print("\nOK", file=sys.stderr)


if __name__ == "__main__":
    main()
