# -*- coding: utf-8 -*-
"""Três experimentos para melhorar a voz da Kokoro sem trocar de modelo.

O Jean acha a voz robótica. A investigação anterior mostrou dois pontos:

    1. `TTSKokoro.sintetizar` (voice/sidecar.py) chama `self.pipeline(texto,
       voice=self.voz)` e mais nada — `speed`, `split_pattern` e mistura de
       voz ficam no padrão da lib.
    2. `paraFala()` (src/main/sentencas.ts) limpa markdown mas não normaliza
       nada do que faz um conversor grafema-fonema errar (número, hora,
       dinheiro, código, sigla, palavra técnica em inglês).

Este script mede os três ajustes candidatos, sem tocar no modelo:

    1. Velocidade — `speed=` em `KPipeline.__call__` (1.0 / 0.9 / 0.85).
    2. Mistura de vozes — soma pesada de tensores `voices/*.pt`, sempre com
       `pf_dora` como base.
    3. Texto normalizado — um normalizador de teste (número, hora, dinheiro,
       código, sigla, inglês aportuguesado) aplicado antes do G2P.

Roda no venv de PRODUÇÃO (voice/.venv) só para LER: Kokoro e num2words já
estavam instalados lá, então nada nesta rodada instala ou toca em
requirements.txt.

Uso:
    voice/.venv/Scripts/python.exe voice/ajustar_kokoro.py

Gera em voice/samples/ajustes-kokoro/:
    <id>-00-original.wav          — frase crua, pf_dora, speed 1.0 (a base)
    <id>-vel-090.wav / -085.wav   — experimento 1 (frases 1-6)
    <id>-mix-<rotulo>.wav         — experimento 2 (frases 1-6)
    <id>-normalizado.wav          — experimento 3 (frases 1-9, quando o texto
                                     normalizado difere do cru)
    relatorio.json                — latência, duração, parâmetros, por variante
    ouvir.html                    — escrito à parte (não por este script)
"""

import gc
import json
import re
import sys
import time
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
from huggingface_hub import hf_hub_download
from kokoro import KPipeline
from num2words import num2words

# Console do Windows costuma estar em cp1252; forçamos utf-8 para não
# quebrar em acento no meio de um print.
sys.stdout.reconfigure(encoding="utf-8")
sys.stderr.reconfigure(encoding="utf-8")

BASE = Path(__file__).parent
OUT = BASE / "samples" / "ajustes-kokoro"
SR = 24000
REPO_ID = "hexgrad/Kokoro-82M"
VOZ = "pf_dora"

# As mesmas 6 frases de voice/comparar_qwen.py (mesma fonte, para os três
# experimentos falarem a mesma língua que o comparativo Kokoro x Qwen já
# feito).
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

# Frases novas carregadas do vocabulário do pedido do Jean (número, hora,
# dinheiro, código, sigla, inglês técnico) — só para o experimento 3, porque
# nenhuma das 6 originais tem esses padrões.
FRASES_VOCABULARIO = [
    {
        "id": 7,
        "texto": "O deploy da branch passou, o commit ficou em BR-277 e custou US$ 31,70 às 15h.",
    },
    {"id": 8, "texto": "Subi via SSH na VPS, a API respondeu em 638 milissegundos."},
    {"id": 9, "texto": "Fiz o merge, o push falhou, e o log da DKT mostrou 3 erros no build."},
]

TODAS_AS_FRASES = FRASES + FRASES_VOCABULARIO


def log(msg: str) -> None:
    print(msg, flush=True)


# --------------------------------------------------------------------------
# Experimento 3 — normalizador de teste
# --------------------------------------------------------------------------

# Pronúncia aportuguesada das palavras técnicas em inglês que ela usa o dia
# inteiro (persona fica em ponte/persona.md). É um chute experimental — o
# Jean é quem julga se soa melhor ou pior que a palavra em inglês crua.
PALAVRAS_INGLESAS = {
    "deploy": "diplói",
    "commit": "comít",
    "branch": "brântchi",
    "build": "bíldi",
    "log": "lógui",
    "merge": "mérdgi",
    "push": "puchi",
}

# Siglas que aparecem no vocabulário do dia a dia (fora as que já vêm com
# número colado, tipo "BR-277", tratadas por outra regra).
SIGLAS_SOLTAS = ("VPS", "SSH", "DKT", "API")


def normalizar(texto: str) -> tuple[str, list[dict]]:
    """Converte número, hora, dinheiro, código e sigla para extenso, e
    aportuguesa a pronúncia de palavras técnicas em inglês. Devolve o texto
    normalizado e a lista de substituições feitas (para o relatório dizer
    qual regra pegou em qual frase — a atribuição que o Jean precisa para
    decidir o que vira código em sentencas.ts)."""
    substituicoes: list[dict] = []
    t = texto

    # 1. Dinheiro: "US$ 31,70" -> "trinta e um dólares e setenta centavos".
    # Tem que vir antes da regra de número solto, senão os dígitos são
    # consumidos pela regra genérica antes de chegar aqui.
    def _dinheiro(m: re.Match) -> str:
        reais, centavos = int(m.group(1)), int(m.group(2))
        partes = [
            num2words(reais, lang="pt_BR") + (" dólar" if reais == 1 else " dólares")
        ]
        if centavos:
            partes.append(
                "e " + num2words(centavos, lang="pt_BR") + (" centavo" if centavos == 1 else " centavos")
            )
        saida = " ".join(partes)
        substituicoes.append({"de": m.group(0), "para": saida, "regra": "dinheiro"})
        return saida

    t = re.sub(r"US\$\s?(\d+),(\d+)", _dinheiro, t)

    # 2. Hora: "15h" -> "quinze horas"; "15h30" -> "quinze horas e trinta minutos".
    def _hora(m: re.Match) -> str:
        h = int(m.group(1))
        minutos = m.group(2)
        saida = num2words(h, lang="pt_BR") + " horas"
        if minutos:
            saida += " e " + num2words(int(minutos), lang="pt_BR") + " minutos"
        substituicoes.append({"de": m.group(0), "para": saida, "regra": "hora"})
        return saida

    t = re.sub(r"\b(\d{1,2})h(\d{2})?\b", _hora, t)

    # 3. Código tipo "BR-277": letras separadas (o jeito que rodovia se lê
    # em voz alta) + número por extenso.
    def _codigo(m: re.Match) -> str:
        letras, numero = m.group(1), m.group(2)
        saida = " ".join(letras) + " " + num2words(int(numero), lang="pt_BR")
        substituicoes.append({"de": m.group(0), "para": saida, "regra": "codigo"})
        return saida

    t = re.sub(r"\b([A-Z]{2,4})-(\d+)\b", _codigo, t)

    # 4. Siglas soltas (sem número colado): cada letra separada, para o G2P
    # não tentar ler como se fosse uma palavra ("vps" rimando com algo).
    def _sigla(m: re.Match) -> str:
        saida = " ".join(m.group(0))
        substituicoes.append({"de": m.group(0), "para": saida, "regra": "sigla"})
        return saida

    t = re.sub(r"\b(?:" + "|".join(SIGLAS_SOLTAS) + r")\b", _sigla, t)

    # 5. Palavras técnicas em inglês -> pronúncia aportuguesada (chute a
    # validar de ouvido).
    def _ingles(m: re.Match) -> str:
        chave = m.group(0).lower()
        saida = PALAVRAS_INGLESAS[chave]
        substituicoes.append({"de": m.group(0), "para": saida, "regra": "ingles"})
        return saida

    padrao_ingles = r"\b(" + "|".join(PALAVRAS_INGLESAS) + r")\b"
    t = re.sub(padrao_ingles, _ingles, t, flags=re.IGNORECASE)

    # 6. Números soltos que sobraram (depois de dinheiro/hora/código já
    # terem consumido os dígitos que tinham regra própria).
    def _numero(m: re.Match) -> str:
        saida = num2words(int(m.group(0)), lang="pt_BR")
        substituicoes.append({"de": m.group(0), "para": saida, "regra": "numero"})
        return saida

    t = re.sub(r"\b\d+\b", _numero, t)

    return t, substituicoes


# --------------------------------------------------------------------------
# Experimento 2 — mistura de vozes (tensores voices/*.pt)
# --------------------------------------------------------------------------

# Kokoro mistura vozes só com peso IGUAL quando você passa "voz1,voz2" pro
# load_voice (torch.mean). Para pesar diferente, carregamos os tensores à
# mão e fazemos a combinação linear nós mesmos, depois passamos o tensor
# resultante direto em `voice=` — KPipeline.load_voice aceita torch.FloatTensor
# e devolve ele sem tocar (kokoro/pipeline.py, método load_voice).
#
# Cada mistura tem pf_dora como base. As duas primeiras são masculinas em
# PT-BR (pm_alex, pm_santa) — o pedido do Jean prevê que isso pode soar
# absurdo; as duas últimas testam a alternativa que ele sugeriu: vozes de
# OUTRO idioma com timbre potencialmente próximo (ef_dora é a voz "Dora" em
# espanhol — mesmo nome, hipótese de mesmo locutor/timbre de origem; af_nova
# é uma voz feminina em inglês americano, adicionada como segunda tentativa
# cross-idioma com peso bem menor por prudência).
MISTURAS = [
    {"rotulo": "pmalex-70-30", "vozes": [("pf_dora", 0.7), ("pm_alex", 0.3)]},
    {"rotulo": "pmsanta-70-30", "vozes": [("pf_dora", 0.7), ("pm_santa", 0.3)]},
    {"rotulo": "efdora-70-30", "vozes": [("pf_dora", 0.7), ("ef_dora", 0.3)]},
    {"rotulo": "afnova-85-15", "vozes": [("pf_dora", 0.85), ("af_nova", 0.15)]},
]


def carregar_tensor_voz(nome_voz: str) -> torch.Tensor:
    caminho = hf_hub_download(repo_id=REPO_ID, filename=f"voices/{nome_voz}.pt")
    return torch.load(caminho, weights_only=True)


def montar_mistura(vozes_pesos: list[tuple[str, float]]) -> torch.Tensor:
    soma = None
    for nome, peso in vozes_pesos:
        pack = carregar_tensor_voz(nome) * peso
        soma = pack if soma is None else soma + pack
    return soma


# --------------------------------------------------------------------------
# Geração e medição
# --------------------------------------------------------------------------


def gerar(pipeline: KPipeline, texto: str, voice, speed: float = 1.0):
    t0 = time.perf_counter()
    trechos = [audio for _, _, audio in pipeline(texto, voice=voice, speed=speed)]
    dt_ms = (time.perf_counter() - t0) * 1000
    if not trechos:
        raise RuntimeError(f"Kokoro não gerou áudio para: {texto!r}")
    audio = np.concatenate(trechos) if len(trechos) > 1 else trechos[0]
    duracao_s = round(len(audio) / SR, 3)
    return audio, round(dt_ms), duracao_s


def salvar(nome: str, audio) -> Path:
    caminho = OUT / nome
    sf.write(str(caminho), audio, SR, subtype="PCM_16")
    return caminho


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for antigo in OUT.glob("*.wav"):
        antigo.unlink()

    dispositivo = "cuda" if torch.cuda.is_available() else "cpu"
    if dispositivo == "cpu":
        log("AVISO: sem CUDA disponível — rodando na CPU, vai ficar bem mais lento.")

    log(f"== carregando pipeline (lang_code='p', device={dispositivo}) ==")
    if dispositivo == "cuda":
        torch.cuda.reset_peak_memory_stats()
    t0 = time.perf_counter()
    pipeline = KPipeline(lang_code="p", repo_id=REPO_ID, device=dispositivo)
    ms_carregar = round((time.perf_counter() - t0) * 1000)
    pico_vram_mb = (
        round(torch.cuda.max_memory_allocated() / 1024 / 1024) if dispositivo == "cuda" else None
    )
    log(f"  pronto em {ms_carregar} ms, pico de VRAM {pico_vram_mb} MB")

    resultados: list[dict] = []

    # ---------- baseline: original, cru, pf_dora, speed 1.0 ----------
    log("\n== baseline (original, cru, pf_dora, speed 1.0) — frases 1-9 ==")
    for f in TODAS_AS_FRASES:
        audio, ms, dur = gerar(pipeline, f["texto"], VOZ, speed=1.0)
        nome = f"{f['id']}-00-original.wav"
        salvar(nome, audio)
        log(f"  {f['id']}  {ms:6d} ms  ({dur}s de áudio)  -> {nome}")
        resultados.append(
            {
                "id": f["id"],
                "experimento": "baseline",
                "variante": "original",
                "arquivo": nome,
                "texto": f["texto"],
                "parametros": {"voz": VOZ, "speed": 1.0, "normalizado": False},
                "ms_geracao": ms,
                "duracao_audio_s": dur,
            }
        )

    # ---------- experimento 1: velocidade (frases 1-6) ----------
    log("\n== experimento 1: velocidade (0.9 e 0.85) — frases 1-6 ==")
    for f in FRASES:
        for speed in (0.9, 0.85):
            audio, ms, dur = gerar(pipeline, f["texto"], VOZ, speed=speed)
            nome = f"{f['id']}-vel-{int(speed * 100):03d}.wav"
            salvar(nome, audio)
            log(f"  {f['id']}  speed={speed}  {ms:6d} ms  ({dur}s)  -> {nome}")
            resultados.append(
                {
                    "id": f["id"],
                    "experimento": "velocidade",
                    "variante": f"speed_{speed}",
                    "arquivo": nome,
                    "texto": f["texto"],
                    "parametros": {"voz": VOZ, "speed": speed, "normalizado": False},
                    "ms_geracao": ms,
                    "duracao_audio_s": dur,
                }
            )

    # ---------- experimento 2: mistura de vozes (frases 1-6) ----------
    log("\n== experimento 2: mistura de vozes — frases 1-6 ==")
    misturas_ok: list[dict] = []
    for mistura in MISTURAS:
        rotulo = mistura["rotulo"]
        try:
            tensor = montar_mistura(mistura["vozes"])
        except Exception as err:  # noqa: BLE001
            log(f"  mistura {rotulo} FALHOU ao carregar tensores: {type(err).__name__}: {err}")
            resultados.append(
                {
                    "id": None,
                    "experimento": "mistura_de_vozes",
                    "variante": rotulo,
                    "arquivo": None,
                    "erro": f"{type(err).__name__}: {err}",
                    "parametros": {"vozes": mistura["vozes"]},
                }
            )
            continue
        misturas_ok.append(mistura)
        for f in FRASES:
            audio, ms, dur = gerar(pipeline, f["texto"], tensor, speed=1.0)
            nome = f"{f['id']}-mix-{rotulo}.wav"
            salvar(nome, audio)
            log(f"  {f['id']}  mix={rotulo}  {ms:6d} ms  ({dur}s)  -> {nome}")
            resultados.append(
                {
                    "id": f["id"],
                    "experimento": "mistura_de_vozes",
                    "variante": rotulo,
                    "arquivo": nome,
                    "texto": f["texto"],
                    "parametros": {"vozes": mistura["vozes"], "speed": 1.0},
                    "ms_geracao": ms,
                    "duracao_audio_s": dur,
                }
            )
        del tensor
        gc.collect()

    # ---------- experimento 3: texto normalizado (frases 1-9) ----------
    log("\n== experimento 3: texto normalizado — frases 1-9 ==")
    substituicoes_por_frase: dict[str, list] = {}
    for f in TODAS_AS_FRASES:
        texto_normalizado, substituicoes = normalizar(f["texto"])
        substituicoes_por_frase[str(f["id"])] = substituicoes
        if texto_normalizado == f["texto"]:
            log(f"  {f['id']}  sem termo para normalizar (texto igual ao cru)")
            resultados.append(
                {
                    "id": f["id"],
                    "experimento": "texto_normalizado",
                    "variante": "normalizado",
                    "arquivo": None,
                    "texto": f["texto"],
                    "texto_normalizado": texto_normalizado,
                    "substituicoes": [],
                    "nota": "idêntico ao cru — não gerado de novo",
                }
            )
            continue
        audio, ms, dur = gerar(pipeline, texto_normalizado, VOZ, speed=1.0)
        nome = f"{f['id']}-normalizado.wav"
        salvar(nome, audio)
        log(f"  {f['id']}  {ms:6d} ms  ({dur}s)  -> {nome}")
        log(f"        cru:         {f['texto']}")
        log(f"        normalizado: {texto_normalizado}")
        for s in substituicoes:
            log(f"        [{s['regra']}] {s['de']!r} -> {s['para']!r}")
        resultados.append(
            {
                "id": f["id"],
                "experimento": "texto_normalizado",
                "variante": "normalizado",
                "arquivo": nome,
                "texto": f["texto"],
                "texto_normalizado": texto_normalizado,
                "substituicoes": substituicoes,
                "parametros": {"voz": VOZ, "speed": 1.0, "normalizado": True},
                "ms_geracao": ms,
                "duracao_audio_s": dur,
            }
        )

    # ---------- relatório ----------
    def versoes_pacotes() -> dict:
        import importlib.metadata as metadata

        import kokoro

        out = {"kokoro": getattr(kokoro, "__version__", None)}
        for pacote in ("torch", "num2words", "soundfile", "numpy", "huggingface_hub"):
            try:
                mod = __import__(pacote)
                out[pacote] = getattr(mod, "__version__", None)
            except Exception:  # noqa: BLE001
                out[pacote] = None
            if not out[pacote]:
                try:
                    out[pacote] = metadata.version(pacote)
                except Exception:  # noqa: BLE001
                    out[pacote] = "desconhecida"
        return out

    relatorio = {
        "gerado_em": time.strftime("%Y-%m-%d %H:%M:%S"),
        "dispositivo": dispositivo,
        "ms_carregar_pipeline": ms_carregar,
        "pico_vram_mb_pipeline": pico_vram_mb,
        "voz_base": VOZ,
        "frases": FRASES,
        "frases_vocabulario": FRASES_VOCABULARIO,
        "misturas_testadas": MISTURAS,
        "misturas_carregadas_com_sucesso": [m["rotulo"] for m in misturas_ok],
        "substituicoes_por_frase": substituicoes_por_frase,
        "versoes_pacotes": versoes_pacotes(),
        "resultados": resultados,
    }
    (OUT / "relatorio.json").write_text(
        json.dumps(relatorio, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    log(f"\nrelatório em {OUT / 'relatorio.json'}")
    log(f"áudios em {OUT}")


if __name__ == "__main__":
    main()
