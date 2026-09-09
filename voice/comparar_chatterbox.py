"""Comparativo de voz Kokoro x Chatterbox Multilingual — candidata a trocar a
voz de hoje (pf_dora, Kokoro 82M). Pedido do Jean: ouvir antes de decidir.

Roda no venv NOVO (`voice/.venv-chatterbox`), separado do venv de produção
(`voice/.venv`) e do `.venv-qwen` do comparativo anterior — mesma regra dos
dois: não arriscar a build de torch que já faz a Mikoshi falar hoje. A parte
da Kokoro deste comparativo roda como SUBPROCESSO no venv original
(`_kokoro_render.py`), pelo mesmo motivo, e também fornece a amostra de
referência para o clone (frase 2, ~5-10s de áudio).

Uso:
    voice/.venv-chatterbox/Scripts/python.exe voice/comparar_chatterbox.py

Gera em voice/samples/comparativo-chatterbox/:
    frase<n>-a-kokoro.wav              — Kokoro/pf_dora, a voz de hoje
    frase<n>-b-chatterbox-clone.wav     — Chatterbox, clone da pf_dora, exagero 0.5 (padrão)
    frase<n>-c-chatterbox-seca.wav      — idem, exagero 0.3 (seca/neutra)
    frase<n>-d-chatterbox-alta.wav      — idem, exagero 0.8, cfg_weight 0.3 (animada)
    relatorio.json                      — latência, VRAM, tamanho, versões
    LEIA-ME.md                          — como ouvir e a tabela (gerado à parte)
    reconhecimento/*.wav                — bônus: frases fixas do "Reconhecimento
                                           imediato" (ponte/persona.md), na melhor
                                           variante, se sobrar tempo no orçamento

Sobre a variante Turbo: não existe Chatterbox-Turbo multilíngue (Turbo e Nano
são só inglês, 350M/110M — README do projeto, set/2026). Para português a
única opção da família é o modelo Multilingual (500M). O README também
descreve uma versão V3 mais nova (`t3_model="v3"`), mas o pacote publicado no
PyPI (`chatterbox-tts` 0.1.7, o mais recente hoje) ainda não expõe esse
parâmetro — `from_pretrained()` carrega direto o checkpoint V2
(`t3_mtl23ls_v2.safetensors`). Ou seja: o que este script mede é a
Multilingual V2, não a V3 anunciada. Isso está registrado no relatório e no
LEIA-ME para não passar em silêncio pela instrução original do Jean.

Se o Chatterbox não instalar/rodar, o script grava o que conseguiu (a Kokoro
sozinha) e registra o erro em relatorio.json — não trava o comparativo.
"""

import gc
import json
import subprocess
import sys
import time
from pathlib import Path

BASE = Path(__file__).parent
OUT = BASE / "samples" / "comparativo-chatterbox"
OUT_RECONHECIMENTO = OUT / "reconhecimento"
PYTHON_KOKORO = BASE / ".venv" / "Scripts" / "python.exe"

# As mesmas 6 frases de voice/comparar_qwen.py (lidas de lá, não redigitadas
# — para não haver duas cópias da mesma lista que podem desalinhar).
sys.path.insert(0, str(BASE))
from comparar_qwen import FRASES, ID_REFERENCIA  # noqa: E402

VOZ_KOKORO = "pf_dora"
IDIOMA_CHATTERBOX = "pt"
# O pacote `chatterbox-tts` publicado no PyPI (0.1.7, o mais recente hoje) ainda
# não expõe o parâmetro `t3_model` do README do GitHub (que seleciona V2/V3) —
# `from_pretrained(device)` carrega direto o checkpoint fixo `t3_mtl23ls_v2.safetensors`.
# Ou seja: o que este comparativo mede é a Multilingual **V2**, não a V3 mais
# nova anunciada no README; registrado no relatório para não passar em silêncio.
T3_MODEL = "v2 (fixo no pacote 0.1.7 do PyPI; from_pretrained não aceita t3_model)"

# Variantes (b)/(c)/(d): mesma referência (clone da pf_dora), variando só o
# exagero/cfg_weight — para o Jean ouvir o alcance de emoção mantendo o timbre.
# Valores de (d) seguem a recomendação do README do projeto para fala expressiva/
# dramática ("lower cfg_weight ~0.3, exaggeration ~0.7 ou mais"); (b) e (c) usam
# o padrão do projeto (exaggeration=0.5, cfg_weight=0.5) e uma redução para "seca".
VARIANTES_CHATTERBOX = [
    {"sufixo": "b-chatterbox-clone", "exaggeration": 0.5, "cfg_weight": 0.5, "rotulo": "clone (padrão)"},
    {"sufixo": "c-chatterbox-seca", "exaggeration": 0.3, "cfg_weight": 0.5, "rotulo": "seca/neutra"},
    {"sufixo": "d-chatterbox-alta", "exaggeration": 0.8, "cfg_weight": 0.3, "rotulo": "animada"},
]

# Frases fixas do "Reconhecimento imediato" (ponte/persona.md) — bônus, só se
# sobrar tempo no orçamento de 45 min do comparativo.
FRASES_RECONHECIMENTO = [
    "Deixa eu ver.",
    "Um segundo.",
    "Olhando aqui.",
    "Só um instante.",
    "Vou checar isso.",
    "Espera aí.",
    "Deixa eu conferir.",
    "Um instantinho.",
    "Já te falo.",
    "Dando uma olhada.",
    "Deixa eu confirmar.",
    "Vendo agora.",
]
VARIANTE_RECONHECIMENTO = VARIANTES_CHATTERBOX[0]  # a "clone (padrão)" — mais neutra para frases curtas de espera


def log(msg: str) -> None:
    print(msg, flush=True)


def vram_livre_mb() -> float | None:
    """Lê a VRAM livre via nvidia-smi antes de carregar qualquer modelo — o
    app Electron do Jean está rodando e ocupa GPU; isto é só um registro,
    não uma decisão automática (a decisão de parar é do script, mas o número
    cru vai para o relatório)."""
    try:
        proc = subprocess.run(
            ["nvidia-smi", "--query-gpu=memory.free", "--format=csv,noheader,nounits"],
            capture_output=True, text=True, timeout=10,
        )
        return float(proc.stdout.strip().splitlines()[0])
    except Exception:  # noqa: BLE001
        return None


def rodar_kokoro(frases: list[dict]) -> dict:
    """Gera as frases pedidas pela Kokoro, como subprocesso do venv original."""
    log(f"== Kokoro (voice/.venv, {VOZ_KOKORO}) ==")
    pedido = OUT / "_pedido_kokoro.json"
    pedido.parent.mkdir(parents=True, exist_ok=True)
    pedido.write_text(
        json.dumps({"frases": frases, "voz": VOZ_KOKORO}, ensure_ascii=False),
        encoding="utf-8",
    )
    t0 = time.perf_counter()
    proc = subprocess.run(
        [str(PYTHON_KOKORO), str(BASE / "_kokoro_render.py"), str(pedido)],
        capture_output=True, text=True, encoding="utf-8",
    )
    dt = (time.perf_counter() - t0) * 1000
    pedido.unlink(missing_ok=True)

    if proc.returncode != 0:
        log(f"  FALHOU (ver stderr): {proc.stderr[-2000:]}")
        return {"erro": proc.stderr[-4000:], "ms_processo_total": round(dt)}

    dados = json.loads(proc.stdout.strip().splitlines()[-1])
    dados["ms_processo_total"] = round(dt)

    import base64

    for r in dados["resultados"]:
        wav = base64.b64decode(r.pop("wav_base64"))
        caminho = OUT / f"frase{r['id']}-a-kokoro.wav"
        caminho.write_bytes(wav)
        log(f"  {r['id']}  {r['ms_total']:6.0f} ms  ({r['duracao_audio_s']}s de áudio)  -> {caminho.name}")
    return dados


def tamanho_repo_mb(repo_id: str) -> float | None:
    try:
        from huggingface_hub import scan_cache_dir

        info = scan_cache_dir()
        for repo in info.repos:
            if repo.repo_id == repo_id:
                return round(repo.size_on_disk / 1024 / 1024, 1)
    except Exception as err:  # noqa: BLE001
        log(f"  (não consegui medir tamanho de {repo_id}: {err})")
    return None


def versoes_pacotes() -> dict:
    import importlib.metadata as metadata

    versoes = {}
    for pacote in ("torch", "torchaudio", "chatterbox-tts", "transformers", "soundfile", "huggingface_hub", "numpy", "librosa"):
        try:
            versoes[pacote] = metadata.version(pacote)
        except Exception:  # noqa: BLE001
            versoes[pacote] = "desconhecida"
    return versoes


def _salvar_wav(caminho: Path, wav, sr: int) -> None:
    import torchaudio as ta

    caminho.parent.mkdir(parents=True, exist_ok=True)
    ta.save(str(caminho), wav, sr)


def rodar_chatterbox(referencia_wav: Path, frases: list[dict]) -> dict:
    """Carrega o Chatterbox Multilingual uma vez, prepara a referência (clone
    da pf_dora) uma vez, e gera as 3 variantes (b/c/d) para cada frase —
    variando só exagero/cfg_weight, sem reembutir a referência a cada frase
    (o custo de "aprender" a voz é medido separado, como o carregar do
    modelo; o custo por turno é só o texto->áudio)."""
    import torch

    resultado: dict = {"resultados": [], "erro": None, "vram_livre_antes_mb": vram_livre_mb()}
    usa_cuda = torch.cuda.is_available()
    if not usa_cuda:
        resultado["erro"] = "CUDA indisponível neste venv (torch.cuda.is_available() == False)"
        log(f"  {resultado['erro']}")
        return resultado

    try:
        from chatterbox.mtl_tts import ChatterboxMultilingualTTS
    except Exception as err:  # noqa: BLE001
        resultado["erro"] = f"import de chatterbox.mtl_tts falhou: {type(err).__name__}: {err}"
        log(f"  {resultado['erro']}")
        return resultado

    log(f"== Chatterbox Multilingual (t3_model={T3_MODEL}) ==")
    modelo = None
    try:
        torch.cuda.reset_peak_memory_stats()
        t0 = time.perf_counter()
        modelo = ChatterboxMultilingualTTS.from_pretrained(device="cuda")
        ms_carregar = (time.perf_counter() - t0) * 1000
        resultado["ms_carregar_modelo"] = round(ms_carregar)
        resultado["pico_vram_carregar_mb"] = round(torch.cuda.max_memory_allocated() / 1024 / 1024)
        resultado["tamanho_repo_mb"] = tamanho_repo_mb("ResembleAI/chatterbox")
        log(f"  modelo carregado em {ms_carregar:.0f} ms")

        # Prepara a referência (clone da pf_dora) uma vez, com o exagero padrão;
        # os generate() seguintes só trocam emotion_adv (barato, sem reembutir).
        t0 = time.perf_counter()
        modelo.prepare_conditionals(str(referencia_wav), exaggeration=VARIANTES_CHATTERBOX[0]["exaggeration"])
        ms_preparar_ref = (time.perf_counter() - t0) * 1000
        resultado["ms_preparar_referencia"] = round(ms_preparar_ref)
        resultado["pico_vram_preparar_ref_mb"] = round(torch.cuda.max_memory_allocated() / 1024 / 1024)
        log(f"  referência (clone pf_dora) preparada em {ms_preparar_ref:.0f} ms")

        # Aquecimento: a 1ª chamada a generate() paga o custo de compilar/
        # escolher kernels CUDA (visto no smoke test: ~14s numa frase de <1s de
        # áudio). Um sidecar real pagaria isso uma vez, ao iniciar — não no
        # primeiro turno do Jean — então mede-se aqui, fora da tabela por frase,
        # para os números "por frase" refletirem o regime estável (o que o
        # Jean sentiria turno a turno).
        t0 = time.perf_counter()
        modelo.generate("Aquecimento.", language_id=IDIOMA_CHATTERBOX)
        ms_aquecimento = (time.perf_counter() - t0) * 1000
        resultado["ms_aquecimento_gpu"] = round(ms_aquecimento)
        log(f"  aquecimento (1ª geração, descartada) em {ms_aquecimento:.0f} ms")

        torch.cuda.reset_peak_memory_stats()
        for variante in VARIANTES_CHATTERBOX:
            for frase in frases:
                t0 = time.perf_counter()
                wav = modelo.generate(
                    frase["texto"],
                    language_id=IDIOMA_CHATTERBOX,
                    exaggeration=variante["exaggeration"],
                    cfg_weight=variante["cfg_weight"],
                )
                dt = (time.perf_counter() - t0) * 1000
                nome = f"frase{frase['id']}-{variante['sufixo']}.wav"
                _salvar_wav(OUT / nome, wav, modelo.sr)
                duracao_s = round(wav.shape[-1] / modelo.sr, 2)
                log(f"  {frase['id']}  {variante['rotulo']:14s} {dt:6.0f} ms  ({duracao_s}s de áudio)  -> {nome}")
                resultado["resultados"].append(
                    {
                        "id": frase["id"],
                        "engine": "chatterbox-multilingual",
                        "variante": variante["sufixo"],
                        "rotulo": variante["rotulo"],
                        "exaggeration": variante["exaggeration"],
                        "cfg_weight": variante["cfg_weight"],
                        "ms_primeiro_audio": round(dt),
                        "ms_total": round(dt),
                        "duracao_audio_s": duracao_s,
                    }
                )
        resultado["pico_vram_gerar_mb"] = round(torch.cuda.max_memory_allocated() / 1024 / 1024)
        resultado["vram_livre_depois_mb"] = vram_livre_mb()
    except Exception as err:  # noqa: BLE001
        resultado["erro_gerar"] = f"{type(err).__name__}: {err}"
        log(f"  FALHOU: {resultado['erro_gerar']}")

    return resultado, modelo


def rodar_reconhecimento(modelo) -> dict:
    """Bônus (se sobrar tempo): renderiza as frases fixas de espera do
    'Reconhecimento imediato' (ponte/persona.md) na variante clone/padrão —
    são frases fixas, dá para pré-renderizar uma vez e tocar na hora, com
    qualidade máxima e latência zero no turno real. Reusa o modelo já
    carregado e a referência já preparada por `rodar_chatterbox` (evita
    pagar de novo os ~60s de carregar + baixar)."""
    resultado: dict = {"arquivos": [], "erro": None}
    if modelo is None:
        resultado["erro"] = "modelo não disponível (rodar_chatterbox falhou antes de carregar)."
        return resultado

    try:
        for i, texto in enumerate(FRASES_RECONHECIMENTO, start=1):
            t0 = time.perf_counter()
            wav = modelo.generate(
                texto,
                language_id=IDIOMA_CHATTERBOX,
                exaggeration=VARIANTE_RECONHECIMENTO["exaggeration"],
                cfg_weight=VARIANTE_RECONHECIMENTO["cfg_weight"],
            )
            dt = (time.perf_counter() - t0) * 1000
            nome = f"{i:02d}-{texto.rstrip('.').lower().replace(' ', '-')}.wav"
            _salvar_wav(OUT_RECONHECIMENTO / nome, wav, modelo.sr)
            log(f"  reconhecimento {i:2d}  {dt:6.0f} ms  -> {nome}")
            resultado["arquivos"].append({"texto": texto, "arquivo": nome, "ms_total": round(dt)})
    except Exception as err:  # noqa: BLE001
        resultado["erro"] = f"{type(err).__name__}: {err}"
        log(f"  FALHOU (reconhecimento): {resultado['erro']}")

    return resultado


def escrever_leiame(relatorio: dict) -> None:
    linhas = ["# Comparativo de voz — Kokoro `pf_dora` x Chatterbox Multilingual", ""]
    linhas.append(
        "Gerado em " + relatorio["gerado_em"] + " pelo `voice/comparar_chatterbox.py`. "
        "Quem julga o que ouve é o Jean: os números abaixo são só o que dá para "
        "medir sem ouvido (tempo, memória, tamanho); naturalidade, sotaque e se "
        "o clone preserva a identidade da pf_dora não têm métrica aqui."
    )
    linhas.append("")
    linhas.append(
        "**Sobre a variante Turbo** (pedida como preferência, por VRAM/latência): "
        "não existe Chatterbox-Turbo multilíngue. Turbo (350M) e Nano (110M) só "
        "cobrem inglês; a única opção da família com português é o Multilingual "
        "(500M). Além disso, o pacote instalado (`chatterbox-tts` 0.1.7, PyPI) "
        "carrega a versão **V2** desse modelo — a V3 mais nova anunciada no "
        "README do projeto (`t3_model=\"v3\"`) não está disponível nesse pacote."
    )
    linhas.append("")
    linhas.append("## Como ouvir")
    linhas.append("")
    linhas.append("Nesta ordem, por frase (arquivos em `voice/samples/comparativo-chatterbox/`):")
    linhas.append("")
    for f in relatorio["frases"]:
        n = f["id"]
        linhas.append(f"{n}. **Frase {n}** — \"{f['texto']}\"")
        linhas.append(f"   1. `frase{n}-a-kokoro.wav` — a voz de hoje (pf_dora)")
        linhas.append(f"   2. `frase{n}-b-chatterbox-clone.wav` — Chatterbox clonando a pf_dora, exagero padrão (0.5)")
        linhas.append(f"   3. `frase{n}-c-chatterbox-seca.wav` — mesma voz clonada, exagero baixo (0.3) — seca/neutra")
        linhas.append(f"   4. `frase{n}-d-chatterbox-alta.wav` — mesma voz clonada, exagero alto (0.8, cfg_weight 0.3) — animada")
    linhas.append("")
    linhas.append(
        "A pergunta de cada quarteto: o clone (2) mantém o timbre da pf_dora que "
        "o Jean já escolheu de ouvido? A prosódia da Chatterbox soa melhor que a "
        "Kokoro? O alcance entre seca (3) e animada (4) é audível e útil?"
    )
    linhas.append("")

    if relatorio.get("reconhecimento", {}).get("arquivos"):
        linhas.append("### Bônus — frases de reconhecimento imediato")
        linhas.append("")
        linhas.append(
            "Em `voice/samples/comparativo-chatterbox/reconhecimento/`: as frases "
            "fixas de espera de `ponte/persona.md` (\"## Reconhecimento imediato\"), "
            "renderizadas com a variante clone/padrão. São frases fixas — a ideia é "
            "pré-renderizar uma vez e tocar na hora, sem esperar o modelo, com "
            "qualidade máxima e latência zero no turno real."
        )
        linhas.append("")

    linhas.append("## Latência e recursos (o que foi medido)")
    linhas.append("")
    kokoro = relatorio.get("kokoro", {})
    chatterbox = relatorio.get("chatterbox", {})
    if "erro" in kokoro:
        linhas.append(f"**Kokoro falhou:** {kokoro['erro'][:500]}")
    else:
        linhas.append(
            f"- Kokoro: carregar o pipeline {kokoro.get('ms_carregar_modelo')} ms "
            f"(uma vez), pico de VRAM {kokoro.get('pico_vram_mb')} MB."
        )
    if chatterbox.get("erro"):
        linhas.append(f"**Chatterbox não rodou:** {chatterbox['erro']}")
    else:
        if "erro_gerar" in chatterbox:
            linhas.append(f"**Geração falhou no meio do caminho:** {chatterbox['erro_gerar']}")
        linhas.append(
            f"- VRAM livre (nvidia-smi) antes de carregar: {chatterbox.get('vram_livre_antes_mb')} MB "
            f"(app Electron do Jean rodando ao lado)."
        )
        linhas.append(
            f"- Chatterbox Multilingual: baixado {chatterbox.get('tamanho_repo_mb')} MB, "
            f"carregar o modelo {chatterbox.get('ms_carregar_modelo')} ms "
            f"(pico de VRAM {chatterbox.get('pico_vram_carregar_mb')} MB), "
            f"preparar a referência/clone {chatterbox.get('ms_preparar_referencia')} ms "
            f"(pico de VRAM {chatterbox.get('pico_vram_preparar_ref_mb')} MB)."
        )
        linhas.append(
            f"- Aquecimento (1ª geração depois de carregar — paga a escolha de kernels "
            f"CUDA, custo de iniciar o sidecar, não de cada turno): "
            f"{chatterbox.get('ms_aquecimento_gpu')} ms, descartada, fora da tabela abaixo."
        )
        linhas.append(
            f"- Pico de VRAM gerando as {len(chatterbox.get('resultados', []))} frases: "
            f"{chatterbox.get('pico_vram_gerar_mb')} MB. VRAM livre depois: "
            f"{chatterbox.get('vram_livre_depois_mb')} MB."
        )
    linhas.append("")

    linhas.append("### Por frase (latência até o áudio ficar pronto)")
    linhas.append("")
    linhas.append("| frase | variante | exagero | cfg_weight | ms | duração do áudio (s) |")
    linhas.append("|---|---|---|---|---|---|")
    for r in kokoro.get("resultados", []):
        linhas.append(f"| {r['id']} | kokoro (hoje) | - | - | {r['ms_total']} | {r.get('duracao_audio_s', '?')} |")
    for r in chatterbox.get("resultados", []):
        linhas.append(
            f"| {r['id']} | {r['rotulo']} | {r['exaggeration']} | {r['cfg_weight']} | "
            f"{r['ms_total']} | {r.get('duracao_audio_s', '?')} |"
        )
    linhas.append("")

    linhas.append("## Pacotes e versões")
    linhas.append("")
    for pacote, versao in relatorio.get("versoes_pacotes", {}).items():
        linhas.append(f"- `{pacote}`: {versao}")
    linhas.append("")

    linhas.append("## Orçamento de voz da Mikoshi — cabe ao vivo?")
    linhas.append("")
    linhas.append(relatorio.get("recomendacao", "(recomendação não calculada — ver relatorio.json)"))
    linhas.append("")

    linhas.append("## O que só o Jean pode fazer")
    linhas.append("")
    linhas.append(
        "- Ouvir os arquivos acima e decidir: fica na Kokoro/pf_dora, ou troca "
        "para a Chatterbox (e qual variante — clone padrão, seca, ou animada)?"
    )
    linhas.append(
        "- Julgar se o clone da pf_dora preserva a identidade da voz que ele já "
        "escolheu de ouvido, ou se descaracteriza demais para valer a troca."
    )
    linhas.append(
        "- Julgar se a diferença entre exagero baixo/alto é natural ou soa "
        "forçada — isto aqui só mede que o parâmetro muda o áudio, não como soa."
    )
    linhas.append(
        "- Se aprovar o bônus de reconhecimento pré-renderizado, decidir onde "
        "esses .wav entram no fluxo (`ponte/persona.md` / `sentencas.ts`)."
    )
    linhas.append("")

    (OUT / "LEIA-ME.md").write_text("\n".join(linhas), encoding="utf-8")


def montar_recomendacao(relatorio: dict) -> str:
    """Recomendação condicional e explícita, a partir do número medido — não
    um juízo de qualidade (isso é do Jean), só aritmética do orçamento."""
    chatterbox = relatorio.get("chatterbox", {})
    resultados = chatterbox.get("resultados", [])
    if not resultados or chatterbox.get("erro"):
        return (
            "Não foi possível medir latência de geração (Chatterbox não rodou até "
            "esse ponto) — sem número, não há como avaliar o orçamento de voz."
        )
    tempos = [r["ms_total"] for r in resultados if r.get("variante") == "b-chatterbox-clone"]
    if not tempos:
        tempos = [r["ms_total"] for r in resultados]
    media = sum(tempos) / len(tempos)
    pior = max(tempos)
    orcamento_hoje_ms = 112
    turno_total_hoje_s = 2.7
    linhas = [
        f"Hoje o TTS (Kokoro) leva ~{orcamento_hoje_ms} ms até o primeiro áudio, dentro de "
        f"um turno por voz de ~{turno_total_hoje_s} s. Medido aqui, o Chatterbox Multilingual "
        f"(clone da pf_dora, exagero padrão) levou em média {media:.0f} ms por frase "
        f"(pior caso {pior:.0f} ms) — isto é {media / orcamento_hoje_ms:.0f}x a {pior / orcamento_hoje_ms:.0f}x "
        f"o tempo que o orçamento de hoje reserva só para o TTS, sem contar STT nem a "
        f"resposta do modelo de linguagem, que também cabem dentro do turno de "
        f"{turno_total_hoje_s} s.",
    ]
    if media > orcamento_hoje_ms * 3:
        linhas.append(
            "**Não cabe ao vivo** no orçamento de voz da Mikoshi como ele existe hoje: "
            "trocar a Kokoro pelo Chatterbox no caminho de fala em tempo real estouraria "
            "o turno por voz. O caso de uso que sobra é fala PRÉ-RENDERIZADA (o bônus de "
            "reconhecimento imediato é exatamente esse caso: texto fixo, gerado uma vez, "
            "tocado com latência zero) — não resposta ao vivo a uma pergunta nova."
        )
    else:
        linhas.append(
            "Está na faixa do orçamento de hoje, mas com folga menor — vale medir de novo "
            "com o app fechado (GPU livre) antes de decidir usar ao vivo."
        )
    return " ".join(linhas)


def limpar_saidas_anteriores() -> None:
    for f in FRASES:
        for padrao in (f"frase{f['id']}-a-kokoro.wav", f"frase{f['id']}-b-*.wav", f"frase{f['id']}-c-*.wav", f"frase{f['id']}-d-*.wav"):
            for antigo in OUT.glob(padrao):
                antigo.unlink()


def main() -> None:
    inicio = time.perf_counter()
    OUT.mkdir(parents=True, exist_ok=True)
    limpar_saidas_anteriores()

    kokoro = rodar_kokoro(FRASES)

    relatorio = {
        "gerado_em": time.strftime("%Y-%m-%d %H:%M:%S"),
        "frases": FRASES,
        "id_referencia_clone": ID_REFERENCIA,
        "voz_kokoro": VOZ_KOKORO,
        "idioma_chatterbox": IDIOMA_CHATTERBOX,
        "t3_model": T3_MODEL,
        "variantes_chatterbox": VARIANTES_CHATTERBOX,
        "kokoro": kokoro,
        "versoes_pacotes": versoes_pacotes(),
    }

    modelo_chatterbox = None
    if "erro" in kokoro:
        relatorio["chatterbox"] = {"erro": "Kokoro falhou; não seguiu para o clone (falta a referência)."}
    else:
        referencia_wav = OUT / f"frase{ID_REFERENCIA}-a-kokoro.wav"
        relatorio["chatterbox"], modelo_chatterbox = rodar_chatterbox(referencia_wav, FRASES)

        # Bônus (reconhecimento imediato) — só se sobrar orçamento de tempo.
        decorrido_min = (time.perf_counter() - inicio) / 60
        if decorrido_min < 30 and not relatorio["chatterbox"].get("erro"):
            log(f"\n(orçamento: {decorrido_min:.1f} min usados — seguindo para o bônus de reconhecimento)")
            relatorio["reconhecimento"] = rodar_reconhecimento(modelo_chatterbox)
        else:
            log(f"\n(orçamento: {decorrido_min:.1f} min usados — pulando o bônus de reconhecimento)")
            relatorio["reconhecimento"] = {"pulado": True, "motivo": "orçamento de tempo"}

    if modelo_chatterbox is not None:
        import torch

        del modelo_chatterbox
        gc.collect()
        torch.cuda.empty_cache()
        log("(modelo Chatterbox liberado da VRAM)")

    relatorio["recomendacao"] = montar_recomendacao(relatorio)

    (OUT / "relatorio.json").write_text(
        json.dumps(relatorio, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    escrever_leiame(relatorio)
    log(f"\nrelatório em {OUT / 'relatorio.json'}")
    log(f"LEIA-ME em {OUT / 'LEIA-ME.md'}")
    log(f"tempo total do comparativo: {(time.perf_counter() - inicio) / 60:.1f} min")


if __name__ == "__main__":
    main()
