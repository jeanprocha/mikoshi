"""Comparativo de voz Kokoro x Qwen3-TTS — etapa 9.8.3 (docs/G9-CABINE.md §4).

Roda no venv NOVO (`voice/.venv-qwen`), separado do venv de produção
(`voice/.venv`) porque o Qwen3-TTS pede um torch instalado à parte e a regra
da etapa é não arriscar a build de torch que já faz a Mikoshi falar hoje
(faster-whisper + Kokoro). A parte da Kokoro deste comparativo roda como
SUBPROCESSO no venv original (`_kokoro_render.py`), pelo mesmo motivo.

Uso:
    voice/.venv-qwen/Scripts/python.exe voice/comparar_qwen.py

Gera em voice/samples/comparativo/:
    <n>-kokoro.wav                      — Kokoro/pf_dora, a voz de hoje
    <n>-qwen-serena-neutra.wav          — Qwen3-TTS 0.6B-CustomVoice, neutra
    <n>-qwen-serena-seca.wav            — idem, instrução "seca, direta"
    <n>-qwen-clone-dora.wav             — Qwen3-TTS 0.6B-Base, clone da pf_dora
    relatorio.json                      — latência, VRAM, tamanho, versões
    LEIA-ME.md                          — como ouvir e a tabela (gerado à parte)

Se o Qwen3-TTS não instalar/rodar, o script grava o que conseguiu (a Kokoro
sozinha) e registra o erro em relatorio.json — não trava o comparativo.
"""

import gc
import json
import subprocess
import time
from pathlib import Path

BASE = Path(__file__).parent
OUT = BASE / "samples" / "comparativo"
PYTHON_KOKORO = BASE / ".venv" / "Scripts" / "python.exe"

# As 6 frases fixas do comparativo (docs/G9-CABINE.md §4 9.8.3): exemplos
# reais de ponte/persona.md mais as duas frases pedidas pelo Jean e uma com
# nome estrangeiro, para testar pronúncia.
FRASES = [
    {"id": 1, "texto": "Jean, o deploy da homologação passou."},
    {
        "id": 2,
        "texto": "Já deixei pronto o resumo do e-mail do Rafael, se quiser ler.",
    },
    {
        "id": 3,
        "texto": "A reunião com o Jonathan foi remarcada para quinta às três.",
    },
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

# Frase 2 vira a referência do clone: é a mais longa (perto de 3s+ na Kokoro)
# e tem transcrição exata, o que o generate_voice_clone exige (ref_text).
ID_REFERENCIA = 2

VOZ_KOKORO = "pf_dora"
FALANTE_QWEN = "Serena"  # voz feminina, "warm, gentle" — a mais perto da pf_dora entre as 9 presets
IDIOMA_QWEN = "Portuguese"
INSTRUCAO_SECA = "Fale de forma seca, direta, sem entonação alegre, como quem só confirma um fato."

MODELO_CUSTOM = "Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice"
MODELO_BASE = "Qwen/Qwen3-TTS-12Hz-0.6B-Base"


def log(msg: str) -> None:
    print(msg, flush=True)


def rodar_kokoro() -> dict:
    """Gera as 6 frases pela Kokoro, como subprocesso do venv original."""
    log("== Kokoro (voice/.venv, pf_dora) ==")
    pedido = OUT / "_pedido_kokoro.json"
    pedido.write_text(
        json.dumps({"frases": FRASES, "voz": VOZ_KOKORO}, ensure_ascii=False),
        encoding="utf-8",
    )
    t0 = time.perf_counter()
    proc = subprocess.run(
        [str(PYTHON_KOKORO), str(BASE / "_kokoro_render.py"), str(pedido)],
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    dt = (time.perf_counter() - t0) * 1000
    pedido.unlink(missing_ok=True)

    if proc.returncode != 0:
        log(f"  FALHOU (ver stderr): {proc.stderr[-2000:]}")
        return {"erro": proc.stderr[-4000:], "ms_processo_total": round(dt)}

    dados = json.loads(proc.stdout.strip().splitlines()[-1])
    for r in dados["resultados"]:
        import base64

        wav = base64.b64decode(r.pop("wav_base64"))
        caminho = OUT / f"{r['id']}-kokoro.wav"
        caminho.write_bytes(wav)
        log(
            f"  {r['id']}  {r['ms_total']:6.0f} ms  ({r['duracao_audio_s']}s de áudio)  -> {caminho.name}"
        )
    dados["ms_processo_total"] = round(dt)
    return dados


def tamanho_repo_mb(repo_id: str) -> float | None:
    """Soma o tamanho em disco do repo no cache do huggingface_hub."""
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
    """qwen_tts (e outros) não expõem __version__ no módulo: cai para o nome
    de distribuição instalada, que é o que o `pip show` também lê."""
    import importlib.metadata as metadata

    versoes = {}
    nomes_distribuicao = {"qwen_tts": "qwen-tts"}
    for pacote in ("torch", "qwen_tts", "soundfile", "huggingface_hub", "numpy"):
        try:
            mod = __import__(pacote)
            versoes[pacote] = getattr(mod, "__version__", None)
        except Exception:  # noqa: BLE001
            versoes[pacote] = None
        if not versoes[pacote]:
            try:
                versoes[pacote] = metadata.version(nomes_distribuicao.get(pacote, pacote))
            except Exception:  # noqa: BLE001
                versoes[pacote] = "desconhecida"
    return versoes


def rodar_qwen(referencia_wav: Path, referencia_texto: str) -> dict:
    """Gera as variantes Qwen: preset neutro, preset seco e clone da pf_dora."""
    import torch

    resultado: dict = {"resultados": [], "erro": None}
    usa_cuda = torch.cuda.is_available()
    if not usa_cuda:
        resultado["erro"] = "CUDA indisponível neste venv (torch.cuda.is_available() == False)"
        log(f"  {resultado['erro']}")
        return resultado

    try:
        from qwen_tts import Qwen3TTSModel
    except Exception as err:  # noqa: BLE001
        resultado["erro"] = f"import de qwen_tts falhou: {type(err).__name__}: {err}"
        log(f"  {resultado['erro']}")
        return resultado

    resultado["tamanho_custom_mb"] = tamanho_repo_mb(MODELO_CUSTOM)
    resultado["tamanho_base_mb"] = tamanho_repo_mb(MODELO_BASE)

    # --- Preset (CustomVoice): neutra + "seca, direta" ---
    log(f"== Qwen3-TTS {MODELO_CUSTOM} (preset {FALANTE_QWEN}) ==")
    try:
        torch.cuda.reset_peak_memory_stats()
        t0 = time.perf_counter()
        modelo = Qwen3TTSModel.from_pretrained(
            MODELO_CUSTOM, device_map="cuda:0", dtype=torch.bfloat16
        )
        ms_carregar_custom = (time.perf_counter() - t0) * 1000

        for variante, instrucao in (("neutra", None), ("seca", INSTRUCAO_SECA)):
            for frase in FRASES:
                t0 = time.perf_counter()
                kwargs = dict(text=frase["texto"], language=IDIOMA_QWEN, speaker=FALANTE_QWEN)
                if instrucao:
                    kwargs["instruct"] = instrucao
                wavs, sr = modelo.generate_custom_voice(**kwargs)
                dt = (time.perf_counter() - t0) * 1000
                audio = wavs[0] if isinstance(wavs, (list, tuple)) else wavs
                nome = f"{frase['id']}-qwen-serena-{variante}.wav"
                _salvar_wav(OUT / nome, audio, sr)
                log(f"  {frase['id']}  {variante:7s} {dt:6.0f} ms  -> {nome}")
                resultado["resultados"].append(
                    {
                        "id": frase["id"],
                        "engine": "qwen-custom-voice",
                        "voz": FALANTE_QWEN,
                        "variante": variante,
                        "ms_primeiro_audio": round(dt),
                        "ms_total": round(dt),
                    }
                )
        resultado["ms_carregar_custom"] = round(ms_carregar_custom)
        resultado["pico_vram_custom_mb"] = round(torch.cuda.max_memory_allocated() / 1024 / 1024)
        del modelo
        gc.collect()
        torch.cuda.empty_cache()
    except Exception as err:  # noqa: BLE001
        resultado["erro_custom"] = f"{type(err).__name__}: {err}"
        log(f"  FALHOU (preset): {resultado['erro_custom']}")

    # --- Clone da pf_dora (Base) ---
    log(f"== Qwen3-TTS {MODELO_BASE} (clone da pf_dora) ==")
    try:
        torch.cuda.reset_peak_memory_stats()
        t0 = time.perf_counter()
        modelo = Qwen3TTSModel.from_pretrained(
            MODELO_BASE, device_map="cuda:0", dtype=torch.bfloat16
        )
        ms_carregar_base = (time.perf_counter() - t0) * 1000

        for frase in FRASES:
            t0 = time.perf_counter()
            wavs, sr = modelo.generate_voice_clone(
                text=frase["texto"],
                language=IDIOMA_QWEN,
                ref_audio=str(referencia_wav),
                ref_text=referencia_texto,
            )
            dt = (time.perf_counter() - t0) * 1000
            audio = wavs[0] if isinstance(wavs, (list, tuple)) else wavs
            nome = f"{frase['id']}-qwen-clone-dora.wav"
            _salvar_wav(OUT / nome, audio, sr)
            log(f"  {frase['id']}  clone   {dt:6.0f} ms  -> {nome}")
            resultado["resultados"].append(
                {
                    "id": frase["id"],
                    "engine": "qwen-voice-clone",
                    "voz": "pf_dora (clonada)",
                    "variante": "clone",
                    "ms_primeiro_audio": round(dt),
                    "ms_total": round(dt),
                }
            )
        resultado["ms_carregar_base"] = round(ms_carregar_base)
        resultado["pico_vram_base_mb"] = round(torch.cuda.max_memory_allocated() / 1024 / 1024)
        del modelo
        gc.collect()
        torch.cuda.empty_cache()
    except Exception as err:  # noqa: BLE001
        resultado["erro_base"] = f"{type(err).__name__}: {err}"
        log(f"  FALHOU (clone): {resultado['erro_base']}")

    return resultado


def _salvar_wav(caminho: Path, audio, sr: int) -> None:
    import numpy as np
    import soundfile as sf

    arr = np.asarray(audio).squeeze()
    sf.write(str(caminho), arr, sr)


def analisar_wavs() -> dict:
    """Medida objetiva por arquivo (duração, nº de pausas): não é juízo de
    qualidade, só o dado que dá para tirar do áudio sem ouvir. Quem julga o
    resto (naturalidade, sotaque, se a pausa cai no lugar certo) é o Jean."""
    import numpy as np
    import soundfile as sf

    analise = {}
    for caminho in sorted(OUT.glob("*.wav")):
        try:
            audio, sr = sf.read(str(caminho))
            if audio.ndim > 1:
                audio = audio.mean(axis=1)
            duracao_s = round(len(audio) / sr, 2)
            # pausa = trecho >= 150ms com energia abaixo de 2% do pico: aproximação
            # grosseira, só para comparar "quantas respiradas" cada engine mete.
            janela = max(1, int(sr * 0.05))
            pico = np.abs(audio).max() or 1.0
            limiar = 0.02 * pico
            blocos = [
                np.abs(audio[i : i + janela]).max()
                for i in range(0, len(audio), janela)
            ]
            silencioso = [b < limiar for b in blocos]
            pausas = 0
            corrida = 0
            for s in silencioso:
                if s:
                    corrida += 1
                else:
                    if corrida * 0.05 >= 0.15:
                        pausas += 1
                    corrida = 0
            if corrida * 0.05 >= 0.15:
                pausas += 1
            analise[caminho.name] = {"duracao_s": duracao_s, "pausas_150ms": pausas}
        except Exception as err:  # noqa: BLE001
            analise[caminho.name] = {"erro": f"{type(err).__name__}: {err}"}
    return analise


def escrever_leiame(relatorio: dict) -> None:
    """Monta o LEIA-ME a partir do relatório: a tabela é derivada, não digitada
    à mão (§0.3.2 do projeto — nunca um segundo lugar que declara a mesma
    verdade)."""
    linhas = ["# Comparativo de voz — Kokoro `pf_dora` x Qwen3-TTS 0.6B", ""]
    linhas.append(
        "Gerado em " + relatorio["gerado_em"] + " pelo `voice/comparar_qwen.py` "
        "(etapa 9.8.3, docs/G9-CABINE.md §4). Quem julga o que ouve é o Jean: "
        "os números abaixo são só o que dá para medir sem ouvido (tempo, "
        "memória, tamanho); naturalidade, sotaque e se a emoção soa forçada "
        "não têm métrica aqui."
    )
    linhas.append("")
    linhas.append("## Como ouvir")
    linhas.append("")
    linhas.append(
        "Nesta ordem, por frase (arquivos em `voice/samples/comparativo/`):"
    )
    linhas.append("")
    for f in relatorio["frases"]:
        n = f["id"]
        linhas.append(f"{n}. **Frase {n}** — \"{f['texto']}\"")
        linhas.append(f"   1. `{n}-kokoro.wav` — a voz de hoje (pf_dora)")
        linhas.append(f"   2. `{n}-qwen-serena-neutra.wav` — Qwen, preset Serena, neutra")
        linhas.append(f"   3. `{n}-qwen-serena-seca.wav` — Qwen, mesma voz, instrução \"seca, direta\"")
        if n == relatorio["id_referencia_clone"]:
            linhas.append(
                f"   4. `{n}-qwen-clone-dora.wav` — Qwen clonando a pf_dora "
                f"a partir do próprio áudio {n}-kokoro.wav (é a referência do clone)"
            )
        else:
            linhas.append(f"   4. `{n}-qwen-clone-dora.wav` — Qwen clonando a pf_dora")
    linhas.append("")
    linhas.append(
        "A pergunta de cada trio/quarteto: a Qwen soa melhor que a Kokoro? A "
        "instrução \"seca\" muda alguma coisa audível? O clone da pf_dora "
        "mantém o timbre que você já escolheu, só com prosódia diferente, ou "
        "descaracteriza a voz?"
    )
    linhas.append("")

    linhas.append("## Latência e recursos")
    linhas.append("")
    kokoro = relatorio.get("kokoro", {})
    qwen = relatorio.get("qwen", {})
    if "erro" in kokoro:
        linhas.append(f"**Kokoro falhou:** {kokoro['erro'][:500]}")
    else:
        linhas.append(
            f"- Kokoro: carregar o pipeline {kokoro.get('ms_carregar_modelo')} ms "
            f"(uma vez), pico de VRAM {kokoro.get('pico_vram_mb')} MB."
        )
    if qwen.get("erro"):
        linhas.append(f"**Qwen3-TTS não rodou:** {qwen['erro']}")
    else:
        if "erro_custom" in qwen:
            linhas.append(f"**Preset (CustomVoice) falhou:** {qwen['erro_custom']}")
        else:
            linhas.append(
                f"- Qwen CustomVoice ({FALANTE_QWEN}): baixado "
                f"{qwen.get('tamanho_custom_mb')} MB, carregar "
                f"{qwen.get('ms_carregar_custom')} ms, pico de VRAM "
                f"{qwen.get('pico_vram_custom_mb')} MB."
            )
        if "erro_base" in qwen:
            linhas.append(f"**Clone (Base) falhou:** {qwen['erro_base']}")
        else:
            linhas.append(
                f"- Qwen Base (clone): baixado {qwen.get('tamanho_base_mb')} MB, "
                f"carregar {qwen.get('ms_carregar_base')} ms, pico de VRAM "
                f"{qwen.get('pico_vram_base_mb')} MB."
            )
    linhas.append("")

    linhas.append("### Por frase (latência até o áudio ficar pronto)")
    linhas.append("")
    linhas.append("| frase | engine | variante | ms | duração do áudio (s) | pausas ≥150ms |")
    linhas.append("|---|---|---|---|---|---|")
    analise = relatorio.get("analise_objetiva", {})
    todos = list(kokoro.get("resultados", [])) + list(qwen.get("resultados", []))
    for r in todos:
        nome_arquivo = {
            "kokoro": f"{r['id']}-kokoro.wav",
            "qwen-custom-voice": f"{r['id']}-qwen-serena-{r['variante']}.wav",
            "qwen-voice-clone": f"{r['id']}-qwen-clone-dora.wav",
        }.get(r["engine"], "")
        a = analise.get(nome_arquivo, {})
        linhas.append(
            f"| {r['id']} | {r['engine']} | {r['variante']} | {r['ms_total']} | "
            f"{a.get('duracao_s', '?')} | {a.get('pausas_150ms', '?')} |"
        )
    linhas.append("")

    linhas.append("## Pacotes e versões")
    linhas.append("")
    for pacote, versao in relatorio.get("versoes_pacotes", {}).items():
        linhas.append(f"- `{pacote}`: {versao}")
    linhas.append("")

    linhas.append("## O que só o Jean pode fazer")
    linhas.append("")
    linhas.append(
        "- Ouvir os arquivos acima e decidir: fica na Kokoro/pf_dora, ou troca "
        "para a Qwen (e qual variante — neutra, seca, ou o clone)?"
    )
    linhas.append(
        "- Se escolher a Qwen com marcação de emoção, decidir que tons "
        "`sentencas.ts` deve usar (\"seca\", \"animada\", \"baixa\"), para a "
        "persona (`ponte/persona.md`) ganhar essas marcações."
    )
    linhas.append(
        "- Avaliar se o clone da pf_dora é bom o bastante para trocar de "
        "engine sem perder a identidade da voz que já escolheu."
    )
    linhas.append("")

    (OUT / "LEIA-ME.md").write_text("\n".join(linhas), encoding="utf-8")


def limpar_saidas_anteriores() -> None:
    """Remove só os arquivos que ESTE script gera numa rodada anterior — o
    diretório já tem o comparativo das 20 vozes da etapa 9.1 (docs/G9-CABINE.md
    §4 9.1), que não é deste script e não pode ser apagado."""
    for f in FRASES:
        for padrao in (f"{f['id']}-kokoro.wav", f"{f['id']}-qwen-*.wav"):
            for antigo in OUT.glob(padrao):
                antigo.unlink()


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    limpar_saidas_anteriores()

    kokoro = rodar_kokoro()

    relatorio = {
        "gerado_em": time.strftime("%Y-%m-%d %H:%M:%S"),
        "frases": FRASES,
        "id_referencia_clone": ID_REFERENCIA,
        "voz_kokoro": VOZ_KOKORO,
        "falante_qwen": FALANTE_QWEN,
        "idioma_qwen": IDIOMA_QWEN,
        "instrucao_seca": INSTRUCAO_SECA,
        "kokoro": kokoro,
        "versoes_pacotes": versoes_pacotes(),
    }

    if "erro" in kokoro:
        relatorio["qwen"] = {"erro": "Kokoro falhou; não seguiu para o clone (falta a referência)."}
    else:
        referencia_wav = OUT / f"{ID_REFERENCIA}-kokoro.wav"
        referencia_texto = next(f["texto"] for f in FRASES if f["id"] == ID_REFERENCIA)
        relatorio["qwen"] = rodar_qwen(referencia_wav, referencia_texto)

    relatorio["analise_objetiva"] = analisar_wavs()

    (OUT / "relatorio.json").write_text(
        json.dumps(relatorio, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    escrever_leiame(relatorio)
    log(f"\nrelatório em {OUT / 'relatorio.json'}")
    log(f"LEIA-ME em {OUT / 'LEIA-ME.md'}")


if __name__ == "__main__":
    main()
