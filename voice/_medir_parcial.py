"""Script de MEDIÇÃO (descartável, não faz parte do produto) para decidir a
estratégia da fase 8a (docs/G9-CABINE.md §4 9.8 item 2, transcrição parcial).

Gera uma fala sintética com o Kokoro (para não depender de gravação real),
reamostra para PCM16 16 kHz mono (mesmo formato que o gravador.ts manda), e
compara três estratégias de transcrição com o faster-whisper large-v3-turbo
já carregado na GPU:

  A) passada única sobre o áudio inteiro (comportamento de hoje)
  B) incremental "de verdade": cada pedaço de ~1s é transcrito sozinho, com
     initial_prompt = texto já fixado (streaming clássico)
  C) parciais só para AQUECER (não usadas no texto), passada final única
     sobre o áudio inteiro quando a fala termina

O que importa: o TEXTO final de B e C contra A (qualidade), e o TEMPO gasto
DEPOIS que o último pedaço chega (é isso que o Jean sente como latência).
"""

import io
import time
from pathlib import Path

import cuda_dlls

cuda_dlls.registrar()

import numpy as np  # noqa: E402
import soundfile as sf  # noqa: E402
from faster_whisper import WhisperModel  # noqa: E402
from kokoro import KPipeline  # noqa: E402

FRASES = [
    "Mikoshi, me diz que horas são e marca uma reunião amanhã às dez com o Rafael.",
    "Oi Mikoshi, você pode ver se o deploy da homologação já passou e me avisar por voz?",
]

CHUNK_S = 1.0
TAXA = 16000


def sintetizar_pcm16(texto: str) -> np.ndarray:
    pipeline = KPipeline(lang_code="p", repo_id="hexgrad/Kokoro-82M", device="cuda")
    trechos = [audio for _, _, audio in pipeline(texto, voice="pf_dora")]
    junto = np.concatenate(trechos) if len(trechos) > 1 else trechos[0]
    buffer = io.BytesIO()
    sf.write(buffer, junto, 24000, format="WAV", subtype="PCM_16")
    buffer.seek(0)
    amostras, taxa = sf.read(buffer, dtype="float32", always_2d=True)
    mono = amostras.mean(axis=1)
    destino = int(len(mono) * TAXA / taxa)
    mono16k = np.interp(np.linspace(0, len(mono) - 1, destino), np.arange(len(mono)), mono)
    return mono16k.astype(np.float32)


def transcrever(modelo: WhisperModel, audio: np.ndarray, prompt: str = "") -> tuple[str, float]:
    t0 = time.perf_counter()
    segmentos, _ = modelo.transcribe(
        audio,
        language="pt",
        beam_size=1,
        vad_filter=True,
        condition_on_previous_text=bool(prompt),
        initial_prompt=prompt or "Conversa em português com a assistente Mikoshi.",
    )
    texto = " ".join(s.text.strip() for s in segmentos).strip()
    return texto, (time.perf_counter() - t0) * 1000


def main() -> None:
    print("carregando large-v3-turbo na GPU...")
    modelo = WhisperModel("large-v3-turbo", device="cuda", compute_type="int8_float16")
    # aquecimento
    transcrever(modelo, np.zeros(16000, dtype=np.float32))

    for frase in FRASES:
        print(f"\n=== frase: {frase!r}")
        audio = sintetizar_pcm16(frase)
        dur = len(audio) / TAXA
        print(f"áudio sintetizado: {dur:.2f}s")

        # A) passada única
        texto_a, ms_a = transcrever(modelo, audio)
        print(f"\n[A] passada única:        {ms_a:7.1f} ms  -> {texto_a!r}")

        # B) incremental de verdade: cada pedaço de 1s sozinho, com prompt do
        # que já foi fixado. O tempo que importa é só o do ÚLTIMO pedaço.
        passo = int(CHUNK_S * TAXA)
        fixado = ""
        ultimo_ms = 0.0
        pos = 0
        while pos < len(audio):
            fim = min(pos + passo, len(audio))
            pedaco = audio[pos:fim]
            parcial, ms = transcrever(modelo, pedaco, prompt=fixado)
            fixado = (fixado + " " + parcial).strip()
            ultimo_ms = ms
            pos = fim
        print(f"[B] incremental (pedaços): último pedaço {ultimo_ms:7.1f} ms  -> {fixado!r}")

        # C) parcial só para aquecer; passada final = áudio inteiro de novo.
        # O "aquecimento" já rodou nos pedaços anteriores (mesmo call B faz
        # isso); aqui só medimos quanto custaria a passada final sobre TUDO
        # depois que os pedaços já rodaram (kernels quentes).
        pos = 0
        while pos < len(audio) - passo:
            transcrever(modelo, audio[pos : pos + passo])
            pos += passo
        texto_c, ms_c = transcrever(modelo, audio)
        print(f"[C] aquecido + final inteira: {ms_c:7.1f} ms  -> {texto_c!r}")

        # D) aquecido + final SÓ sobre o último ~1.5s, com prompt do resto.
        janela = int(1.5 * TAXA)
        contexto_audio = audio[: max(0, len(audio) - janela)]
        cauda = audio[max(0, len(audio) - janela) :]
        # prompt vem da transcrição do que já foi dito antes da cauda (~ao
        # que já estaria fixado quando o último pedaço chega)
        prompt_d = texto_a if len(contexto_audio) == 0 else transcrever(modelo, contexto_audio)[0]
        texto_cauda, ms_d = transcrever(modelo, cauda, prompt=prompt_d)
        texto_d = (prompt_d + " " + texto_cauda).strip()
        print(f"[D] aquecido + final só cauda: {ms_d:7.1f} ms  -> {texto_d!r}")


if __name__ == "__main__":
    main()
