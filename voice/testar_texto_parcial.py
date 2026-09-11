"""TESTE SECO de voice/texto_parcial.py — sem modelo, sem GPU.

Os casos 1 e 2 são as duas transcrições dobradas do log de 2026-09-10
(22:39:16 e 22:40:00). Rode com `python voice/testar_texto_parcial.py`.
"""

import sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")  # o console do Windows (cp1252) não imprime ✓

sys.path.insert(0, str(Path(__file__).parent))

from texto_parcial import eco_da_dica, fala_rapida_demais, juntar_fixado_e_cauda  # noqa: E402

falhas = 0


def ok(condicao: bool, descricao: str) -> None:
    global falhas
    print(f"  {'✓' if condicao else '✗'} {descricao}")
    if not condicao:
        falhas += 1


def junta(fixado: str, cauda: str, esperado: str) -> None:
    obtido = juntar_fixado_e_cauda(fixado, cauda)
    ok(obtido == esperado, f"«{fixado}» + «{cauda}» → «{obtido}»")


print("\n1. A frase inteira regurgitada (log 22:40:00)")
junta(
    "Eu quero que você me diga qual foi a última tarefa feita e",
    "eu quero que você me diga qual foi a última tarefa feita na dica te",
    "Eu quero que você me diga qual foi a última tarefa feita na dica te",
)

print("\n2. Duas palavras repetidas, uma com erro de letra (log 22:39:16)")
junta("qual foi a última tarefa feita na", "peita na DKT?", "qual foi a última tarefa feita na DKT?")

print("\n3. Sem sobreposição: emenda normal")
junta("abre o navegador", "e pesquisa gatos", "abre o navegador e pesquisa gatos")

print("\n4. Uma palavrinha só nunca é tratada como eco")
junta("vai lá na", "na hora", "vai lá na na hora")

print("\n5. Uma palavra longa repetida no fim é eco")
junta("abre o arquivo", "arquivo agora", "abre o arquivo agora")

print("\n6. Cauda vazia ou fixado vazio")
junta("tudo certo", "", "tudo certo")
junta("", "tudo certo", "tudo certo")

print("\n7. Ritmo impossível denuncia repetição")
dobrada = "Eu quero que você me diga qual foi a última tarefa feita e eu quero que você me diga qual foi a última tarefa feita na dica te"
ok(fala_rapida_demais(dobrada, 4.9), "30 palavras em 4,9 s: rápida demais")
ok(not fala_rapida_demais("Eu quero que você me diga qual foi a última tarefa feita na DKT", 4.9), "14 palavras em 4,9 s: normal")
ok(not fala_rapida_demais("sim pode manda ver", 0.6), "frase curta falada rápido não é julgada")

print("\n8. A dica devolvida sozinha é eco; o nome dela sozinho, não")
dica = "Conversa em português com a assistente Mikoshi. Termos: DKT, VPS, backlog."
ok(eco_da_dica("Conversa em português com a assistente Mikoshi.", dica), "a frase-base da dica é eco")
ok(eco_da_dica("Termos: DKT, VPS, backlog.", dica), "a lista de termos é eco")
ok(not eco_da_dica("Mikoshi", dica), "«Mikoshi» sozinho passa")
ok(not eco_da_dica("qual foi a última tarefa na DKT", dica), "pergunta de verdade com um termo da dica passa")

print("\nTudo certo.\n" if falhas == 0 else f"\n{falhas} falha(s).\n")
sys.exit(0 if falhas == 0 else 1)
