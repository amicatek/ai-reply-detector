# AGENTS.md — ai-reply-detector

Extensão do Chrome que sinaliza posts e respostas do X que parecem gerados por IA.
Usa modelos de decisão do OpenRouter com a chave do próprio usuário; não há servidor.

## Verificação

```bash
npm ci
npm run verify   # typecheck + testes + build + npm audit (high)
```

| Comando             | O que faz                                                       |
| ------------------- | --------------------------------------------------------------- |
| `npm run verify`    | Verificação única, o mesmo comando que o job `check` do CI roda |
| `npm run typecheck` | `tsc --noEmit`                                                  |
| `npm test`          | Vitest                                                          |
| `npm run build`     | Gera `dist/` com esbuild                                        |
| `npm run e2e`       | Demonstração da extensão no Chromium (opcional, fora do CI)     |

## Nível e gate (padrão de código v1)

- **Nível 3** (parado): extensão sem publicação em loja; instalação manual em modo desenvolvedor. Sem servidor e sem deploy.
- **Gate:** o check final obrigatório é `gate` (`.github/workflows/ci-gate.yml` + `.github/ci-gate.json`, check `check`).
- **Catraca:** o job `check` já barra qualquer erro de tipo, teste, build ou auditoria; não há baseline de legado.

## Convenções

- Commits em Conventional Commits, em inglês ou português.
- Segredo e chave de usuário nunca entram no repositório nem em log.
- Mudança de tela leva gravação e antes/depois no PR.
