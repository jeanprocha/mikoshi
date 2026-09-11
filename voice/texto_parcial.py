"""Texto da transcrição incremental — funções puras, sem modelo nem GPU.

Existe desde 2026-09-10. No bloco final, `transcrever_parcial` (sidecar.py)
decodifica só a CAUDA do áudio e usa o texto já fixado como `initial_prompt`.
Com cauda curta, o Whisper às vezes regurgita a própria dica em vez de ouvir
o áudio novo. O caso que o Jean pegou: 4,9 s de áudio ("Eu quero que você me
diga qual foi a última tarefa feita na DKT", 14 palavras) viraram "Eu quero
que você me diga qual foi a última tarefa feita e eu quero que você me diga
qual foi a última tarefa feita na dica te" — 30 palavras, a frase inteira
duas vezes. E, em escala menor, "feita na" + "peita na DKT?" deu "feita na
peita na DKT?".

Testável sem subir o sidecar: `python voice/testar_texto_parcial.py`.
"""

import re
import unicodedata

# Fala em português corrida fica em 2,5 a 3,5 palavras por segundo; a conta
# usa a duração do ÁUDIO, que ainda inclui o pre-roll e o silêncio do fim de
# turno, então o número real é menor ainda. Acima disto não é fala, é texto
# repetido.
PALAVRAS_POR_SEGUNDO_MAX = 4.5
# Abaixo disto uma frase curta falada rápido ("sim, pode, manda") passaria
# do limite sem ser repetição nenhuma.
PALAVRAS_MINIMAS_PARA_JULGAR_RITMO = 6
# Uma dica regurgitada sozinha só conta como eco a partir de 3 palavras: o
# nome dela sozinho ("Mikoshi") está na dica e é fala legítima.
PALAVRAS_MINIMAS_ECO_DA_DICA = 3


def _normalizar(palavra: str) -> str:
    sem_acento = "".join(c for c in unicodedata.normalize("NFD", palavra) if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9]", "", sem_acento.lower())


def _distancia(a: str, b: str) -> int:
    anterior = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        atual = [i]
        for j, cb in enumerate(b, 1):
            atual.append(min(anterior[j] + 1, atual[j - 1] + 1, anterior[j - 1] + (ca != cb)))
        anterior = atual
    return anterior[-1]


def _parecidas(a: str, b: str) -> bool:
    """Mesma palavra, ou a mesma com o erro de uma letra que o Whisper comete ("feita"/"peita")."""
    if not a or not b:
        return False
    if a == b:
        return True
    maior = max(len(a), len(b))
    if maior < 4:
        return False
    return _distancia(a, b) <= (1 if maior < 7 else 2)


def juntar_fixado_e_cauda(fixado: str, cauda: str) -> str:
    """Emenda o texto fixado com a transcrição da cauda sem repetir o trecho que as duas cobrem.

    A cauda começa, em ÁUDIO, onde o fixado parou — então qualquer começo da
    cauda que repita o FIM do fixado é eco da dica, não fala nova. Procura o
    maior trecho inicial da cauda que bate com um trecho do fixado terminando
    no fim dele (ou na penúltima palavra: a última palavra fixada às vezes
    é justamente a errada, "feita e" no lugar de "feita na"). O trecho que
    bate fica com a grafia do fixado; o que vem depois fica com a da cauda.
    """
    f_orig = fixado.split()
    c_orig = cauda.split()
    f = [_normalizar(w) for w in f_orig]
    c = [_normalizar(w) for w in c_orig]
    for k in range(min(len(c), len(f)), 0, -1):
        for fim in (len(f), len(f) - 1):
            inicio = fim - k
            if inicio < 0:
                continue
            if not all(_parecidas(c[i], f[inicio + i]) for i in range(k)):
                continue
            # Uma palavra só é pouco para afirmar que é eco: vale só se for a
            # última do fixado e não for palavrinha ("na", "e", "o").
            if k == 1 and (fim != len(f) or len(c[0]) < 4):
                continue
            return " ".join(f_orig[: inicio + k] + c_orig[k:]).strip()
    return f"{fixado} {cauda}".strip()


def fala_rapida_demais(texto: str, duracao_s: float) -> bool:
    """Mais palavras do que cabem no áudio: a transcrição repetiu texto. Quem chama retranscreve numa passada única."""
    palavras = len(texto.split())
    if duracao_s <= 0 or palavras < PALAVRAS_MINIMAS_PARA_JULGAR_RITMO:
        return False
    return palavras / duracao_s > PALAVRAS_POR_SEGUNDO_MAX


def eco_da_dica(texto: str, dica: str) -> bool:
    """O texto é só a dica do Whisper devolvida (ruído curto transcrito como o próprio `initial_prompt`)."""
    t = " ".join(p for p in (_normalizar(w) for w in texto.split()) if p)
    d = " ".join(p for p in (_normalizar(w) for w in dica.split()) if p)
    return len(t.split()) >= PALAVRAS_MINIMAS_ECO_DA_DICA and t in d
