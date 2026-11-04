# Avaliação: serviço do C7 pela api/v1 (itens 2.1 + 3.3)

Atividade `rein-2026-11-03-servico-do-c7-pela-api-v1-do-ctrl-e-checklist-2-1-a-get-serv`, concluída em 04/11/2026.
Duas frentes: a Mikoshi e o chat da web. Nada desta lista foi aplicado ainda.

## Resultado

**A entrega está certa.** A busca de serviço não lê mais o banco do Ctrl-e, e a `GET /servicos` saiu da api/v1.
- Merge: Api `78fe7b4`, site `ce353a8`, Ctrle `78451eb9c`.
- Suíte no código final: Api com 1328 de 1329 verdes (só o vermelho conhecido), site com 2084 de 2084.
- Provado na tela pelo Jean depois do reload: C1, C3, C4, C5 e C7. O C6 foi provado pela consequência na tela. O C2 ficou sem prova, porque o catálogo tem só 4 serviços.
- Em aberto: 9 pendências registradas (a p-5 foi trocada pela p-9), e o documentador de fundo ainda deve corrigir `ARMADILHAS.md:170-181`.

**O custo foi alto demais.**

| | Esta atividade | Sexta atividade da REIN |
|---|---|---|
| Custo | **US$ 92,90** | US$ 27 |
| Tempo de trabalho | 4,9 h, em 27,3 h corridas (22,3 h com cartão aberto) | 1h57 |
| Fases | 7 aprovadas no plano, 17 no fim, 15 repetições | |
| Cartões para o Jean | 26 | |

Custo medido por trecho (soma dos eventos de uso: US$ 79,24; os outros US$ 13,66 não aparecem nesses eventos):

| Trecho | US$ | O que travou |
|---|---|---|
| SPEC e plano | 5,77 | |
| Prova da porta | 18,49 | ambiente errado, `numtemp` no lugar do `idos`, preço 0 |
| Fases 4, 5, 6 e guarda de comentários | 26,46 | 7 recusas da guarda |
| Review e fase 13 | 13,89 | |
| Publicação | 0,43 | |
| QA e fases 14 e 15 | 5,91 | rodou contra código velho |
| Reloads | 1,27 | |
| Fechamento até o merge | 7,01 | commit incompleto, suíte velha |

O que mais valeu foi a prova da porta antes de remover: ela achou o **preço R$ 0,00** em todo serviço, que iria para a tela.

## Frente 1: a Mikoshi

### Defeitos que custaram mais

| # | Defeito | Onde | Efeito | Correção proposta |
|---|---|---|---|---|
| 1 | A recusa da guarda de rastros mostra só 6 trechos. O regex não pega "C6 da SPEC" nem "(C6/C7 da SPEC)", e "(C7)" casa com o nome do produto. **Defeito meu, de 02/11.** | `arquiteta.ts:6094`, `rastros.ts:16-17` | 5 tentativas e 2 triagens na fase 4 | Listar tudo de uma vez e completar o regex, sem casar o produto C7 |
| 2 | O snapshot da fase é o diff acumulado da atividade inteira, com todos os repositórios. | `arquiteta.ts:4465`, `:6107` | A fase 5 (Ctrle) foi recusada por linhas da Api. O arquivo só se renova quando a fase fecha ok, então ela fica presa | A guarda olha só o repositório da fase e o que mudou nela |
| 3 | `publicar_codigo` só aceita `arquivosTocados`, e essa lista ficou incompleta. A recusa é dita e ninguém é obrigado a resolver. | `arquiteta.ts:5996-6014` | Commits que não funcionavam sozinhos: classe nova fora do commit, rota apontando para método removido. O merge seria da árvore errada | Recusar entrega para QA ou merge com árvore diferente do commit. Falta confirmar por que a lista veio incompleta (hipótese: a conta entre snapshots em `:4321-4331`) |
| 4 | Publicar não pede reload do php-fpm, e nada mede se o servidor serve o código novo. | fase de ambiente, QA | 2 rodadas de QA contra código velho, e as fases 14 e 15 procurando defeito que não existia | O plano que troca código exige o reload e a conferência funcional antes de a QA começar |
| 5 | Rodada de QA inválida conta no limite, e a "terceira só com o Jean" não tem caminho no código. | `atividades.ts:3788`, `ferramentas-qa.ts:477` | A prova de tela ficou toda com o Jean, à mão | Dar à resposta do Jean um jeito de liberar a rodada, e não contar a rodada feita sobre código velho |
| 6 | A suíte do review envelhece e nada avisa. | `suiteDoReview`, cartão de merge | O cartão de merge saiu com a suíte de antes de 7 arquivos de produção mudarem | O cartão compara a hora da suíte com o último commit e recusa se estiver velha |

### Defeitos menores

| # | Defeito | Efeito |
|---|---|---|
| 7 | A resposta do Jean não chega à QA: o prompt copia o `comoProvar` da fase | A QA usou a OS 20, que o Jean tinha trocado |
| 8 | A Arquiteta escolheu o ambiente errado na fase 1 e escreveu "OS 20 tem numtemp…", misturando os dois números | O techlead trocou `numtemp` por `idos` duas vezes |
| 9 | O teto de 2 escritas soltas conta comando só de leitura, e o plano exige 2 passos | Passo de enfeite: `php artisan --version` |
| 10 | A guarda recusa `;`, e a ficha de homologação não tem pasta de prova fora da raiz web | PHP de uma linha que falhou, e script em `/var/www/html` |
| 11 | Conferência "deve sair sem erro" não compara nada, e num `grep` o sucesso sai com código 1 | Falso alarme possível, e prova vazia |
| 12 | "No ar agora" ignorou a publicação das 00:25, e o selo "QA reprovada" não muda depois da prova do Jean | Cartão de merge com informação errada |
| 13 | A justificativa do cartão pode estar errada: um plano pedia republicar sem nada novo | Quase publicou de novo à toa |
| 14 | A ferramenta `ver_tela` não digita, e `testar_na_tela` é só da QA | Sem QA, ninguém além do Jean prova uma busca na tela |
| 15 | O molde mandado copiar tem comentários proibidos (p-1 e p-2) | O dev copia o comentário junto |
| 16 | Mensagem colada na Nova atividade virou uma atividade de US$ 10 só para escrever um pedido | Gasto evitável; a PO poderia devolver ao chat |

### O que funcionou

- O teste de provar a porta antes de remover.
- O `comentarioPedeMudanca`: teria barrado o merge com o comentário errado. Quase pegou o próprio Jean, então a tela deve avisar antes.
- A Arquiteta recusou preencher lacunas em branco como prova.
- As fases de medição da linha de base.

## Frente 2: o chat da web

**Começou repetindo o que o cartão dizia e terminou encontrando a causa sozinho.** Ele gravou cerca de 15 regras no checklist, sem repetir os erros que elas cobrem.

| Quando | O que aconteceu |
|---|---|
| Início | Recomendou executar com `numtemp` no lugar do `idos`. Escreveu "deve ser" e pediu ao Jean para conferir |
| Meio | Rastreou o preço camada por camada e chegou à troca de chave, melhor que a minha proposta. Mediu antes do envio e usou `php -r` para não criar arquivo |
| Fim | Achou o corte em 6 trechos, o snapshot acumulado e a árvore diferente do commit quando foi perguntado. Testou o comentário contra a trava |

**O que ainda precisou de mim:**
- Responde parte das perguntas e recomenda antes de terminar.
- Repete a justificativa do cartão como fato (a "correção da fase 14").
- Compara sem checar a base: fuso de horário, prova anterior ao fato.
- Propõe caminho sem ver se a ferramenta deixa ("eu autorizo a rodada 3").
- Cita o botão sem ler a tela.
- Não olha sozinho o estado dos repositórios antes de publicar.

**O limite:** as regras estão no checklist desta atividade da REIN, e o chat só as segue enquanto se lembra de reler. Em outro projeto, elas não existem.

**Proposta:** levar "Como avaliar um cartão" para o prompt do chat em `ponte/conversa-projeto.mjs`, com as regras que valem para todo projeto, e deixar no checklist só os fatos da REIN.

## Erros meus nesta atividade

- A guarda de rastros com o corte em 6 trechos é minha.
- Recomendei aprovar com comentário um plano que precisava de devolução (a linha de base).
- Passei ao Jean o número "1001", que era chute.
- Sugeri que a Arquiteta podia mexer na `.IA` antes do merge, e ela não pode.
- Aceitei script em `/var/www/html` numa rodada, contra a regra, porque a pasta já existia.
- Refiz o pedido do chat sem perguntar, quando o corte estava na plataforma.

## O que foi aplicado (04/11)

Decisões do Jean: a regra de comentários de 02/11 fica como está; sem teto de custo, com o foco em agilizar; o item 14 se avalia depois do 5.

| # | O que mudou | Onde |
|---|---|---|
| 1 | A recusa lista tudo (teto de 60 linhas). O regex pega "C6 da SPEC" e "(C6/C7 da SPEC)" e deixa passar o produto "(C7)" | `rastros.ts` |
| 2 | A guarda mede o diff na hora e olha só o repositório e os arquivos da fase | `conferirDiffDaFase`, `diffSoDaFase` |
| 3 | Causa achada: cada tentativa sobrescrevia `arquivosTocados`. Agora acumula. A entrega à QA e o merge recusam arquivo fora do commit | `atividades.ts`, `arvoresForaDoCommit` |
| 4 | Plano que troca código de servidor com `publicacao.reload` deixa o reload pendente. O "Rodei" do Jean limpa; a entrega à QA e o merge recusam antes disso. Site estático (`escritaExtra`) não conta | `planoTrocaCodigoDoServidor` |
| 5 | Ferramenta `pedir_rodada_extra_da_qa`: cartão ao Jean, e o clique libera a rodada. Com o item 4, a rodada não roda mais sobre código velho | `liberarRodadaExtraDaQa` |
| 6 | O merge recusa suíte anterior a uma fase de código, sem medição depois, no repositório que tem suíte | `suiteVelhaNoMerge` |
| 7 | Causa achada: o corte guardava os complementos mais antigos, e 12 não chegaram à QA. Agora vêm os mais novos primeiro, com teto de 3000 | `blocoDosComplementosDoJean` |
| 8 | Regra no plano: ambiente pela ficha, e parâmetro ao legado com `arquivo:linha` de quem já chama | `metodologia.md` |
| 9 | O plano aceita 1 passo: acabou o passo de enfeite | `ambiente.mjs` |
| 10 | Redirecionamento para `.php` é recusado fora da pasta de prova, e a recusa ensina `php -r`. **Falta a pasta de prova na ficha de homologação** | `redirecionamentoParaPhp` |
| 11 | Conferência por comando exige `esperado_texto` ou `esperado_vazio`; com vazio, vale a saída, não o código | `arquiteta.ts`, `ambiente.mjs` |
| 12 | Conferência que falha não tira a publicação do "No ar agora". O selo da QA mostra a hora da rodada | `arquiteta.ts`, `Pedido.tsx` |
| 13 | O índice guarda a impressão digital de cada envio. Plano só com envios idênticos é recusado, e o cartão avisa quando parte é idêntica | `enviosSemNovidade` |
| 14 | Avaliado depois do 5: **não precisa de ferramenta nova**. Critério de tela já exige QA, que tem `testar_na_tela`, e agora a rodada extra existe. Abrir digitação ao techlead duplicaria o papel da QA | sem mudança |
| 15 | Regra do dev: copiar o código do molde, não os comentários. **Os comentários do molde em si (p-1, p-2) são atividade da REIN** | `metodologia.md` |
| 16 | Regra da PO: pedido que só quer um texto volta ao chat, sem atividade | `metodologia.md` |
| Chat | "Como avaliar um cartão" está no prompt de todo projeto. Os fatos da REIN ficam no checklist | `conversa-projeto.mjs` |
| Tela | Comentário de merge que a trava barraria é avisado antes do clique | `compartilhado/cartao.ts` (mikoshi-web) |

Sem prova real ainda: a próxima atividade da REIN (2.2 lojas) é a prova.
