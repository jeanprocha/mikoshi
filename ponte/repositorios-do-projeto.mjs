// Os repositórios de um projeto, quando a Configuração da web não lista nenhum (28/12/2026).
//
// Por quê existe: o fluxo por conta nasceu num projeto de vários repositórios dentro da pasta dele. Projeto de UM repositório só, em que a
// pasta do projeto É o repositório, vem da web com a lista vazia: a `fonte` de um fato era recusada ("Os que existem: (nenhum)") e a sessão
// não tinha a branch base. A regra mora aqui para `configuracao_do_projeto` e o registro do trabalho responderem a mesma coisa.
//
// Arquivo solto da ponte: só importa o Node.
import { existsSync, readFileSync } from 'node:fs'
import { basename, isAbsolute, join, resolve } from 'node:path'

const ehTexto = (v) => typeof v === 'string'
const ehObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

const lerJson = (caminho) => {
  try {
    return JSON.parse(readFileSync(caminho, 'utf8'))
  } catch {
    return null
  }
}

/** A pasta do projeto como a ponte a conhece (`mikoshi-web/projetos.json`, o mesmo de `projetos`), ou null. */
function pastaDoProjeto(casa, apelido) {
  const lista = lerJson(join(casa, 'mikoshi-web', 'projetos.json'))
  const p = (Array.isArray(lista) ? lista : []).find((x) => x?.apelido === apelido)
  // Relativa dependeria de onde o processo nasceu: não serve para achar o clone.
  return ehTexto(p?.pasta) && isAbsolute(p.pasta) ? resolve(p.pasta) : null
}

/**
 * A `branchBase` declarada na base de conhecimento, só quando não há o que escolher: exatamente um ambiente fora de produção, com ela em texto.
 * A precedência das pastas é a de `src/main/pastaIA.ts`: `docs/.IA`; a `.IA` da raiz só quando a `docs/.IA` não existe.
 */
export function baseDeclarada(pasta) {
  const nova = join(pasta, 'docs', '.IA')
  const relativa = existsSync(nova) ? 'docs/.IA' : '.IA'
  const arquivo = `${relativa}/environment/ambientes.json`
  const ambientes = lerJson(join(pasta, arquivo))
  const foraDeProducao = ehObjeto(ambientes)
    ? Object.entries(ambientes).filter(([nome]) => !/prod/i.test(nome))
    : []
  const [nome, valor] = foraDeProducao.length === 1 ? foraDeProducao[0] : []
  const base = ehTexto(valor?.branchBase) ? valor.branchBase.trim() : ''
  return { arquivo, ...(base ? { base, ambiente: nome } : {}) }
}

/**
 * `daWeb` é `git.repositorios` da configuração. Com item, volta como veio. Vazia, e a pasta do projeto com `.git`, volta UM repositório
 * deduzido no mesmo formato (`pasta`, `branchBase?`), com `deduzido`: a frase que diz de onde ele saiu. Sem `.git`, lista vazia. Nunca lança.
 */
export function repositoriosDoProjeto({ casa, apelido, daWeb }) {
  if (Array.isArray(daWeb) && daWeb.length) return daWeb
  const pasta = pastaDoProjeto(casa, apelido)
  if (!pasta || !existsSync(join(pasta, '.git'))) return []
  const { arquivo, base, ambiente } = baseDeclarada(pasta)
  const origem = base
    ? `a branch base ${base} vem do ambiente "${ambiente}" de ${arquivo}`
    : `sem branch base: ${arquivo} não declara um único ambiente fora de produção com branchBase`
  return [
    {
      nome: basename(pasta),
      pasta,
      ...(base ? { branchBase: base } : {}),
      deduzido: `A pasta do projeto é o próprio repositório (a Configuração não lista nenhum); ${origem}.`
    }
  ]
}
