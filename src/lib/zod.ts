import { z } from "zod";

/**
 * Fase 8.2 — zod 4 sob a Content Security Policy do app desktop. TODO schema do app importa `z` DAQUI, nunca de
 * "zod" (há teste que garante: `tests/unit/zod-sem-eval.test.ts`).
 *
 * O zod 4 tenta compilar validadores de objeto com `Function("")` (JIT) e, para saber se pode, executa essa sonda ao
 * CRIAR o schema. A CSP do app NÃO permite `unsafe-eval` (de propósito): a sonda é bloqueada e gera uma violação de CSP
 * em toda tela com formulário — o zod captura o erro e segue sem JIT, mas a violação mascararia violações reais.
 * `jitless: true` é a opção oficial do zod para ambientes com CSP: desliga a sonda e o JIT, sem afrouxar a política.
 * Validações e mensagens são as mesmas (só o caminho interno de execução muda).
 *
 * Por que um módulo que REEXPORTA `z` (e não um import só de efeito colateral): o `package.json` declara
 * `"sideEffects": false`, e o bundler descarta imports sem uso. Importando `z` daqui, este módulo é sempre avaliado
 * ANTES do módulo que define o schema — a configuração já vale quando o schema é criado.
 */
z.config({ jitless: true });

export { z };
