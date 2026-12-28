#!/usr/bin/env node
/**
 * TESTE SECO do conferidor dos textos de task (`scripts/conferir-documento.mjs`, padrão em `docs/PADRAO-DOCUMENTOS.md`).
 * Sem rede, sem modelo. O caso 5 é o que importa a longo prazo: roda o conferidor sobre o MOLDE de cada tipo tirado do
 * próprio documento do padrão, para o conferidor e o documento não se afastarem sem alguém ver.
 *
 * Rode com `node scripts/testar-conferir-documento.mjs`.
 */
import { spawnSync } from 'child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { fileURLToPath, pathToFileURL } from 'url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const SCRIPT = join(RAIZ, 'scripts', 'conferir-documento.mjs')
const { conferirDocumento, TIPOS } = await import(pathToFileURL(SCRIPT).href)

let falhou = 0
function verificar(nome, fn) {
  try {
    fn()
    console.log(`OK   - ${nome}`)
  } catch (err) {
    falhou++
    console.log(`ERRO - ${nome}`)
    console.log(`       ${err.stack ?? err.message}`)
  }
}
function assert(condicao, mensagem) {
  if (!condicao) throw new Error(mensagem)
}
const ok = (r, nome) => assert(r.problemas.length === 0, `${nome}: esperava sem problema, veio ${JSON.stringify(r.problemas)}`)
const acusa = (r, trecho) => assert(r.problemas.some((p) => p.includes(trecho)), `esperava problema com "${trecho}", veio ${JSON.stringify(r.problemas)}`)
const avisa = (r, trecho) => assert(r.avisos.some((p) => p.includes(trecho)), `esperava aviso com "${trecho}", veio ${JSON.stringify(r.avisos)}`)
const semAviso = (r, trecho) => assert(!r.avisos.some((p) => p.includes(trecho)), `não esperava aviso com "${trecho}": ${JSON.stringify(r.avisos)}`)
const j = (...l) => l.join('\n') + '\n'

// ---- Documentos mínimos e válidos, um por tipo ------------------------------------------------------------
const AVALIACAO = j(
  '# Avaliação da 12345 — título', '', 'Avaliação feita em hoje.', '',
  '## 1. Resposta curta', '- **Tamanho:** uma tela.', '- **Complexidade:** simples.', '- **Risco:** nenhum.', '',
  'Porte: pequeno — um repositório, sem regra de negócio.', '', 'Próximo passo: segue direto', '',
  '## 2. O que o código faz hoje', '- fato', '', '## 3. Onde mexer', '- lugar', '',
  '## 4. O que pode se perder e como evitar', '- risco', '', '## 5. Proposta de entrega', '- entrega', '', '## 6. Perguntas', '1. **Para o Jean — x:** y', '',
  '## 7. Dificuldades e pendências previstas', 'Nenhuma.'
)
const DUVIDAS = (extra = '') => j(
  '@Ana', '', '# Task 12345: dúvidas antes do Plano', '', 'Hoje. O que achamos:', '', extra, '---', '',
  '## 1) Pergunta', '', '**Dúvida:** sim ou não?', '', '**Exemplo:** caso.', '', '**Sugestão:** sim.', '', '---', '',
  '## De onde vem cada ponto', '- 1: card'
)
const PLANO = j(
  '@Ana', '', '# Task 12345: entrega', '', 'Card: 12345.', '',
  '## O QUE FOI DECIDIDO', '1. **x.** y', '', '## O QUE MUDA (confira)', 'a) **Repo.**', '',
  '## SEQUÊNCIA DE DESENVOLVIMENTO (FASES)', '', '### Fase 1 - Repo: assunto', '- **Entrega:** a', '', '### Fase 2 - Fechamento', '- **Entrega:** b', '',
  '## FORA DO ESCOPO', '- nada', '', '## DIFICULDADES E PENDÊNCIAS PREVISTAS', 'Nenhuma.', '', '## COMO PROVAR', '- sintaxe', '', '## PONTOS PARA O PLANO LEVAR AOS REVISORES', '1. **R:** p', '',
  '## FLUXO', '- publicado', '', '## MATERIAL DE APOIO (leitura)', '- card'
)
const CONCLUSAO = (antes = '') => j(
  '@Ana', '', 'Task 12345 - conclusão', '', antes + '**ENTREGA**', '- Repo: commit.', '', '**O QUE FOI FEITO**', '- x', '',
  '**O QUE FOI TESTADO**', '- Sintaxe: ok', '', '**O QUE FALTA TESTAR NO AMBIENTE DE TESTE**', '1. x', '', '**PONTOS DE ATENÇÃO**', 'Nenhum.', '', '**PENDÊNCIAS REGISTRADAS**', 'Nenhuma.', '', '**PONTOS PARA DECIDIR**', 'Nenhum.'
)
const AJUSTE = j(
  '@Ana', '', 'Task 12345 - conclusão do ajuste da tela', '', 'Responde ao comentário de hoje (Bia: "x").', '',
  '**CAUSA**', 'porque', '', '**ENTREGA**', '- Repo: commit.', '', '**O QUE FOI FEITO**', '- x', '', '**O QUE FOI TESTADO**', '- ok', '',
  '**O QUE FALTA TESTAR NO AMBIENTE**', 'Nada.', '', '**PONTOS DE ATENÇÃO**', 'Nenhum.', '', '**PENDÊNCIAS REGISTRADAS**', 'Nenhuma.', '', '**PONTOS PARA DECIDIR**', 'Nenhum.'
)
const ROTEIRO = (nivel = '##') => j(
  nivel === '##' ? '@Ana' : '', nivel === '##' ? '' : '', nivel === '##' ? '# Task 12345: roteiro de teste da tela no ambiente' : '', '', 'Hoje.', '',
  `${nivel} O que este roteiro confirma`, '- x', '', `${nivel} Antes de começar`, '1. x', '',
  `${nivel} Teste 1: ação (já rodado)`, '**Fazer:** menu', '**Esperado:**', '- ok', '',
  `${nivel} O que não dá para testar agora`, '- nada', '', `${nivel} O que registrar na task`, '- prints'
)
const COMENTARIO_2 = ['@Ana', '', '1. Abra a tela X e clique em Y.', '   Esperado: aparece Z.']
const JUNTOS = (c2 = COMENTARIO_2) =>
  j('# Textos para o card 12345 (dois comentários separados)', '', '## Comentário 1 — Conclusão', '', CONCLUSAO().trimEnd(), '', '## Comentário 2 — Roteiro de teste no ambiente', '', ...c2)
const PEDIDO = j('Task 12345: fazer x', '', 'Card 12345, "título".', '', '## Decisão', 'Regra.')
const PEDIDO_DE_TESTE = j('Teste no ambiente da task 12345: provar x', '', 'Foi mergeado y; a atividade só prova e relata.', '', '## Ambiente', '- x', '', '## Passos, nesta ordem', '1. x', '', '## O relato', '- x')
const COMENTARIO = j('@Ana, sim.', '', 'Porque assim.')

const VALIDOS = [
  ['avaliacao', 'avaliacao-12345.md', AVALIACAO],
  ['duvidas', 'duvidas-12345.md', DUVIDAS()],
  ['plano', 'plano-12345.md', PLANO],
  ['conclusao', 'conclusao-12345.md', CONCLUSAO()],
  ['roteiro', 'roteiro-12345.md', ROTEIRO()],
  ['juntos', 'textos-do-card-12345.md', JUNTOS()],
  ['pedido', 'pedido-12345-teste.md', PEDIDO_DE_TESTE],
  ['ajuste', 'conclusao-12345-ajuste-tela.md', AJUSTE],
  ['pedido', 'pedido-12345.md', PEDIDO],
  ['comentario', 'comentario-12345-assunto.md', COMENTARIO]
]
const conferir = (nome, texto) => conferirDocumento({ nome, texto })
const trocar = (texto, de, para) => {
  assert(texto.includes(de), `o texto de teste não tem "${de}"`)
  return texto.replace(de, para)
}

// ---- 1. Documento válido de cada tipo ---------------------------------------------------------------------
for (const [tipo, nome, texto] of VALIDOS) {
  verificar(`válido: ${tipo} (${nome})`, () => {
    const r = conferir(nome, texto)
    assert(r.tipo === tipo, `tipo ${r.tipo}`)
    ok(r, tipo)
    assert(r.linhas > 0, 'conta linhas')
  })
}

// ---- 2. Cada regra violada --------------------------------------------------------------------------------
verificar('nome: tipo desconhecido dá tipo null', () => {
  const r = conferir('relatorio-12345.md', 'x\n')
  assert(r.tipo === null && r.problemas[0].includes('avaliacao-<card>.md'), JSON.stringify(r))
})
verificar('nome: ordem antiga acusa e diz o nome certo', () => {
  const r = conferir('22690-conclusao.md', CONCLUSAO())
  assert(r.tipo === 'conclusao', 'ainda reconhece o tipo')
  acusa(r, 'O tipo vem primeiro')
  acusa(r, 'conclusao-22690.md')
  acusa(conferir('22690-conclusao-entrega-1.md', CONCLUSAO()), 'conclusao-22690-entrega-1.md')
})
verificar('nome: maiúscula, acento, espaço, sem .md e sem card', () => {
  acusa(conferir('Conclusao-12345.md', CONCLUSAO()), 'maiúscula')
  acusa(conferir('conclusão-12345.md', CONCLUSAO()), 'acento')
  acusa(conferir('conclusao 12345.md', CONCLUSAO()), 'espaço')
  acusa(conferir('conclusao-12345.txt', CONCLUSAO()), '.md')
  acusa(conferir('conclusao.md', CONCLUSAO()), 'falta o card')
})
verificar('avaliação: seção faltando, fora de ordem e Resposta curta sem rótulo', () => {
  acusa(conferir('avaliacao-1.md', trocar(AVALIACAO, '## 3. Onde mexer\n- lugar\n\n', '')), '## 3. Onde mexer')
  const trocada = trocar(trocar(AVALIACAO, '## 3. Onde mexer', '## 3x'), '## 5. Proposta de entrega', '## 3. Onde mexer') + '## 5. Proposta de entrega\n'
  acusa(conferir('avaliacao-1.md', trocada), 'fora de ordem')
  acusa(conferir('avaliacao-1.md', trocar(AVALIACAO, '- **Risco:** nenhum.', '- nenhum.')), '**Risco:**')
})
verificar('dúvidas: Recomendação no lugar de Sugestão, ordem dos rótulos, bloco e fechamento', () => {
  const r = conferir('duvidas-1.md', trocar(DUVIDAS(), '**Sugestão:**', '**Recomendação:**'))
  acusa(r, '**Recomendação:**')
  acusa(r, 'Sugestão')
  acusa(conferir('duvidas-1.md', trocar(DUVIDAS(), '**Exemplo:** caso.\n\n**Sugestão:** sim.', '**Sugestão:** sim.\n\n**Exemplo:** caso.')), 'fora de ordem')
  acusa(conferir('duvidas-1.md', trocar(DUVIDAS(), '**Exemplo:** caso.\n\n', '')), '**Exemplo:**')
  acusa(conferir('duvidas-1.md', trocar(DUVIDAS(), '## 1) Pergunta', '## Pergunta')), '## <N>)')
  acusa(conferir('duvidas-1.md', DUVIDAS() + '\n## 2) Outra\n**Dúvida:** a\n**Exemplo:** b\n**Sugestão:** c\n'), 'última seção')
})
verificar('dúvidas: "De onde vem cada ponto" é opcional e o bloco aceita "## N. …"', () => {
  ok(conferir('duvidas-1.md', trocar(DUVIDAS(), '## De onde vem cada ponto\n- 1: card', '')), 'sem De onde vem')
  ok(conferir('duvidas-1.md', trocar(DUVIDAS(), '## 1) Pergunta', '## 1. Pergunta')), '## 1.')
  ok(conferir('duvidas-1.md', trocar(DUVIDAS(), '## De onde vem cada ponto', '## De onde vem cada ponto      (opcional: x)')), 'anotação')
})
verificar('dúvidas: rodada 2 exige dizer o que a anterior fechou (seção ou linha); rodada 1 passa sem', () => {
  const texto2 = trocar(DUVIDAS(), 'dúvidas antes do Plano', 'dúvidas antes do Plano, rodada 2')
  acusa(conferir('duvidas-12345-rodada-2.md', texto2), 'O que a rodada <N> fechou')
  ok(conferir('duvidas-12345-rodada-2.md', trocar(texto2, 'O que achamos:', 'O que achamos:\n\nO que a rodada anterior fechou: x (Ana).')), 'rodada 2 com a linha')
  // A forma dos textos reais: uma seção com o número da rodada e, às vezes, quem respondeu.
  ok(conferir('duvidas-12345-rodada-2.md', trocar(texto2, '## 1) Pergunta', '## O que a rodada 1 fechou (Ana, 16/12)\n- x\n\n## 1) Pergunta')), 'rodada 2 com a seção')
  ok(conferir('duvidas-12345-rodada-1.md', DUVIDAS()), 'rodada 1')
})
verificar('dúvidas: o rótulo vale com ou sem os dois-pontos (pergunta longa traz "**Dúvida**" sozinho na linha)', () => {
  const semDoisPontos = DUVIDAS().replaceAll('**Dúvida:**', '**Dúvida**\n\n').replaceAll('**Exemplo:**', '**Exemplo**\n\n').replaceAll('**Sugestão:**', '**Sugestão**\n\n')
  ok(conferir('duvidas-1.md', semDoisPontos), 'rótulos sem dois-pontos')
  acusa(conferir('duvidas-1.md', semDoisPontos.replaceAll('**Sugestão**', '**Recomendação**')), 'o rótulo certo é **Sugestão:**')
})
verificar('plano: seção faltando, sem fase, sem Fechamento', () => {
  acusa(conferir('plano-1.md', trocar(PLANO, '## COMO PROVAR\n- sintaxe\n\n', '')), '## COMO PROVAR')
  acusa(conferir('plano-1.md', trocar(trocar(PLANO, '## FLUXO\n- publicado\n\n', ''), '## COMO PROVAR', '## FLUXO\n- publicado\n\n## COMO PROVAR')), 'fora de ordem')
  const semFases = PLANO.replace(/### Fase.*\n- \*\*Entrega:\*\* .\n\n?/g, '')
  acusa(conferir('plano-1.md', semFases), 'ao menos uma fase')
  acusa(conferir('plano-1.md', trocar(PLANO, '### Fase 2 - Fechamento', '### Fase 2 - Outra')), 'Fechamento')
})
verificar('plano: duas entregas com fases em ####', () => {
  ok(conferir('plano-1.md', PLANO.replace(/### Fase/g, '#### Fase')), 'fases em ####')
})
verificar('conclusão: título # é problema; roteiro dentro; CAUSA depois de ENTREGA; rótulo faltando', () => {
  acusa(conferir('conclusao-1.md', trocar(CONCLUSAO(), 'Task 12345 - conclusão', '# Task 12345 - conclusão')), 'não tem título')
  acusa(conferir('conclusao-1.md', CONCLUSAO() + '\n## Teste 1: x\n**Fazer:** y\n'), 'O roteiro não vai dentro')
  acusa(conferir('conclusao-1.md', CONCLUSAO('**CAUSA**\nporque\n\n').replace('**CAUSA**\nporque\n\n**ENTREGA**', '**ENTREGA**').replace('**PONTOS PARA DECIDIR**', '**CAUSA**\nporque\n\n**PONTOS PARA DECIDIR**')), 'fora de ordem')
  ok(conferir('conclusao-1.md', CONCLUSAO('**CAUSA**\nporque\n\n')), 'CAUSA antes de ENTREGA')
  acusa(conferir('conclusao-1.md', trocar(CONCLUSAO(), '**O QUE FOI TESTADO**', '**O que foi testado**')), 'O QUE FOI TESTADO')
  acusa(conferir('conclusao-1.md', trocar(CONCLUSAO(), 'Task 12345 - conclusão', 'conclusão')), 'Task <card> - conclusão')
})
verificar('conclusão: "O QUE FALTA TESTAR" aceita qualquer fim e a anotação do molde', () => {
  ok(conferir('conclusao-1.md', trocar(CONCLUSAO(), 'NO AMBIENTE DE TESTE', 'NO HOMOLOG')), 'NO <qualquer coisa>')
  ok(conferir('conclusao-1.md', trocar(CONCLUSAO(), '**ENTREGA**', '**ENTREGA**     \n')), 'espaço no fim')
})
verificar('ajuste: sem "Responde ao comentário de" é aviso; sem CAUSA é problema', () => {
  const r = conferir('conclusao-1-ajuste-x.md', trocar(AJUSTE, 'Responde ao comentário de', 'Sobre o comentário de'))
  ok(r, 'sem Responde')
  avisa(r, 'a que comentário ou teste o ajuste responde')
  acusa(conferir('conclusao-1-ajuste-x.md', trocar(AJUSTE, '**CAUSA**\nporque\n\n', '')), 'CAUSA')
})
verificar('roteiro: seção faltando, teste sem Fazer/Esperado, teste depois do "não dá"', () => {
  acusa(conferir('roteiro-1.md', trocar(ROTEIRO(), '## Antes de começar\n1. x\n\n', '')), '## Antes de começar')
  acusa(conferir('roteiro-1.md', trocar(ROTEIRO(), '**Esperado:**', 'Esperado:')), '**Esperado:**')
  acusa(conferir('roteiro-1.md', trocar(ROTEIRO(), '**Fazer:** menu', 'menu')), '**Fazer:**')
  acusa(conferir('roteiro-1.md', ROTEIRO() + '\n## Teste 2: x\n**Fazer:** a\n**Esperado:** b\n'), 'depois de')
  acusa(conferir('roteiro-1.md', trocar(ROTEIRO(), '# Task 12345: roteiro de teste da tela', '# Task 12345: teste da tela')), 'título')
})
verificar('roteiro: "O que não dá para testar agora" é opcional, mas vem antes de "O que registrar na task"', () => {
  ok(conferir('roteiro-1.md', trocar(ROTEIRO(), '## O que não dá para testar agora\n- nada\n\n', '')), 'sem a seção')
  acusa(conferir('roteiro-1.md', trocar(trocar(ROTEIRO(), '## O que não dá para testar agora\n- nada\n\n', ''), '## O que registrar na task\n- prints', '## O que registrar na task\n- prints\n\n## O que não dá para testar agora\n- x')), 'fora de ordem')
})
verificar('roteiro: "## No fim" opcional e teste com número em marcador passam', () => {
  ok(conferir('roteiro-1.md', ROTEIRO() + '\n## No fim\n- limpar\n'), 'No fim')
})
verificar('juntos: comentário 1 segue a conclusão (Task, rótulos, CAUSA antes de ENTREGA, sem #)', () => {
  const t = (de, para) => conferir('textos-do-card-1.md', trocar(JUNTOS(), de, para))
  acusa(t('## Comentário 2 — Roteiro', '## Comentário 3 — Roteiro'), 'Comentário 2')
  acusa(t('**PONTOS PARA DECIDIR**', 'PONTOS'), 'Comentário 1')
  acusa(t('Task 12345 - conclusão', 'conclusão'), 'Task <card> - conclusão')
  acusa(t('Task 12345 - conclusão', '# Task 12345 - conclusão'), 'não tem título')
  acusa(t('# Textos para o card', '# Outro'), 'Textos para o card')
  ok(conferir('textos-do-card-1.md', trocar(JUNTOS(), '**ENTREGA**', '**CAUSA**\nporque\n\n**ENTREGA**')), 'CAUSA antes')
  acusa(t('**PONTOS PARA DECIDIR**\nNenhum.', '**CAUSA**\nporque'), 'fora de ordem')
})
verificar('juntos: comentário 2 curto exige passo numerado e "Esperado:"; seções de teste dão aviso', () => {
  const com = (c2) => conferir('textos-do-card-1.md', JUNTOS(c2))
  ok(com(COMENTARIO_2), 'válido')
  semAviso(com(COMENTARIO_2), 'dois arquivos')
  acusa(com(['@Ana', '', 'Abra a tela. Esperado: x']), 'passo numerado')
  acusa(com(['@Ana', '', '1. Abra a tela.']), 'Esperado:')
  const longo = com([...COMENTARIO_2, '', '### Teste 2: outra tela', '**Fazer:** a', '**Esperado:** b'])
  ok(longo, 'seção de teste não é problema')
  avisa(longo, 'dois arquivos')
  avisa(com([...COMENTARIO_2, '', '### Antes de começar', '1. x']), 'dois arquivos')
})
verificar('juntos: a menção é conferida na primeira linha de cada comentário', () => {
  avisa(conferir('textos-do-card-1.md', JUNTOS(['1. x', '   Esperado: y'])), 'comentário 2')
  avisa(conferir('textos-do-card-1.md', trocar(JUNTOS(), '@Ana\n\nTask 12345', 'Task 12345')), 'comentário 1')
  semAviso(conferir('textos-do-card-1.md', JUNTOS()), 'menções')
})
verificar('pedido: só o nome, a primeira linha (sem # nem @) e as regras gerais', () => {
  acusa(conferir('pedido-1.md', '# ' + PEDIDO), 'primeira linha')
  acusa(conferir('pedido-1.md', '@Ana\n\n' + PEDIDO), 'primeira linha')
  ok(conferir('pedido-1.md', 'Task 12345: só isso\n'), 'sem seções')
  ok(conferir('pedido-12345-teste.md', PEDIDO_DE_TESTE), 'pedido de teste, primeira linha "Teste no …"')
  acusa(conferir('pedido-1.md', PEDIDO + '\nhost 10.0.0.5\n'), '10.0.0.5')
  avisa(conferir('pedido-1.md', PEDIDO + '\n' + '- x\n'.repeat(70)), 'teto')
  semAviso(conferir('pedido-1.md', PEDIDO), 'menção')
})
verificar('comentário: qualquer título é problema', () => {
  acusa(conferir('comentario-1-x.md', COMENTARIO + '\n## Seção\n'), 'não tem título')
  acusa(conferir('comentario-1-x.md', '# T\n' + COMENTARIO), 'não tem título')
})
verificar('número de linha de código: arquivo.php:123 é problema, "linha 12" é aviso', () => {
  const r = conferir('conclusao-1.md', trocar(CONCLUSAO(), '- x', '- fiscal.php:123 muda'))
  acusa(r, 'fiscal.php:123')
  ok(conferir('conclusao-1.md', trocar(CONCLUSAO(), '- x', '- `fiscal.php::regra` muda')), 'função não é linha')
  const a = conferir('conclusao-1.md', trocar(CONCLUSAO(), '- x', '- na linha 12 da tabela'))
  ok(a, 'linha 12')
  avisa(a, 'linha 12')
  avisa(conferir('conclusao-1.md', trocar(CONCLUSAO(), '- x', '- nas linhas 12 a 30')), 'linhas 12 a 30')
  semAviso(conferir('conclusao-1.md', CONCLUSAO()), 'linha')
  assert(conferir('avaliacao-1.md', trocar(AVALIACAO, '- fato', '- fiscal.php:9')).problemas.length === 0, 'avaliação não é texto de card: linha vale só como o resto')
})
verificar('IP: interno é problema em qualquer tipo, versão é aviso', () => {
  for (const ip of ['10.0.0.5', '172.16.3.4', '172.31.0.1', '192.168.1.10', '127.0.0.1']) {
    acusa(conferir('avaliacao-1.md', trocar(AVALIACAO, '- fato', `- host ${ip}`)), ip)
    acusa(conferir('pedido-1.md', PEDIDO + `\n${ip}\n`), ip)
  }
  const v = conferir('conclusao-1.md', trocar(CONCLUSAO(), '- x', '- versão 6.6.0.1'))
  ok(v, 'versão')
  avisa(v, '6.6.0.1')
  const externo = conferir('conclusao-1.md', trocar(CONCLUSAO(), '- x', '- 8.8.8.8'))
  ok(externo, 'externo')
  avisa(externo, '8.8.8.8')
  ok(conferir('conclusao-1.md', trocar(CONCLUSAO(), '- x', '- 172.32.0.1 e 999.1.1.1')), 'faixa 172.32 não é interna')
})
verificar('URL é aviso nos textos de card; menção ausente é aviso; teto é aviso', () => {
  const u = conferir('conclusao-1.md', trocar(CONCLUSAO(), '- x', '- veja https://exemplo.com/a'))
  ok(u, 'url')
  avisa(u, 'http')
  semAviso(conferir('pedido-1.md', PEDIDO + 'https://exemplo.com\n'), 'http')
  const m = conferir('conclusao-1.md', CONCLUSAO().replace('@Ana\n\n', ''))
  ok(m, 'sem menção')
  avisa(m, 'menção')
  semAviso(conferir('conclusao-1.md', CONCLUSAO()), 'menção')
  const longo = conferir('conclusao-1.md', CONCLUSAO() + '- mais\n'.repeat(100))
  ok(longo, 'longo')
  avisa(longo, 'teto')
  avisa(longo, '90')
})
verificar('CRLF não atrapalha', () => {
  ok(conferir('conclusao-1.md', CONCLUSAO().replace(/\n/g, '\r\n')), 'CRLF')
})

// ---- 2b. Porte, próximo passo, dificuldades, decisões e pendências ------------------------------------------
verificar('avaliação: Porte com valor válido e critério', () => {
  const com = (linha) => conferir('avaliacao-1.md', trocar(AVALIACAO, 'Porte: pequeno — um repositório, sem regra de negócio.', linha))
  for (const v of ['pequeno', 'médio', 'grande']) ok(com(`Porte: ${v} — critério.`), v)
  acusa(com(''), 'não tem a linha "Porte:"')
  acusa(com('Porte: enorme — critério.'), 'não vale')
  acusa(com('Porte: médio'), 'não vale')
})
verificar('avaliação: Próximo passo com um dos três valores', () => {
  const com = (linha) => conferir('avaliacao-1.md', trocar(AVALIACAO, 'Próximo passo: segue direto', linha))
  for (const v of ['segue direto', 'plano para o time aprovar', 'dúvidas para o time responder.']) ok(com(`Próximo passo: ${v}`), v)
  acusa(com(''), 'não tem a linha "Próximo passo:"')
  acusa(com('Próximo passo: codar'), 'não vale')
})
verificar('avaliação e plano: a seção de dificuldades é obrigatória', () => {
  ok(conferir('avaliacao-1.md', AVALIACAO), 'avaliação com "Nenhuma."')
  acusa(conferir('avaliacao-1.md', trocar(AVALIACAO, '## 7. Dificuldades e pendências previstas\nNenhuma.\n', '')), '## 7. Dificuldades e pendências previstas')
  ok(conferir('plano-1.md', PLANO), 'plano com "Nenhuma."')
  acusa(conferir('plano-1.md', trocar(PLANO, '## DIFICULDADES E PENDÊNCIAS PREVISTAS\nNenhuma.\n\n', '')), '## DIFICULDADES E PENDÊNCIAS PREVISTAS')
})

const TEXTOS_COM_REGISTROS = [
  ['conclusao-1.md', CONCLUSAO()],
  ['conclusao-1-ajuste-x.md', AJUSTE],
  ['textos-do-card-1.md', JUNTOS()]
]
const SEM_PENDENCIA = '**PENDÊNCIAS REGISTRADAS**\nNenhuma.\n\n'
verificar('pendências: rótulo obrigatório; "P<n> — …" ou "Nenhuma."', () => {
  for (const [nome, texto] of TEXTOS_COM_REGISTROS) {
    const com = (corpo) => conferir(nome, trocar(texto, SEM_PENDENCIA, `**PENDÊNCIAS REGISTRADAS**\n${corpo}\n\n`))
    ok(com('- P12 — título — importa [importante]\nP13 — outro — depois\n  continua na linha de baixo'), nome)
    acusa(conferir(nome, trocar(texto, SEM_PENDENCIA, '')), 'PENDÊNCIAS REGISTRADAS')
    acusa(com('- arrumar a tela depois'), 'fora do formato')
    acusa(com('- P12: título'), 'fora do formato')
    acusa(com(''), 'está vazia')
  }
})
verificar('pontos de atenção: obrigatórios nos três moldes, antes das decisões e das pendências', () => {
  const ATENCAO = '**PONTOS DE ATENÇÃO**\nNenhum.\n\n'
  for (const [nome, texto] of TEXTOS_COM_REGISTROS) {
    ok(conferir(nome, trocar(texto, ATENCAO, '**PONTOS DE ATENÇÃO**\n- só vale para a empresa X\n\n')), nome)
    acusa(conferir(nome, trocar(texto, ATENCAO, '')), 'PONTOS DE ATENÇÃO')
    acusa(conferir(nome, trocar(texto, ATENCAO, '**PONTOS DE ATENÇÃO**\n\n')), 'está vazia')
    const depois = trocar(trocar(texto, ATENCAO, ''), SEM_PENDENCIA, SEM_PENDENCIA + ATENCAO)
    acusa(conferir(nome, depois), 'fora de ordem')
    const decisao = '**DECISÕES**\n- x (decisão de Ana, 28/12/2026)\n\n'
    acusa(conferir(nome, trocar(texto, ATENCAO, decisao + ATENCAO)), 'fora de ordem')
  }
})
verificar('decisões: opcional; quando existe, cada linha termina pela origem', () => {
  for (const [nome, texto] of TEXTOS_COM_REGISTROS) {
    const com = (corpo) => conferir(nome, trocar(texto, SEM_PENDENCIA, `**DECISÕES**\n${corpo}\n\n${SEM_PENDENCIA}`))
    ok(conferir(nome, texto), `${nome} sem DECISÕES`)
    ok(com('- usa o campo novo (decisão de Ana, 28/12/2026)\n- frase longa\n  que quebra (decisão de Bia, 28/12/2026).'), nome)
    acusa(com('- usa o campo novo'), 'Decisão sem a origem')
    acusa(com('- usa o campo novo (decisão de Ana, 28/12)'), 'Decisão sem a origem')
    acusa(com(''), 'tire o rótulo')
  }
})
verificar('decisões e pendências vêm antes de PONTOS PARA DECIDIR, decisões primeiro', () => {
  const depois = trocar(CONCLUSAO(), SEM_PENDENCIA, '') + '\n**PENDÊNCIAS REGISTRADAS**\nNenhuma.\n'
  acusa(conferir('conclusao-1.md', depois), 'fora de ordem')
  const trocadas = trocar(CONCLUSAO(), SEM_PENDENCIA, `${SEM_PENDENCIA}**DECISÕES**\n- x (decisão de Ana, 28/12/2026)\n\n`)
  acusa(conferir('conclusao-1.md', trocadas), 'fora de ordem')
})

// ---- 3. Bloco cercado não conta como seção ----------------------------------------------------------------
verificar('título e rótulo dentro de ``` não contam', () => {
  const cercado = (t) => '```md\n' + t + '```\n'
  acusa(conferir('conclusao-1.md', CONCLUSAO().replace('**ENTREGA**\n- Repo: commit.', cercado('**ENTREGA**\n'))), 'ENTREGA')
  acusa(conferir('plano-1.md', trocar(PLANO, '## COMO PROVAR\n- sintaxe\n', cercado('## COMO PROVAR\n- sintaxe\n'))), '## COMO PROVAR')
  ok(conferir('conclusao-1.md', CONCLUSAO() + '\n' + cercado('# Título de exemplo\n## Teste 1: x\n')), 'exemplo cercado dentro da conclusão')
  ok(conferir('comentario-1-x.md', COMENTARIO + '\n' + cercado('# Exemplo\n')), 'comentário com exemplo cercado')
})
verificar('IP e número de linha valem dentro do bloco cercado', () => {
  const t = CONCLUSAO() + '\n```\nssh 10.1.2.3 ; ver a.php:7\n```\n'
  const r = conferir('conclusao-1.md', t)
  acusa(r, '10.1.2.3')
  acusa(r, 'a.php:7')
})

// ---- 4. A linha de comando --------------------------------------------------------------------------------
verificar('CLI: saída 0, 1 e 2', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'conferir-documento-'))
  try {
    const grava = (nome, texto) => {
      const c = join(pasta, nome)
      writeFileSync(c, texto)
      return c
    }
    const rodar = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' })
    const bom = grava('conclusao-1.md', CONCLUSAO())
    const ruim = grava('conclusao-2.md', trocar(CONCLUSAO(), '- x', '- a.php:5'))
    const aviso = grava('conclusao-3.md', CONCLUSAO().replace('@Ana\n\n', ''))
    const desconhecido = grava('relatorio-1.md', 'x\n')

    let r = rodar(bom)
    assert(r.status === 0 && r.stdout.includes('Conclusão') && r.stdout.includes('sem problema'), `0: ${r.status} ${r.stdout}`)
    r = rodar(aviso)
    assert(r.status === 0 && r.stdout.includes('aviso:'), `aviso não conta: ${r.status} ${r.stdout}`)
    r = rodar(ruim)
    assert(r.status === 1 && r.stdout.includes('PROBLEMA:') && r.stdout.includes('a.php:5'), `1: ${r.status} ${r.stdout}`)
    r = rodar(bom, ruim)
    assert(r.status === 1, `um bom e um ruim dá 1: ${r.status}`)
    r = rodar(desconhecido)
    assert(r.status === 2 && r.stdout.includes('Nomes aceitos'), `2 desconhecido: ${r.status} ${r.stdout}`)
    r = rodar(join(pasta, 'conclusao-9.md'))
    assert(r.status === 2 && r.stdout.includes('não existe'), `2 inexistente: ${r.status}`)
    r = rodar()
    assert(r.status === 2 && r.stderr.includes('uso:'), `2 sem argumento: ${r.status}`)
    r = rodar(ruim, desconhecido)
    assert(r.status === 2, `2 vale sobre 1: ${r.status}`)

    // Na skill o arquivo se chama conferir.mjs: o principal não pode depender do nome.
    const copia = join(pasta, 'conferir.mjs')
    writeFileSync(copia, readFileSync(SCRIPT))
    r = spawnSync(process.execPath, [copia, bom], { encoding: 'utf8' })
    assert(r.status === 0 && r.stdout.includes('sem problema'), `cópia conferir.mjs: ${r.status} ${r.stdout} ${r.stderr}`)
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
})

// ---- 5. O conferidor e o documento concordam --------------------------------------------------------------
const DOC = readFileSync(join(RAIZ, 'docs', 'PADRAO-DOCUMENTOS.md'), 'utf8').replace(/\r\n/g, '\n')
const NOME_DO_MOLDE = {
  1: ['avaliacao', 'avaliacao-12345.md'],
  2: ['duvidas', 'duvidas-12345.md'],
  3: ['plano', 'plano-12345.md'],
  4: ['conclusao', 'conclusao-12345.md'],
  5: ['roteiro', 'roteiro-12345.md'],
  6: ['juntos', 'textos-do-card-12345.md'],
  7: ['ajuste', 'conclusao-12345-ajuste-tela.md'],
  8: ['pedido', 'pedido-12345.md'],
  9: ['comentario', 'comentario-12345-assunto.md']
}
function moldes() {
  const linhas = DOC.split('\n')
  const lista = {}
  for (let i = 0; i < linhas.length; i++) {
    const m = /^### 4\.(\d+) /.exec(linhas[i])
    if (!m) continue
    let a = i + 1
    while (a < linhas.length && !/^```/.test(linhas[a]) && !/^#{2,3} /.test(linhas[a])) a++
    if (!/^```/.test(linhas[a] ?? '')) continue
    let f = a + 1
    while (f < linhas.length && !/^```/.test(linhas[f])) f++
    lista[Number(m[1])] = linhas.slice(a + 1, f).join('\n') + '\n'
  }
  return lista
}
verificar('o documento tem os nove moldes', () => {
  const m = moldes()
  for (let n = 1; n <= 9; n++) assert(m[n], `sem molde em ### 4.${n}`)
})
for (let n = 1; n <= 9; n++) {
  verificar(`o molde do §4.${n} (${NOME_DO_MOLDE[n][0]}) passa no conferidor sem problema`, () => {
    const molde = moldes()[n]
    assert(molde, `sem molde em ### 4.${n}`)
    const [tipo, nome] = NOME_DO_MOLDE[n]
    const r = conferir(nome, molde)
    assert(r.tipo === tipo, `tipo ${r.tipo}, esperava ${tipo}`)
    ok(r, `molde ${n}`)
  })
}
verificar('os tetos do §6 do documento são os da tabela TIPOS', () => {
  const doc = DOC.slice(DOC.indexOf('## 6. Tamanho'))
  const tabela = {}
  for (const m of doc.matchAll(/^\| (.+?) \| (\d+) \|$/gm)) tabela[m[1]] = Number(m[2])
  assert(Object.keys(tabela).length === Object.keys(TIPOS).length, `linhas na tabela: ${JSON.stringify(tabela)}`)
  for (const [tipo, def] of Object.entries(TIPOS)) assert(tabela[def.rotulo] === def.teto, `${tipo} (${def.rotulo}): conferidor ${def.teto}, documento ${tabela[def.rotulo]}`)
})
verificar('TIPOS expõe as seções de cada tipo', () => {
  assert(Object.keys(TIPOS).length === 9, 'nove tipos')
  assert(TIPOS.avaliacao.secoes.length === 7 && TIPOS.conclusao.secoes.length === 9 && TIPOS.roteiro.secoes.length === 5 && TIPOS.plano.secoes.length === 9, 'contagens')
})

console.log(falhou ? `\n${falhou} falha(s).` : '\nTudo certo.')
process.exit(falhou ? 1 : 0)
