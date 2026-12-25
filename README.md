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

Com `FOUNDRY_CLIENT=fake`, o bot usa dados simulados e não precisa de um Foundry rodando. O banco SQLite é criado em `DATABASE_PATH`, e as migrações rodam na inicialização.

### Bot no Discord

1. No [Developer Portal](https://discord.com/developers/applications), crie a aplicação e copie o token do bot para `DISCORD_TOKEN`.
2. Convide o bot para o servidor de teste, trocando `APPLICATION_ID`:
   `https://discord.com/oauth2/authorize?client_id=APPLICATION_ID&scope=bot+applications.commands&permissions=361045814288`
3. Coloque o ID do servidor em `DISCORD_DEV_GUILD_ID`, para os comandos aparecerem na hora.
4. Em `instances.yaml`, ponha o ID do servidor em `servidores` e o seu em `mestres`.
5. Rode `/world add` e escolha a instância. Para desfazer, use `/world remove`: os cargos e o cadastro saem, e os canais ficam arquivados.
6. Em um canal da mesa, convide jogadores com `/player link`, ou peça para eles usarem `/link`. O vínculo vale quando o mestre e o jogador confirmam; no mundo simulado, os usuários do Foundry são Ana, Bruno e Carla.
7. Ao ativar o vínculo, o personagem selecionado no usuário do Foundry ganha um tópico privado em `#personagens`, com o painel fixado (Ana tem Helena, Bruno tem Doran; Carla não tem personagem). `/panel` recria o painel e `/sheet` mostra a ficha.
8. No painel, **Rolar** abre a tela de rolagem e **Recursos** ajusta valores com −, + e desfazer. Os comandos `/roll` e `/resource` fazem o mesmo. A rolagem pública vai para `#mesa`, a privada para o tópico e `#mestre`, a cega só para `#mestre`, e a própria fica só com quem rolou.

As permissões do link são as que o bot usa para criar a mesa: ver e gerenciar canais, cargos, mensagens e tópicos, e criar tópicos privados.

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
  application/    regras do bot, como o cadastro de mundos
  common/         erros com mensagem para o jogador
  config/         variáveis de ambiente e instances.yaml
  dice/           validação e cálculo das fórmulas de dados
  discord/        comandos, embeds, componentes; worlds/ tem o /world add
  foundry/        interface FoundryClient, conexões por instância e fake/
  persistence/    SQLite com Drizzle; migrações em drizzle/
  systems/core/   contrato SystemAdapter, GenericAdapter e registro
```

O `foundry/playwright/` e os adaptadores de cada sistema entram nas próximas etapas da [arquitetura](docs/arquitetura.md#etapas).

## Fluxo de trabalho

- A `main` só recebe mudanças por pull request, com o CI aprovado.
- PRs entram por merge commit ou rebase, sem squash; por isso cada commit precisa ser bom por conta própria.
- Commits seguem o [Conventional Commits](https://www.conventionalcommits.org/pt-br/v1.0.0/). O hook `commit-msg` e o CI conferem.
- O hook `pre-commit` roda ESLint e Prettier nos arquivos alterados.
