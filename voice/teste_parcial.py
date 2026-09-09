"""Testa a transcrição parcial (fase 8a, docs/G9-CABINE.md §4 9.8 item 2)
pelo protocolo real (stdio JSONL), com o sidecar de verdade — GPU, modelo
`large-v3-turbo` carregado, sem atalho nenhum.

Gera a fala com o próprio `speak` do sidecar (mesma técnica de
teste_sidecar.py: sintetiza e devolve para o STT — evita depender de uma
gravação real), manda em pedaços de ~1s pelo `transcribe_partial` (como o
`gravador.ts` faz) e compara:

  - o TEXTO final da transcrição por pedaços contra o de uma passada única
    (`transcribe`) sobre o mesmo áudio — precisa ser igual ou muito perto;
  - o TEMPO do bloco final (o que sobra depois que a fala acaba) contra o
    tempo da passada única — é essa diferença que a fase 8a vende.

Rode com `.venv\\Scripts\\python.exe teste_parcial.py` (venv da voz).
"""

import base64
import io
import json
import re
import subprocess
import sys
import time
from pathlib import Path

BASE = Path(__file__).parent
PYTHON = BASE / ".venv" / "Scripts" / "python.exe"
ENGINE = "kokoro"
TAXA = 16000
PEDACO_S = 1.0

FRASES = [
    "Mikoshi, que horas são?",
    "Mikoshi, me diz que horas são e marca uma reunião amanhã às dez com o Rafael.",
    "Oi Mikoshi, você pode ver se o deploy da homologação já passou e me avisar por voz?",
]


def enviar(proc: subprocess.Popen, payload: dict) -> dict:
    proc.stdin.write(json.dumps(payload) + "\n")
    proc.stdin.flush()
    linha = proc.stdout.readline()
    return json.loads(linha)


def wav_para_pcm16(dados: bytes) -> bytes:
    """Extrai PCM16 16k mono — o formato que o renderer manda (mesma função de teste_sidecar.py)."""
    import numpy as np
    import soundfile as sf

    amostras, taxa = sf.read(io.BytesIO(dados), dtype="float32", always_2d=True)
    mono = amostras.mean(axis=1)
    if taxa != TAXA:
        destino = int(len(mono) * TAXA / taxa)
        mono = np.interp(np.linspace(0, len(mono) - 1, destino), np.arange(len(mono)), mono)
    return (np.clip(mono, -1.0, 1.0) * 32767).astype("int16").tobytes()


def em_pedacos(pcm: bytes, segundos: float) -> list[bytes]:
    tamanho = int(segundos * TAXA) * 2  # int16 = 2 bytes/amostra
    return [pcm[i : i + tamanho] for i in range(0, len(pcm), tamanho)] or [b""]


def main() -> int:
    print("subindo sidecar (GPU, large-v3-turbo)...")
    t0 = time.perf_counter()
    proc = subprocess.Popen(
        [str(PYTHON), str(BASE / "sidecar.py")],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=None,
        text=True,
        encoding="utf-8",
        cwd=str(BASE),
    )
    pronto = json.loads(proc.stdout.readline())
    print(f"  ready em {(time.perf_counter() - t0) * 1000:.0f} ms: {pronto}\n")
    if pronto.get("device") != "cuda":
        print("  !! ATENÇÃO: não está na GPU — os tempos abaixo não valem para comparação")

    contagem_id = 0
    falhou = 0

    for i, frase in enumerate(FRASES):
        contagem_id += 1
        print(f'\n=== frase {i + 1}: "{frase}"')
        r = enviar(proc, {"id": f"fala{i}", "cmd": "speak", "text": frase, "engine": ENGINE})
        if not r.get("ok"):
            print(f"  FALHOU ao sintetizar: {r}")
            falhou += 1
            continue
        pcm = wav_para_pcm16(base64.b64decode(r["audio"]))
        duracao_s = len(pcm) / 2 / TAXA
        print(f"  áudio: {duracao_s:.2f}s ({len(pcm)} bytes PCM16)")

        # A) passada única — o comportamento de hoje, base de comparação.
        r_unico = enviar(
            proc, {"id": f"unico{i}", "cmd": "transcribe", "audio": base64.b64encode(pcm).decode()}
        )
        print(f"  [passada única]      {r_unico.get('ms'):5} ms  -> {r_unico.get('text')!r}")

        # B) por pedaços — o caminho novo. Pedaços intermediários usam SÓ o
        # trecho novo (como o gravador.ts manda); o bloco final usa o ÁUDIO
        # INTEIRO (o gravador já acumula assim) — ver o protocolo no topo de
        # sidecar.py.
        pedacos = em_pedacos(pcm, PEDACO_S)
        audio_id = f"parcial{contagem_id}"
        ms_pedacos = []
        for j, pedaco in enumerate(pedacos[:-1]):
            rp = enviar(
                proc,
                {
                    "id": f"{audio_id}-{j}",
                    "cmd": "transcribe_partial",
                    "audioId": audio_id,
                    "audio": base64.b64encode(pedaco).decode(),
                    "final": False,
                },
            )
            ms_pedacos.append(rp.get("ms", 0))
            print(f"    pedaço {j + 1}/{len(pedacos)}: {rp.get('ms'):5} ms  parcial={rp.get('parcial')!r}")

        r_final = enviar(
            proc,
            {
                "id": f"{audio_id}-final",
                "cmd": "transcribe_partial",
                "audioId": audio_id,
                "audio": base64.b64encode(pcm).decode(),  # bloco final: áudio INTEIRO
                "final": True,
            },
        )
        print(f"  [por pedaços, final]  {r_final.get('ms'):5} ms  -> {r_final.get('text')!r}")

        texto_a = (r_unico.get("text") or "").strip()
        texto_b = (r_final.get("text") or "").strip()
        # A pontuação de FIM de frase varia entre passadas (a cauda decodifica
        # um trecho menor, sem o áudio do começo como contexto acústico —
        # "." em vez de "?" é o whisper hesitando, não um erro de conteúdo).
        # O que importa de verdade é a palavra, não o sinal de pontuação.
        normalizar = lambda t: re.sub(r"[.?!,;:]+$", "", t.strip().lower()).strip()  # noqa: E731
        igual_exato = texto_a == texto_b
        igual_no_conteudo = normalizar(texto_a) == normalizar(texto_b)
        if igual_exato:
            print("  igual à passada única: SIM (idêntico)")
        elif igual_no_conteudo:
            print("  igual à passada única: SIM no conteúdo (só a pontuação final difere)")
        else:
            print("  igual à passada única: NÃO (ver textos acima)")
        igual = igual_no_conteudo
        if not r_unico.get("ms") or not r_final.get("ms"):
            continue
        delta = r_unico["ms"] - r_final["ms"]
        print(
            f"  tempo depois do fim da fala: {r_final['ms']} ms contra {r_unico['ms']} ms "
            f"da passada única ({'-' if delta >= 0 else '+'}{abs(delta)} ms)"
        )
        if not igual:
            falhou += 1

    proc.stdin.close()
    proc.wait(timeout=15)
    print("\nsidecar encerrou junto com o stdin (ciclo de vida ok)")

    if falhou:
        print(f"\nFALHOU: {falhou} frase(s) com transcrição divergente ou erro de síntese")
        return 1
    print("\nOK: transcrição por pedaços bate com a passada única")
    return 0


if __name__ == "__main__":
    sys.exit(main())
