# waystone-bot

Bot de Discord para jogar mesas do FoundryVTT v13 pelo celular, com ficha, rolagens e recursos.

## Documentação

- [Arquitetura](docs/arquitetura.md): visão geral, instâncias, canais do Discord, adaptadores de sistema, segurança, implantação e etapas.

## Desenvolvimento

Requisitos: Node.js 24 (`.nvmrc`) e pnpm 11 (`corepack enable` instala a versão do `package.json`).

```sh
pnpm install
cp .env.example .env                       # preencha DISCORD_TOKEN
cp instances.example.yaml instances.yaml   # instâncias do Foundry
pnpm start:dev
```

Com `FOUNDRY_CLIENT=fake`, o bot usa dados simulados e não precisa de um Foundry rodando.

| Comando          | O que faz                                     |
| ---------------- | --------------------------------------------- |
| `pnpm start:dev` | Sobe o bot com recarga automática             |
| `pnpm test`      | Roda os testes (Vitest)                       |
| `pnpm lint`      | ESLint com regras de tipos                    |
| `pnpm typecheck` | Checagem do TypeScript                        |
| `pnpm format`    | Formata com Prettier                          |
| `pnpm check`     | Tudo o que o CI valida, exceto build e Docker |
| `pnpm build`     | Compila para `dist/`                          |

### Estrutura

```
src/
  common/         erros com mensagem para o jogador
  config/         variáveis de ambiente e instances.yaml
  dice/           validação e cálculo das fórmulas de dados
  discord/        comandos, embeds, componentes
  foundry/        interface FoundryClient, conexões por instância e fake/
  systems/core/   contrato SystemAdapter, GenericAdapter e registro
```

As pastas `application/`, `persistence/` e `foundry/playwright/` e os adaptadores de sistema entram nas próximas etapas da [arquitetura](docs/arquitetura.md#etapas).

## Fluxo de trabalho

- A `main` só recebe mudanças por pull request, com o CI aprovado.
- PRs entram por merge commit ou rebase, sem squash; por isso cada commit precisa ser bom por conta própria.
- Commits seguem o [Conventional Commits](https://www.conventionalcommits.org/pt-br/v1.0.0/). O hook `commit-msg` e o CI conferem.
- O hook `pre-commit` roda ESLint e Prettier nos arquivos alterados.
