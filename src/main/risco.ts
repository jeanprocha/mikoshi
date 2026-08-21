/**
 * Classifica uma chamada de ferramenta pela REVERSIBILIDADE do efeito.
 *
 * Regra do Jean: o que dá para desfazer não deve interromper — basta guardar
 * o original antes. O que é permanente precisa da autorização dele.
 *
 * Princípio de projeto: falha fechada. Comando que não sabemos classificar é
 * tratado como irreversível e vira pedido de confirmação. Errar pedindo demais
 * custa um clique; errar liberando demais custa um arquivo.
 */

export type Classe =
  /** Só observa. Passa direto. */
  | { classe: 'livre' }
  /** Altera algo que sabemos copiar antes. Passa direto, com backup. */
  | { classe: 'reversivel'; caminhos: string[]; motivo: string }
  /** Permanente ou de efeito externo. Exige confirmação do Jean. */
  | { classe: 'irreversivel'; motivo: string }

const FERRAMENTAS_LIVRES = new Set([
  'Read',
  'Glob',
  'Grep',
  'WebSearch',
  'WebFetch',
  'TodoWrite',
  'ToolSearch',
  'NotebookRead'
])

const FERRAMENTAS_DE_ARQUIVO = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])

/** Comandos que apenas leem: liberados sem cópia. */
const LEITURA_PURA =
  /^(?:ls|dir|pwd|cd|cat|type|head|tail|find|findstr|grep|rg|wc|echo|whoami|hostname|date|which|where|tree|du|df|ps|top|env|printenv|man|help|history|stat|file|diff|sort|uniq|awk|sed\s+-n|jq|curl\s+-[sIL]*\s*(?:https?:\/\/\S+)?$)\b/i

const CMDLETS_LEITURA =
  /^(?:Get-\w+|Test-Path|Select-\w+|Where-Object|Measure-\w+|Format-\w+|Out-String|Resolve-Path|Split-Path|Join-Path|Convert(?:From|To)-\w+|Compare-Object|Write-(?:Output|Host))\b/i

/** Subcomandos de git que só consultam. `git commit`, por exemplo, fica fora. */
const GIT_LEITURA =
  /^git\s+(?:status|log|diff|show|branch|remote|rev-parse|describe|blame|ls-files|ls-remote|shortlog|tag\s*$|config\s+--get|count-objects)\b/i

/**
 * Efeitos que nenhuma cópia local desfaz: saem da máquina, mexem no sistema
 * ou destroem em escala. Precisam do Jean.
 */
const IRREVERSIVEL: Array<{ re: RegExp; motivo: string }> = [
  { re: /\bgit\s+push\b/i, motivo: 'publica commits num repositório remoto' },
  { re: /\bgit\s+(?:reset\s+--hard|clean\s+-[a-z]*f)/i, motivo: 'descarta alterações sem cópia' },
  { re: /\bnpm\s+(?:publish|unpublish)\b/i, motivo: 'publica pacote' },
  { re: /\b(?:npm|pnpm|yarn|pip|winget|choco|scoop)\s+(?:install|add|uninstall|remove)\b/i, motivo: 'instala ou remove programas' },
  { re: /\b(?:Install|Uninstall|Update)-(?:Package|Module|WindowsFeature)\b/i, motivo: 'mexe em programas do sistema' },
  { re: /\breg(?:\.exe)?\s+(?:add|delete|import)\b|\bSet-ItemProperty\b.*HK(?:LM|CU)|New-ItemProperty\b.*HK/i, motivo: 'altera o registro do Windows' },
  { re: /\b(?:Stop|Start|Restart|Set)-Service\b|\bsc(?:\.exe)?\s+(?:config|delete|stop|start)\b/i, motivo: 'mexe em serviços do Windows' },
  { re: /\b(?:shutdown|Restart-Computer|Stop-Computer|logoff)\b/i, motivo: 'desliga ou reinicia o computador' },
  { re: /\bformat\b|\bdiskpart\b|\bmkfs\b/i, motivo: 'formata disco' },
  { re: /\bClear-RecycleBin\b/i, motivo: 'esvazia a lixeira do Windows' },
  { re: /\b(?:Invoke-WebRequest|Invoke-RestMethod|curl|wget)\b[^|]*-(?:Method|X)\s*(?:POST|PUT|PATCH|DELETE)/i, motivo: 'envia dados para fora' },
  { re: /\bcurl\b[^|]*(?:-d|--data|-F|--form|-T|--upload-file)\b/i, motivo: 'envia dados para fora' },
  { re: /\bSend-(?:MailMessage|SmtpMail)\b/i, motivo: 'envia e-mail' },
  { re: /\b(?:ssh|scp|rsync)\b/i, motivo: 'age em outra máquina' },
  { re: /\bdocker\s+(?:push|rm|rmi|system\s+prune)\b/i, motivo: 'apaga ou publica imagens' },
  { re: /\b(?:Set-ExecutionPolicy|icacls|takeown|net\s+user|net\s+localgroup)\b/i, motivo: 'altera segurança do sistema' },
  { re: /\b(?:schtasks|Register-ScheduledTask)\b/i, motivo: 'cria tarefa agendada' },
  { re: />\s*(?:\/dev\/sd|\\\\\.\\PhysicalDrive)/i, motivo: 'escreve direto no disco' }
]

/** Apagar/mover arquivos: reversível SE conseguirmos identificar os alvos. */
const APAGA_OU_MOVE =
  /\b(?:rm|del|erase|unlink|Remove-Item|ri|rd|rmdir|mv|move|Move-Item|mi|Rename-Item|rni)\b/i

/**
 * Alvos perigosos demais para tratar como reversível.
 *
 * São dois testes porque a âncora difere: raiz de disco só conta como alvo
 * quando é o token inteiro, enquanto uma pasta de sistema conta em qualquer
 * posição — `C:\Windows` não tem espaço antes de `\Windows`.
 */
const ALVO_RAIZ = /(?:^|\s)(?:[a-z]:[\\/]?(?=\s|$)|[\\/](?=\s|$)|~[\\/]?(?=\s|$)|\*(?=\s|$))/i

const ALVO_SISTEMA =
  /(?:[\\/]|^|\s)(?:Windows|Program Files(?:\s*\(x86\))?|System32|ProgramData|AppData[\\/]Roaming[\\/]Microsoft|etc|usr|bin|sbin|boot|var[\\/]log)(?:[\\/]|\s|$)|\$env:(?:SystemRoot|windir|ProgramFiles|ProgramData)|%(?:SystemRoot|windir|ProgramFiles)%/i

/** Redirecionamento que sobrescreve arquivo: reversível se soubermos o alvo. */
const REDIRECIONA = />\s*(?!>)\s*["']?([^\s"'|;&]+)/

export function classificar(ferramenta: string, entrada: Record<string, unknown>): Classe {
  // Ferramentas próprias da Mikoshi (sentidos) só observam.
  if (ferramenta.startsWith('mcp__mikoshi__')) return { classe: 'livre' }
  if (FERRAMENTAS_LIVRES.has(ferramenta)) return { classe: 'livre' }

  if (FERRAMENTAS_DE_ARQUIVO.has(ferramenta)) {
    const caminho = typeof entrada.file_path === 'string' ? entrada.file_path : null
    const notebook = typeof entrada.notebook_path === 'string' ? entrada.notebook_path : null
    const alvo = caminho ?? notebook
    if (!alvo) return { classe: 'irreversivel', motivo: 'não identifiquei o arquivo alvo' }
    return {
      classe: 'reversivel',
      caminhos: [alvo],
      motivo: ferramenta === 'Write' ? 'escreve um arquivo' : 'edita um arquivo'
    }
  }

  const comando =
    typeof entrada.command === 'string'
      ? entrada.command
      : typeof entrada.script === 'string'
        ? entrada.script
        : null

  if (comando !== null) return classificarComando(comando)

  return { classe: 'irreversivel', motivo: `não sei avaliar a ferramenta ${ferramenta}` }
}

function classificarComando(comando: string): Classe {
  const limpo = comando.trim()
  if (!limpo) return { classe: 'irreversivel', motivo: 'comando vazio' }

  // Sempre checar o irreversível primeiro: um trecho perigoso em qualquer
  // ponto da linha contamina o comando inteiro.
  for (const { re, motivo } of IRREVERSIVEL) {
    if (re.test(limpo)) return { classe: 'irreversivel', motivo }
  }

  // Um comando composto vale pelo pedaço mais arriscado.
  const partes = limpo
    .split(/&&|\|\||;|\n|\|/)
    .map((p) => p.trim())
    .filter(Boolean)

  const caminhos: string[] = []
  let houveEscrita = false

  for (const parte of partes) {
    const soLeitura =
      LEITURA_PURA.test(parte) || CMDLETS_LEITURA.test(parte) || GIT_LEITURA.test(parte)

    const redirecionado = parte.match(REDIRECIONA)
    if (redirecionado) {
      houveEscrita = true
      caminhos.push(redirecionado[1])
      continue
    }

    if (APAGA_OU_MOVE.test(parte)) {
      if (ALVO_RAIZ.test(parte) || ALVO_SISTEMA.test(parte)) {
        return { classe: 'irreversivel', motivo: 'apaga em caminho crítico ou por curinga amplo' }
      }
      if (/-Recurse\b|\s-r\b|\s-rf\b|\s-fr\b|\/s\b/i.test(parte)) {
        return { classe: 'irreversivel', motivo: 'apaga uma árvore inteira de arquivos' }
      }
      houveEscrita = true
      caminhos.push(...extrairCaminhos(parte))
      continue
    }

    if (!soLeitura) {
      // Qualquer outra coisa: não conseguimos provar que dá para desfazer.
      return {
        classe: 'irreversivel',
        motivo: 'não consigo garantir que dê para desfazer este comando'
      }
    }
  }

  if (!houveEscrita) return { classe: 'livre' }
  if (caminhos.length === 0) {
    return { classe: 'irreversivel', motivo: 'não identifiquei quais arquivos seriam afetados' }
  }
  return { classe: 'reversivel', caminhos, motivo: 'apaga, move ou sobrescreve arquivos' }
}

/** Extrai os alvos de um comando de remoção/movimentação. */
function extrairCaminhos(parte: string): string[] {
  const achados: string[] = []
  // Aspas primeiro (caminhos com espaço), depois tokens soltos.
  for (const m of parte.matchAll(/["']([^"']+)["']/g)) achados.push(m[1])

  const semAspas = parte.replace(/["'][^"']*["']/g, ' ')
  for (const token of semAspas.split(/\s+/).slice(1)) {
    if (!token || token.startsWith('-') || token.startsWith('/')) continue
    if (/^\$|^\{|^\(/.test(token)) continue // variável ou expressão: não dá para resolver
    achados.push(token)
  }
  return achados.filter((c) => !c.includes('*'))
}
