<?php
/**
 * Consulta SQL só de leitura num dos ambientes do DKT (docs/G8.8-AMBIENTE-DKT.md,
 * Fase 3 do G.8.8a, endurecida na revisão de 2026-09-07). Chamado só por
 * `ponte/ambiente.mjs`.
 *
 * Uso: php consulta.php <pastaProjeto> <credencial> <queryBase64>
 *
 * Lê `.env.ambientes` SOZINHO — o segredo (usuário/senha do banco) nunca
 * passa pelo processo Node nem pelo argv deste script. A única saída é uma
 * linha de JSON no stdout: nunca a string de conexão, nunca a senha, nem em
 * caso de erro (a exceção do PDO É capturada e a mensagem NÃO é ecoada crua —
 * o driver sqlsrv às vezes inclui o host/porta na exceção, e isso já é mais
 * do que deveria sair por aqui). O erro completo (redigido) vai para um log
 * na VPS; o chamador recebe só o SQLSTATE e uma mensagem curta.
 *
 * DECISÃO DE 2026-09-07 (docs/G8.8-AMBIENTE-DKT.md): a credencial de
 * homologação (`HOMOLOGACAO_DB` → usuário `SFA_HML`) é `db_owner` — escrita
 * plena, a mesma que a própria aplicação usa. O Jean decidiu reusá-la (base
 * carrega views, o banco de verdade é do lado do cliente e ele não tem
 * acesso, uso longo sem incidente). Isso significa que O SERVIDOR NÃO
 * IMPEDE ESCRITA NENHUMA — só o código deste arquivo (e de `guardaSql` em
 * src/main/ambientes.ts) impede. Por isso as travas abaixo são a defesa
 * inteira, não cinto de segurança redundante: revalidação da consulta,
 * isolamento READ UNCOMMITTED (nunca tomar lock num banco compartilhado),
 * LOCK_TIMEOUT curto, transação explícita com ROLLBACK sempre (inclusive no
 * caminho de sucesso — se algo escrever apesar de tudo, é desfeito), teto de
 * linhas, e trilha de auditoria.
 */

declare(strict_types=1);

/** Diretório de logs — mesmo nível deste script (`~/mikoshi-ponte/logs/` na VPS). */
$DIRETORIO_LOGS = __DIR__ . '/logs';
$LOG_ERRO = $DIRETORIO_LOGS . '/consulta.log';
$LOG_AUDITORIA = $DIRETORIO_LOGS . '/consulta-auditoria.log';

/**
 * Escreve uma linha num arquivo de log, criando o diretório e o arquivo com
 * permissão 600 se ainda não existirem. Nunca lança — logar não pode ser a
 * causa de uma falha nova.
 */
function logar(string $caminho, string $linha): void
{
    global $DIRETORIO_LOGS;
    try {
        if (!is_dir($DIRETORIO_LOGS)) {
            mkdir($DIRETORIO_LOGS, 0700, true);
        }
        $novo = !is_file($caminho);
        file_put_contents($caminho, $linha . "\n", FILE_APPEND | LOCK_EX);
        if ($novo) {
            chmod($caminho, 0600);
        }
    } catch (Throwable $e) {
        // Logar é melhor-esforço — nunca pode derrubar a consulta em si.
    }
}

/**
 * Tira do texto qualquer ocorrência literal de host/porta/usuário antes de
 * gravar no log de erro. A senha nunca chega a este ponto (não é passada
 * para esta função), mas host/usuário podem aparecer dentro da mensagem de
 * exceção do driver sqlsrv.
 */
function redigir(string $mensagem, array $segredos): string
{
    foreach ($segredos as $s) {
        if ($s !== '' && $s !== null) {
            $mensagem = str_replace((string) $s, '[REDIGIDO]', $mensagem);
        }
    }
    return $mensagem;
}

function falha(string $mensagem): void
{
    echo json_encode(['ok' => false, 'erro' => $mensagem]) . "\n";
    exit(1);
}

$pasta = $argv[1] ?? null;
$credencial = $argv[2] ?? null;
$queryB64 = $argv[3] ?? null;

if ($pasta === null || $credencial === null || $queryB64 === null) {
    falha('uso: consulta.php <pastaProjeto> <credencial> <queryBase64>');
}

$envPath = rtrim($pasta, '/\\') . '/.env.ambientes';
if (!is_file($envPath)) {
    falha("não encontrei {$envPath}");
}

$linhasEnv = file($envPath, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
if ($linhasEnv === false) {
    falha("não consegui ler {$envPath}");
}

$vars = [];
foreach ($linhasEnv as $linhaBruta) {
    $linha = trim($linhaBruta);
    if ($linha === '' || $linha[0] === '#') {
        continue;
    }
    $pos = strpos($linha, '=');
    if ($pos === false) {
        continue;
    }
    $chave = trim(substr($linha, 0, $pos));
    if ($chave === '') {
        continue;
    }
    $valor = trim(substr($linha, $pos + 1));
    $valor = preg_replace('/^([\'"])(.*)\1$/', '$2', $valor);
    $vars[$chave] = $valor;
}

$host = $vars["{$credencial}_HOST"] ?? null;
$porta = $vars["{$credencial}_PORT"] ?? '1433';
$nome = $vars["{$credencial}_NAME"] ?? null;
$usuario = $vars["{$credencial}_USER"] ?? null;
$senha = $vars["{$credencial}_PASS"] ?? null;

if (!$host || !$nome || !$usuario || $senha === null) {
    falha("credencial \"{$credencial}\" incompleta em {$envPath} (faltam HOST/NAME/USER/PASS)");
}

$query = base64_decode((string) $queryB64, true);
if ($query === false) {
    falha('query em base64 inválida');
}

// -----------------------------------------------------------------------
// Segunda linha de defesa: revalida a consulta com a MESMA regra de
// src/main/ambientes.ts (guardaSql), duplicada de propósito (linguagens
// diferentes, sem como compartilhar código entre TS e PHP) — este é o único
// ponto que de fato manda a consulta para o banco compartilhado, e não
// confia que quem chamou (a arquiteta, via ambiente.mjs) já validou direito.
// -----------------------------------------------------------------------

$LIMITE_TAMANHO_SQL = 4000;

$PALAVRAS_PROIBIDAS = [
    'INSERT', 'UPDATE', 'DELETE', 'DROP', 'ALTER', 'TRUNCATE', 'MERGE',
    'GRANT', 'REVOKE', 'DENY', 'BACKUP', 'RESTORE', 'SHUTDOWN', 'RECONFIGURE',
    'DBCC', 'KILL', 'WAITFOR', 'OPENROWSET', 'OPENQUERY', 'OPENDATASOURCE',
    'BULK', 'CREATE', 'USE', 'EXEC', 'EXECUTE',
];

/** Profundidade de parênteses em cada posição — para achar o SELECT de nível 0. */
function profundidadeParenteses(string $q): array
{
    $prof = [];
    $d = 0;
    $len = strlen($q);
    for ($i = 0; $i < $len; $i++) {
        $c = $q[$i];
        if ($c === '(') {
            $prof[$i] = $d;
            $d++;
        } elseif ($c === ')') {
            $d--;
            $prof[$i] = $d;
        } else {
            $prof[$i] = $d;
        }
    }
    return $prof;
}

/** Índice de início do último SELECT que está no nível 0 de parênteses. */
function indiceSelectFinal(string $q): int
{
    $prof = profundidadeParenteses($q);
    $ultimo = 0;
    if (preg_match_all('/\bSELECT\b/i', $q, $m, PREG_OFFSET_CAPTURE)) {
        foreach ($m[0] as [, $offset]) {
            if (($prof[$offset] ?? -1) === 0) {
                $ultimo = $offset;
            }
        }
    }
    return $ultimo;
}

/** Retorna null se ok, ou o motivo da recusa. */
function guardaSqlPhp(string $q, array $palavrasProibidas, int $limiteTamanho): ?string
{
    if ($q === '') {
        return 'consulta vazia';
    }
    if (strlen($q) > $limiteTamanho) {
        return "consulta longa demais (" . strlen($q) . " caracteres, limite {$limiteTamanho})";
    }
    if (str_contains($q, ';')) {
        return 'só uma instrução por consulta — sem ";" em posição nenhuma';
    }
    if (str_contains($q, '--')) {
        return 'usa comentário de linha ("--") — recusada';
    }
    if (str_contains($q, '/*') || str_contains($q, '*/')) {
        return 'usa comentário de bloco ("/* */") — recusada';
    }
    if (!preg_match('/^(?:SELECT|WITH)\b/i', $q)) {
        return 'só SELECT ou WITH — a consulta é sempre de leitura';
    }
    if (preg_match('/\bINTO\b/i', $q)) {
        return 'usa INTO — "SELECT ... INTO tabela" cria tabela, isso é escrita';
    }
    foreach ($palavrasProibidas as $palavra) {
        if (preg_match('/\b' . preg_quote($palavra, '/') . '\b/i', $q)) {
            return "usa palavra proibida de escrita/administração (\"{$palavra}\")";
        }
    }
    if (preg_match('/\bsp_\w*/i', $q)) {
        return 'chama stored procedure (prefixo "sp_")';
    }
    if (preg_match('/\bxp_\w*/i', $q)) {
        return 'chama procedure estendida (prefixo "xp_")';
    }
    $inicioFinal = indiceSelectFinal($q);
    $trechoFinal = substr($q, $inicioFinal);
    if (!preg_match('/^SELECT\s+(?:DISTINCT\s+|ALL\s+)?TOP\s+\d+\b/i', $trechoFinal)) {
        return 'sem TOP no SELECT final — precisa de um limite de linhas explícito (ex.: "SELECT TOP 100 ...")';
    }
    return null;
}

$q = trim((string) $query);
$motivoRecusa = guardaSqlPhp($q, $PALAVRAS_PROIBIDAS, $LIMITE_TAMANHO_SQL);
if ($motivoRecusa !== null) {
    falha("recusada pela segunda validação (consulta.php): {$motivoRecusa}");
}

// -----------------------------------------------------------------------
// Execução: isolamento READ UNCOMMITTED (nunca segurar lock num banco
// compartilhado — uma consulta pesada travando o sistema do cliente é tão
// grave quanto uma escrita), LOCK_TIMEOUT curto, transação explícita e
// ROLLBACK sempre no fim (inclusive no caminho de sucesso — se algo
// escreveu apesar de tudo, é desfeito).
// -----------------------------------------------------------------------

$inicio = microtime(true);
$numeroLinhas = 0;
$statusAuditoria = 'falhou';

try {
    // TrustServerCertificate=yes: o certificado do SQL Server da DKT não é
    // confiável na VPS (o próprio .env do DKT tem
    // DB_TRUST_SERVER_CERTIFICATE=yes, mesma razão) — sem isto o ODBC 18
    // recusa a conexão por padrão. LoginTimeout curto: falha rápido se o
    // host não responder, em vez de prender o processo.
    $dsn = "sqlsrv:Server={$host},{$porta};Database={$nome};TrustServerCertificate=yes;LoginTimeout=10";
    // PDO::ATTR_TIMEOUT não é suportado por este driver pdo_sqlsrv — setá-lo
    // no construtor falha com "SQLSTATE[IMSSP]: An unsupported attribute was
    // designated on the PDO object", ANTES de qualquer tentativa de rede
    // (diagnosticado ao vivo na VPS, 2026-09-07). O timeout de consulta
    // correto neste driver é a constante específica dele,
    // PDO::SQLSRV_ATTR_QUERY_TIMEOUT — o login em si já tem seu próprio
    // limite via LoginTimeout no DSN, acima.
    $pdo = new PDO($dsn, $usuario, $senha, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::SQLSRV_ATTR_QUERY_TIMEOUT => 20,
    ]);

    $pdo->beginTransaction();
    try {
        $pdo->exec('SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED');
        $pdo->exec('SET LOCK_TIMEOUT 5000');
        $stmt = $pdo->prepare($q);
        $stmt->execute();
        $linhas = $stmt->fetchAll(PDO::FETCH_ASSOC);
    } finally {
        // SEMPRE desfaz — inclusive quando a consulta deu certo. É a
        // consciência explícita de que a credencial pode escrever: nada que
        // aconteça nesta transação fica.
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
    }
} catch (Throwable $e) {
    $sqlstate = $e instanceof PDOException && is_array($e->errorInfo ?? null) && isset($e->errorInfo[0])
        ? (string) $e->errorInfo[0]
        : (string) $e->getCode();
    $sqlstate = $sqlstate !== '' ? $sqlstate : 'desconhecido';

    // Log completo (redigido) para diagnóstico — nunca ecoado ao chamador.
    $mensagemRedigida = redigir($e->getMessage(), [$host, $porta, $usuario]);
    logar(
        $LOG_ERRO,
        sprintf(
            '[%s] SQLSTATE=%s credencial=%s consulta=%s erro=%s',
            date('c'),
            $sqlstate,
            $credencial,
            json_encode($q),
            $mensagemRedigida
        )
    );

    $duracaoMs = (int) round((microtime(true) - $inicio) * 1000);
    logar(
        $LOG_AUDITORIA,
        sprintf(
            '[%s] ambiente=%s consulta=%s duracaoMs=%d linhas=0 status=falhou sqlstate=%s',
            date('c'),
            $credencial,
            json_encode($q),
            $duracaoMs,
            $sqlstate
        )
    );

    // Nunca ecoa $e->getMessage() cru — pode carregar host/porta da string
    // de conexão. O chamador recebe o SQLSTATE (diagnosticável) e o caminho
    // do log (para quem tem acesso à VPS ir olhar o detalhe redigido).
    falha("a consulta falhou (SQLSTATE {$sqlstate}) — detalhe redigido em ~/mikoshi-ponte/logs/consulta.log");
}

$LIMITE_LINHAS = 500;
$numeroLinhas = count($linhas);
$truncado = $numeroLinhas > $LIMITE_LINHAS;
if ($truncado) {
    $linhas = array_slice($linhas, 0, $LIMITE_LINHAS);
}

$duracaoMs = (int) round((microtime(true) - $inicio) * 1000);
logar(
    $LOG_AUDITORIA,
    sprintf(
        '[%s] ambiente=%s consulta=%s duracaoMs=%d linhas=%d status=ok',
        date('c'),
        $credencial,
        json_encode($q),
        $duracaoMs,
        $numeroLinhas
    )
);

echo json_encode(['ok' => true, 'linhas' => $linhas, 'truncado' => $truncado]) . "\n";
