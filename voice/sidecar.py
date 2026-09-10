"""Sidecar de voz da Mikoshi: STT na GPU + TTS, falando JSONL por stdin/stdout.

Protocolo (uma linha JSON por mensagem):

  ← {"id":"1","cmd":"transcribe","audio":"<base64 PCM16 16k mono>"}
  → {"id":"1","ok":true,"text":"que horas são","ms":220}

  Fase 8a (transcrição parcial, docs/G9-CABINE.md §4 9.8 item 2): pedaços de
  uma mesma fala, agrupados por "audioId" (não confundir com o "id" da
  mensagem, que é só correlação de pedido/resposta):

  ← {"id":"2","cmd":"transcribe_partial","audioId":"f1","audio":"<pedaço>","final":false}
  → {"id":"2","ok":true,"audioId":"f1","final":false,"parcial":"que horas","ms":40}
  ← {"id":"3","cmd":"transcribe_partial","audioId":"f1","audio":"<fala inteira>","final":true}
  → {"id":"3","ok":true,"audioId":"f1","final":true,"text":"que horas são","ms":180}

  ← {"id":"4","cmd":"speak","text":"São onze e quarenta.","engine":"piper"}
  → {"id":"2","ok":true,"audio":"<base64>","format":"wav","ms":118}

  ← {"id":"3","cmd":"ping"}          → {"id":"3","ok":true,"pong":true}

No boot emite {"event":"ready", ...} depois de carregar E aquecer o modelo —
sem o aquecimento, a primeira transcrição real custaria segundos.
Erros nunca derrubam o processo: viram {"ok":false,"erro":"..."}.
"""

import asyncio
import base64
import io
import json
import os
import sys
import threading
import time
import wave
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

import cuda_dlls

DLLS = cuda_dlls.registrar()

import numpy as np  # noqa: E402

BASE = Path(__file__).parent
MODELOS = BASE / "modelos"

MODELO_STT = os.environ.get("MIKOSHI_STT_MODEL", "large-v3-turbo")

# Fase 8a (docs/G9-CABINE.md §4 9.8 item 2, transcrição parcial). Medido em
# voice/_medir_parcial.py (2026-09-09, large-v3-turbo/GPU, 2 frases de 4-5s):
# transcrever cada pedaço de ~1s SOZINHO (streaming clássico) atropela
# palavra ("me diz que" virou "me disse... marcas") — pior demais para ser a
# transcrição definitiva. A passada única sobre o áudio inteiro continua
# sendo a única fonte do texto FINAL; os pedaços intermediários só aquecem o
# kernel da GPU e mantêm uma prévia (melhor esforço, só para a barra de voz).
# No bloco final, a passada de verdade cobre só a CAUDA (o que sobrou depois
# do último pedaço aquecido) usando o que já foi transcrito como prompt —
# mesmo texto da passada única (medido nas 2 frases), só que mais rápida
# (180ms contra 230-500ms, porque decodifica menos áudio novo).
#
# LIMITE CONHECIDO (auditoria da fase 8a, 2026-09-09, `voice/teste_parcial.py`
# real na GPU, 3 frases): numa das 3, a cauda isolada errou a ÚLTIMA palavra
# ("por voz" saiu "por voss") — a `_medir_parcial.py` só tinha testado 2
# frases e não pegou o caso. Tentado sem sucesso: aumentar o contexto
# acústico à esquerda do corte (piorou — o modelo passou a comer a última
# palavra inteira, não só errar), desligar o vad_filter na cauda (nenhuma
# diferença) e beam_size maior só na cauda (nenhuma diferença). Decodificar
# um trecho de menos de 1s isolado, sem o resto da frase como contexto, tem
# um teto de qualidade que o prompt de texto não cobre sozinho — é o
# trade-off aceito desta fase (2 de 3 frases reais bateram exatas com a
# passada única; a 3ª só errou a última palavra, não a frase toda). Se isto
# incomodar no uso real, a saída mais simples é aumentar TAXA_MINIMA_CAUDA
# (decodifica menos vezes a cauda curta, cai mais para o texto já fixado) às
# custas de fixar menos texto por pedaço.
JANELA_PARCIAL_S = 8.0  # nunca reprocessa mais que isto por pedaço: uma fala de 30s não pode ficar cada vez mais lenta
# Abaixo disto a cauda nem vale a pena decodificar de novo (a fixada já cobre
# quase tudo) — devolve só o que já está fixado. Em amostras a 16 kHz.
TAXA_MINIMA_CAUDA = int(0.2 * 16000)
LIMITE_SESSOES_PARCIAIS = 20  # trava contra vazamento: sessão sem bloco final (app fechado no meio) não deveria acumular para sempre
# Voz escolhida pelo Jean: Kokoro/Dora — feminina, PT-BR e 100% local.
ENGINE_PADRAO = os.environ.get("MIKOSHI_TTS_ENGINE", "kokoro")
VOZ_KOKORO = os.environ.get("MIKOSHI_KOKORO_VOICE", "pf_dora")
VOZ_PIPER = os.environ.get("MIKOSHI_PIPER_VOICE", "pt_BR-faber-medium")
VOZ_EDGE = os.environ.get("MIKOSHI_EDGE_VOICE", "pt-BR-FranciscaNeural")

# Ajuste de voz decidido pelo Jean de ouvido em 2026-09-09 (`voice/ajustar_kokoro.py`,
# `voice/samples/ajustes-kokoro/`): mais lenta e com um pouco de outro timbre por
# cima da base. Os dois parâmetros abaixo alimentam só a TTSKokoro.
#
# MIKOSHI_KOKORO_SPEED — `speed` de `KPipeline.__call__` (float). Padrão 0.85
# (a Kokoro em si, sem tocar em texto: ver assinatura real em ajustar_kokoro.py).
_veloc_env = os.environ.get("MIKOSHI_KOKORO_SPEED")
if _veloc_env:
    try:
        VELOCIDADE_KOKORO = float(_veloc_env)
    except ValueError:
        log_boot = f"MIKOSHI_KOKORO_SPEED inválida ({_veloc_env!r}); usando 0.85"
        print(log_boot, file=sys.stderr, flush=True)
        VELOCIDADE_KOKORO = 0.85
else:
    VELOCIDADE_KOKORO = 0.85

# MIKOSHI_KOKORO_MIX — formato "voz:peso", ex. "af_nova:0.15": soma o tensor
# dessa voz, com esse peso, sobre a base `MIKOSHI_KOKORO_VOICE`/VOZ_KOKORO (que
# fica com o peso restante, 1 - peso). Padrão "af_nova:0.15" — a mistura que o
# Jean escolheu de ouvido (85% pf_dora + 15% af_nova). Para voltar à pf_dora
# pura, apague o CONTEÚDO da variável (deixe vazia): sem voz extra, sem tensor
# para somar, sem mistura.
MISTURA_KOKORO_PADRAO = "af_nova:0.15"
MISTURA_KOKORO = os.environ.get("MIKOSHI_KOKORO_MIX", MISTURA_KOKORO_PADRAO).strip()

_escrita = threading.Lock()


def responder(payload: dict[str, Any]) -> None:
    """Escreve uma linha JSON no stdout (thread-safe)."""
    with _escrita:
        sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")
        sys.stdout.flush()


def log(msg: str) -> None:
    """Diagnóstico vai para o stderr: o stdout é só protocolo."""
    print(msg, file=sys.stderr, flush=True)


class SessaoParcial:
    """Estado de UMA fala em transcrição parcial, indexado por `audioId` (fase 8a).

    `pcm` é só a JANELA recente (até `JANELA_PARCIAL_S`) — não a fala
    inteira, para o custo de cada pedaço não crescer sem limite numa fala
    longa. `total_amostras` conta TODAS as amostras já recebidas (mesmo as
    que saíram de `pcm` pela janela) — é o relógio absoluto da fala, usado
    para saber onde `fixado` para.

    `fixado` é o texto que a passada final vai usar como prompt da cauda;
    `amostras_no_fixado` é a amostra ABSOLUTA (desde o início da fala) onde
    a cobertura de `fixado` termina — vem do timestamp da penúltima palavra
    transcrita (a ÚLTIMA nunca é fixada: pode mudar com mais áudio). Sem
    isto medido por palavra, a cauda da passada final não sabe onde
    `fixado` parou e ou perde um pedaço de áudio ou retranscreve (duplica)
    o que `fixado` já cobria — foi o que `teste_parcial.py` pegou na
    primeira versão ("Mikoshi Mikoshi Kyora são").
    """

    __slots__ = ("pcm", "total_amostras", "fixado", "amostras_no_fixado")

    def __init__(self) -> None:
        self.pcm = bytearray()
        self.total_amostras = 0
        self.fixado = ""
        self.amostras_no_fixado = 0


class STT:
    """faster-whisper na GPU, com fallback para CPU."""

    def __init__(self) -> None:
        from faster_whisper import WhisperModel

        self.dispositivo = "cuda"
        try:
            self.modelo = WhisperModel(MODELO_STT, device="cuda", compute_type="int8_float16")
        except Exception as err:  # noqa: BLE001
            log(f"GPU indisponível ({type(err).__name__}: {err}); usando CPU")
            self.dispositivo = "cpu"
            self.modelo = WhisperModel(MODELO_STT, device="cpu", compute_type="int8")

    def aquecer(self) -> float:
        """Roda uma transcrição descartável: tira o custo dos kernels do 1º uso real."""
        t0 = time.perf_counter()
        silencio = np.zeros(16000, dtype=np.float32)
        list(self.modelo.transcribe(silencio, language="pt", beam_size=1)[0])
        return (time.perf_counter() - t0) * 1000

    def _transcrever_array(self, audio: np.ndarray, prompt: str = "") -> str:
        segmentos, _ = self.modelo.transcribe(
            audio,
            language="pt",
            beam_size=1,
            vad_filter=True,  # descarta silêncio/ruído nas bordas
            # Com prompt (a cauda da passada final, ver transcrever_parcial):
            # condiciona no texto que já foi dito, senão alucina no áudio
            # curto de sempre. "Mikoshi" não existe no vocabulário comum: sem
            # a dica padrão o modelo transcreve "Nikuxi", "Micoshi" e afins.
            condition_on_previous_text=bool(prompt),
            initial_prompt=prompt or "Conversa em português com a assistente Mikoshi.",
        )
        return " ".join(s.text.strip() for s in segmentos).strip()

    def _transcrever_com_palavras(self, audio: np.ndarray) -> list:
        """Como `_transcrever_array`, mas com o timestamp de cada palavra —
        é o que deixa a passada final saber ONDE `fixado` parou (ver
        `SessaoParcial.amostras_no_fixado`), sem overlap nem buraco."""
        segmentos, _ = self.modelo.transcribe(
            audio,
            language="pt",
            beam_size=1,
            vad_filter=True,
            word_timestamps=True,
            condition_on_previous_text=False,
            initial_prompt="Conversa em português com a assistente Mikoshi.",
        )
        palavras = []
        for seg in segmentos:
            if seg.words:
                palavras.extend(seg.words)
        return palavras

    def transcrever(self, pcm16: bytes) -> str:
        audio = np.frombuffer(pcm16, dtype=np.int16).astype(np.float32) / 32768.0
        return self._transcrever_array(audio)

    def transcrever_parcial(self, sessao: SessaoParcial, pcm16: bytes, final: bool) -> dict[str, str]:
        """Um pedaço de uma fala em andamento — ver o comentário de JANELA_PARCIAL_S.

        `final=True`: `pcm16` é o ÁUDIO INTEIRO da fala (o gravador.ts manda
        o utterance completo no bloco final, não só o último pedaço) — é a
        fonte de verdade; o que os pedaços acumularam em `sessao` só decide
        o PROMPT da cauda (e onde ela começa), nunca substitui esse áudio.
        """
        if final:
            audio_total = np.frombuffer(pcm16, dtype=np.int16).astype(np.float32) / 32768.0
            if not sessao.fixado or sessao.amostras_no_fixado <= 0:
                # Fala curta demais para gerar um pedaço parcial (ou é a
                # primeira depois de a sessão anterior ter falhado): sem
                # prompt para confiar, passada única — o comportamento de
                # sempre, zero risco de qualidade.
                texto = self._transcrever_array(audio_total)
            else:
                # A cauda começa EXATAMENTE onde `fixado` parou (medido por
                # palavra) — não "os últimos N segundos": se começasse antes,
                # duplicaria o que `fixado` já cobre (foi o bug que
                # `teste_parcial.py` pegou); se começasse depois, perderia
                # áudio.
                cauda = audio_total[sessao.amostras_no_fixado :]
                if len(cauda) < TAXA_MINIMA_CAUDA:
                    texto = sessao.fixado
                else:
                    texto_cauda = self._transcrever_array(cauda, prompt=sessao.fixado)
                    texto = f"{sessao.fixado} {texto_cauda}".strip()
            return {"text": texto}

        sessao.pcm.extend(pcm16)
        sessao.total_amostras += len(pcm16) // 2  # int16 = 2 bytes/amostra
        amostras_janela = int(JANELA_PARCIAL_S * 16000) * 2
        if len(sessao.pcm) > amostras_janela:
            del sessao.pcm[:-amostras_janela]
        # Amostra absoluta (desde o início da fala) onde a janela atual
        # começa — necessário porque `sessao.pcm` pode ter perdido o começo
        # da fala pra manter o tamanho (JANELA_PARCIAL_S).
        inicio_janela = sessao.total_amostras - len(sessao.pcm) // 2
        audio = np.frombuffer(bytes(sessao.pcm), dtype=np.int16).astype(np.float32) / 32768.0
        palavras = self._transcrever_com_palavras(audio)
        parcial = " ".join(w.word.strip() for w in palavras).strip()
        if len(palavras) >= 2:
            # A ÚLTIMA palavra pode mudar com mais áudio (a próxima sílaba
            # pode completá-la de outro jeito) — só ela fica de fora do que é
            # fixado; o fim da PENÚLTIMA marca onde a cauda da passada final
            # deve começar.
            sessao.fixado = " ".join(w.word.strip() for w in palavras[:-1]).strip()
            sessao.amostras_no_fixado = inicio_janela + round(palavras[-2].end * 16000)
        else:
            sessao.fixado = ""
            sessao.amostras_no_fixado = 0
        return {"parcial": parcial}


class TTSKokoro:
    """Voz da Mikoshi: Kokoro/Dora na GPU — feminina, PT-BR, offline.

    Desde 2026-09-09 (`voice/ajustar_kokoro.py`, decisão de ouvido do Jean):
    velocidade reduzida (`VELOCIDADE_KOKORO`, padrão 0.85) e uma mistura de
    voz por cima da base (`MISTURA_KOKORO`, padrão 85% pf_dora + 15% af_nova).
    O texto continua CRU — o Jean decidiu não normalizar número/hora/sigla/
    inglês (não tocar em `paraFala()`/`sentencas.ts`).

    O tensor da mistura é carregado e somado UMA VEZ aqui no `__init__`
    (`self.voz` fica pronto para uso, seja `torch.Tensor` ou string) — nunca
    por frase: `sintetizar` só lê `self.voz` e `self.speed`, ambos fixados na
    construção. `motor_tts` (Sidecar) já cacheia uma única instância desta
    classe por processo, então isso já era verdade antes desta mudança; aqui
    é só reforçado porque agora há um carregamento de rede (hf_hub_download)
    que seria bem mais caro repetir a cada `speak`.

    Falha segura: se o tensor da mistura não carregar (voz não baixada, rede
    fora, formato do arquivo mudou), `_resolver_voz` cai para a voz base PURA
    e a Mikoshi continua falando — com o timbre antigo, não muda. Uma Mikoshi
    muda (exceção subindo, sidecar não sobe) é bem pior que uma Mikoshi
    falando com a voz de antes.
    """

    formato = "wav"

    def __init__(self, voz: str) -> None:
        import torch
        from kokoro import KPipeline

        self.dispositivo = "cuda" if torch.cuda.is_available() else "cpu"
        if self.dispositivo == "cpu":
            log("Kokoro sem GPU: a síntese ficará ~10x mais lenta")
        self.pipeline = KPipeline(
            lang_code="p",  # 'p' = português brasileiro
            repo_id="hexgrad/Kokoro-82M",
            device=self.dispositivo,
        )
        self.speed = VELOCIDADE_KOKORO
        # self.voz vira o tensor pronto (mistura) ou a string da voz pura —
        # resolvido aqui, uma vez, nunca em `sintetizar`.
        self.voz = self._resolver_voz(voz)

    @staticmethod
    def _carregar_tensor_voz(nome: str):
        """Baixa (ou lê do cache local do huggingface_hub) o tensor de UMA voz."""
        import torch
        from huggingface_hub import hf_hub_download

        caminho = hf_hub_download(repo_id="hexgrad/Kokoro-82M", filename=f"voices/{nome}.pt")
        return torch.load(caminho, weights_only=True)

    def _resolver_voz(self, base: str):
        """Monta a voz final a partir de `MISTURA_KOKORO` ("voz:peso") — ou
        devolve `base` pura se a variável estiver vazia ou se algo falhar ao
        carregar. `KPipeline.load_voice` aceita tanto uma string (nome de voz
        conhecida) quanto um `torch.FloatTensor` já pronto (devolve ele sem
        tocar) — por isso `self.voz` pode ser das duas formas."""
        if not MISTURA_KOKORO:
            log(f"TTS Kokoro: MIKOSHI_KOKORO_MIX vazia — voz pura '{base}'")
            return base
        try:
            nome_extra, peso_txt = MISTURA_KOKORO.split(":", 1)
            nome_extra = nome_extra.strip()
            peso_extra = float(peso_txt.strip())
            if not nome_extra or not (0.0 < peso_extra < 1.0):
                raise ValueError(f"formato esperado 'voz:peso' com peso em (0,1), veio {MISTURA_KOKORO!r}")
            tensor_base = self._carregar_tensor_voz(base)
            tensor_extra = self._carregar_tensor_voz(nome_extra)
            mistura = tensor_base * (1.0 - peso_extra) + tensor_extra * peso_extra
            log(f"TTS Kokoro: voz = mistura '{base}' {1 - peso_extra:.2f} + '{nome_extra}' {peso_extra:.2f}")
            return mistura
        except Exception as err:  # noqa: BLE001 — qualquer falha aqui não pode derrubar a voz
            log(
                f"TTS Kokoro: mistura '{MISTURA_KOKORO}' falhou ao carregar "
                f"({type(err).__name__}: {err}) — caindo para voz pura '{base}'"
            )
            return base

    def sintetizar(self, texto: str) -> bytes:
        import numpy as np
        import soundfile as sf

        trechos = [audio for _, _, audio in self.pipeline(texto, voice=self.voz, speed=self.speed)]
        if not trechos:
            raise RuntimeError("Kokoro não gerou áudio")
        junto = np.concatenate(trechos) if len(trechos) > 1 else trechos[0]
        buffer = io.BytesIO()
        sf.write(buffer, junto, 24000, format="WAV", subtype="PCM_16")
        return buffer.getvalue()


class TTSPiper:
    """TTS local alternativo: ~60 ms, mas só tem vozes masculinas em PT-BR."""

    formato = "wav"

    def __init__(self, voz: str) -> None:
        from piper import PiperVoice
        from piper.download_voices import download_voice

        MODELOS.mkdir(exist_ok=True)
        if not (MODELOS / f"{voz}.onnx").exists():
            log(f"baixando voz {voz}...")
            download_voice(voz, MODELOS)
        self.voz = PiperVoice.load(str(MODELOS / f"{voz}.onnx"))

    def sintetizar(self, texto: str) -> bytes:
        buffer = io.BytesIO()
        with wave.open(buffer, "wb") as wav:
            self.voz.synthesize_wav(texto, wav)
        return buffer.getvalue()


class TTSEdge:
    """TTS neural da Microsoft: mais natural, ~1,2 s, exige internet."""

    formato = "mp3"

    def __init__(self, voz: str) -> None:
        self.nome_voz = voz

    def sintetizar(self, texto: str) -> bytes:
        import edge_tts

        async def _run() -> bytes:
            pedacos = bytearray()
            async for chunk in edge_tts.Communicate(texto, self.nome_voz).stream():
                if chunk["type"] == "audio":
                    pedacos.extend(chunk["data"])
            return bytes(pedacos)

        return asyncio.run(_run())


class Sidecar:
    def __init__(self) -> None:
        self.stt = STT()
        self.tts: dict[str, Any] = {}
        self.pool = ThreadPoolExecutor(max_workers=3, thread_name_prefix="voz")
        self.sessoes_parciais: dict[str, SessaoParcial] = {}
        # O `pool` roda em várias threads: dois pedaços da MESMA sessão nunca
        # deveriam mutar `sessao.pcm`/`sessao.fixado` ao mesmo tempo. O lado
        # Node (voice.ts) já serializa por audioId antes de mandar, esta
        # trava é só a segunda linha de defesa (barata, um dict pequeno).
        self._trava_sessoes = threading.Lock()
        # Trava da síntese — ver o comentário de `_sintetizar_serializado`.
        self._trava_tts = threading.Lock()

    def motor_tts(self, engine: str) -> Any:
        """Instancia sob demanda: não paga o custo da engine que o Jean não usa."""
        if engine not in self.tts:
            if engine == "edge":
                self.tts[engine] = TTSEdge(VOZ_EDGE)
            elif engine == "piper":
                self.tts[engine] = TTSPiper(VOZ_PIPER)
            else:
                self.tts[engine] = TTSKokoro(VOZ_KOKORO)
        return self.tts[engine]

    def _sintetizar_serializado(self, motor: Any, texto: str) -> bytes:
        """Só uma síntese por vez — causa raiz de um bug provado na GPU (auditoria
        de 2026-09-09, `docs/G9-CABINE.md` §4 9.9): com `self.pool` (3 threads)
        chamando `TTSKokoro.sintetizar` ao mesmo tempo para sentenças em rajada
        (`falarSentenca` em index.ts manda `void falar(sentenca)` sem esperar a
        anterior), a ORDEM de entrega saiu embaralhada (mandado 1..6, chegou
        2,3,1,4,5,6 numa rodada e 1,3,2,4,6,5 noutra) e uma sentença MORREU com
        `RuntimeError: number of lines in input and output must be equal, we
        have: input=3, output=4` — as duas vêm de duas threads pisando no MESMO
        `KPipeline` (`TTSKokoro.__init__` guarda uma única instância reusada por
        todas as chamadas; a lib não promete thread-safety nela). Serializado, o
        mesmo experimento (6 sentenças): zero erros, ordem correta.

        `TTSPiper` entra na trava também: embora `onnxruntime` tolere chamadas
        concorrentes de `session.run`, `PiperVoice.phonemize` guarda cache de
        fonemizador em `self` via `setattr` (chinês/hebraico/japonês) sem trava
        própria, e o próprio caminho de espeak (o do PT-BR) já precisa de UM
        lock global dentro da lib (`_ESPEAK_PHONEMIZER_LOCK`, ver
        `piper/voice.py`) — sinal de que o autor não considera concorrência seu
        problema resolvido. Não vale a pena confiar em sorte com um motor que a
        própria lib trata como sensível.

        `TTSEdge` fica DE FORA de propósito (motor comprovadamente sem estado
        compartilhado): `sintetizar` só lê `self.nome_voz` (string imutável,
        nunca escrita depois do `__init__`) e cria um `edge_tts.Communicate` NOVO
        a cada chamada — não há nada para uma segunda chamada corromper.
        Serializar ele junto não mudaria corretude, só faria fila de rede (I/O)
        sem necessidade.

        STT (`transcribe`/`transcribe_partial`) não passa por esta trava: é
        outro motor (faster-whisper), sem estado em comum com o TTS — travar os
        dois juntos destruiria o ganho de latência da transcrição parcial (fase
        8a, docs/G9-CABINE.md §4 9.8 item 2), que depende de STT e TTS rodando
        em paralelo (ela ouve enquanto ainda fala, e vice-versa).
        """
        if isinstance(motor, TTSEdge):
            return motor.sintetizar(texto)
        with self._trava_tts:
            return motor.sintetizar(texto)

    def tratar(self, req: dict[str, Any]) -> None:
        rid = req.get("id")
        cmd = req.get("cmd")
        t0 = time.perf_counter()
        try:
            if cmd == "ping":
                responder({"id": rid, "ok": True, "pong": True})
                return

            if cmd == "transcribe":
                pcm = base64.b64decode(req.get("audio", ""))
                texto = self.stt.transcrever(pcm)
                responder(
                    {
                        "id": rid,
                        "ok": True,
                        "text": texto,
                        "ms": round((time.perf_counter() - t0) * 1000),
                    }
                )
                return

            if cmd == "transcribe_partial":
                audio_id = req.get("audioId")
                final = bool(req.get("final"))
                if not audio_id:
                    responder({"id": rid, "ok": False, "erro": "audioId ausente"})
                    return
                pcm = base64.b64decode(req.get("audio", ""))
                with self._trava_sessoes:
                    sessao = self.sessoes_parciais.get(audio_id)
                    if sessao is None:
                        if len(self.sessoes_parciais) >= LIMITE_SESSOES_PARCIAIS:
                            # Sessão mais velha nunca fechou (app derrubado no
                            # meio de uma fala, por exemplo): descarta ela em
                            # vez de crescer para sempre. dict preserva ordem
                            # de inserção desde o Python 3.7.
                            mais_velha = next(iter(self.sessoes_parciais))
                            del self.sessoes_parciais[mais_velha]
                            log(f"sessão parcial '{mais_velha}' descartada (limite de {LIMITE_SESSOES_PARCIAIS})")
                        sessao = SessaoParcial()
                        self.sessoes_parciais[audio_id] = sessao
                    if final:
                        del self.sessoes_parciais[audio_id]
                resultado = self.stt.transcrever_parcial(sessao, pcm, final)
                responder(
                    {
                        "id": rid,
                        "ok": True,
                        "audioId": audio_id,
                        "final": final,
                        "ms": round((time.perf_counter() - t0) * 1000),
                        **resultado,
                    }
                )
                return

            if cmd == "speak":
                texto = (req.get("text") or "").strip()
                if not texto:
                    responder({"id": rid, "ok": False, "erro": "texto vazio"})
                    return
                motor = self.motor_tts(req.get("engine") or ENGINE_PADRAO)
                audio = self._sintetizar_serializado(motor, texto)
                responder(
                    {
                        "id": rid,
                        "ok": True,
                        "audio": base64.b64encode(audio).decode("ascii"),
                        "format": motor.formato,
                        "ms": round((time.perf_counter() - t0) * 1000),
                    }
                )
                return

            responder({"id": rid, "ok": False, "erro": f"comando desconhecido: {cmd}"})

        except Exception as err:  # noqa: BLE001
            log(f"erro em {cmd}: {type(err).__name__}: {err}")
            responder({"id": rid, "ok": False, "erro": f"{type(err).__name__}: {err}"})

    def aquecer_tts(self) -> float:
        """Carrega e exercita a engine padrão: sem isso, a 1ª fala custaria ~2 s."""
        t0 = time.perf_counter()
        try:
            self._sintetizar_serializado(self.motor_tts(ENGINE_PADRAO), "Pronta.")
        except Exception as err:  # noqa: BLE001
            log(f"aquecimento do TTS falhou: {type(err).__name__}: {err}")
        return (time.perf_counter() - t0) * 1000

    def rodar(self) -> None:
        aquecimento = self.stt.aquecer()
        aquecimento_tts = self.aquecer_tts()
        responder(
            {
                "event": "ready",
                "stt": MODELO_STT,
                "device": self.stt.dispositivo,
                "warmup_ms": round(aquecimento),
                "tts_engine": ENGINE_PADRAO,
                "tts_warmup_ms": round(aquecimento_tts),
                "cuda_dlls": len(DLLS),
            }
        )

        for linha in sys.stdin:
            linha = linha.strip()
            if not linha:
                continue
            try:
                req = json.loads(linha)
            except json.JSONDecodeError as err:
                responder({"ok": False, "erro": f"JSON inválido: {err}"})
                continue
            # Em paralelo: uma síntese longa não pode travar a próxima transcrição.
            self.pool.submit(self.tratar, req)


if __name__ == "__main__":
    Sidecar().rodar()
