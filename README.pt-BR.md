# waystone-bot

[English](README.md) · **Português**

![Waystone](docs/media/banner.png)

[![CI](https://github.com/IgorFmatheus/waystone-bot/actions/workflows/ci.yml/badge.svg)](https://github.com/IgorFmatheus/waystone-bot/actions/workflows/ci.yml)
[![Deploy](https://github.com/IgorFmatheus/waystone-bot/actions/workflows/deploy.yml/badge.svg)](https://github.com/IgorFmatheus/waystone-bot/actions/workflows/deploy.yml)
[![Licença: MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-blue.svg)](LICENSE)
[![FoundryVTT v13](https://img.shields.io/badge/FoundryVTT-v13-ff6400.svg)](https://foundryvtt.com)
[![Node.js 24](https://img.shields.io/badge/Node.js-24-5fa04e.svg)](.nvmrc)
[![standard-readme](https://img.shields.io/badge/readme%20style-standard-brightgreen.svg)](https://github.com/RichardLitt/standard-readme)

> Bot de Discord para jogar mesas do FoundryVTT v13 pelo celular: ficha, rolagens e recursos.

O Waystone liga cada mesa do Foundry a uma categoria do Discord. Cada jogador ganha um painel privado do personagem, rola dados, ajusta recursos e acompanha o chat do Foundry sem abrir o navegador. Tudo o que o bot faz passa pelo próprio Foundry, que continua sendo a fonte da verdade: uma rolagem no Discord aparece no chat do Foundry, e uma rolagem no Foundry aparece no Discord.

<p align="center">
  <img src="docs/media/roll.gif" alt="Rolagem de Vampiro: os dados param, e a Força de Vontade rerrola duas falhas" width="600"><br>
  <sub>Uma rolagem de Vampiro desenhada pelo bot, com dados de Fome em vermelho e a rerrolagem com Força de Vontade em dourado.</sub>
</p>

## Sumário

- [Contexto](#contexto)
- [Recursos](#recursos)
- [Instalação](#instalação)
- [Uso](#uso)
- [Sistemas de RPG](#sistemas-de-rpg)
- [Deploy](#deploy)
- [Desenvolvimento](#desenvolvimento)
- [Responsável](#responsável)
- [Contribuição](#contribuição)
- [Licença](#licença)

## Contexto

Jogar Foundry pelo celular é ruim: a interface foi feita para tela grande, mouse e teclado. O Discord já é onde a mesa conversa, então o Waystone leva a parte do jogador para lá.

O Foundry não tem uma API pública para isso. O bot entra em cada mundo como um usuário próprio, numa sessão de navegador sem janela, e usa a mesma API JavaScript que os módulos do Foundry usam. Assim, as regras do sistema, os cartões do chat e as permissões continuam valendo como se o jogador estivesse no Foundry.

```mermaid
flowchart LR
  subgraph Discord
    P[Painel do personagem]
    C["#mesa · #personagens · #mestre"]
  end
  subgraph Waystone["Waystone (NestJS)"]
    A[Adaptadores de sistema]
    DB[(SQLite)]
  end
  subgraph VPS["Foundry v13"]
    W1[Mundo vampire]
    W2[Outros mundos]
  end
  P <--> A
  C <--> A
  A <-->|Chromium sem janela| W1
  A <-->|Chromium sem janela| W2
  A --- DB
```

A [arquitetura](docs/arquitetura.md) detalha as decisões: instâncias, canais, adaptadores, segurança, implantação e etapas.

## Recursos

- **Mesas por servidor:** `/world add` cria a categoria da mesa com `#mesa`, `#personagens` e `#mestre`, e os cargos de jogador e de mestre. Cada servidor só vê as próprias mesas.
- **Vínculo de jogadores:** cada jogador do Discord é ligado a um usuário do Foundry, com confirmação do mestre e do jogador.
- **Painel do personagem:** um tópico privado por personagem, com o painel fixado, botões para rolar, ajustar recursos, ver a ficha e o histórico.
- **Rolagens:** públicas, privadas, cegas ou só para quem rolou, cada uma no canal certo. As fórmulas são validadas e têm limite.
- **Chat do Foundry no Discord:** narração, sussurros, cartões de item e rolagens chegam aos canais com as mesmas regras de visibilidade.
- **Ver como no Foundry:** um print da ficha como o Foundry a desenha, só para quem pediu.
- **Mundo fechado sem susto:** com o mundo fora do ar, o painel mostra a última ficha lida, e o bot avisa o mestre e se reconecta sozinho.

<p align="center">
  <img src="docs/media/resources.png" alt="Fome, Humanidade, Vitalidade e Força de Vontade em caixinhas coloridas" width="440"><br>
  <sub>Os recursos de Vampiro no painel, numa imagem que o bot desenha, já que texto no Discord não tem cor.</sub>
</p>

## Instalação

Requisitos: Node.js 24 (`.nvmrc`), pnpm 11 (`corepack enable` instala a versão do `package.json`) e uma aplicação no [Discord Developer Portal](https://discord.com/developers/applications).

```sh
git clone https://github.com/IgorFmatheus/waystone-bot.git
cd waystone-bot
pnpm install
cp .env.example .env                       # preencha DISCORD_TOKEN
cp instances.example.yaml instances.yaml   # instâncias do Foundry
pnpm start:dev
```

Com `FOUNDRY_CLIENT=fake`, o bot usa um mundo simulado e não precisa de um Foundry rodando. Com `FAKE_WORLD=vampire`, Ana joga com Lúcia, uma vampira, e Bruno com Marcos, um carniçal; no mundo genérico, Ana tem Helena e Bruno tem Doran. O banco SQLite é criado em `DATABASE_PATH`, e as migrações rodam na inicialização.

### Bot no Discord

1. No Developer Portal, crie a aplicação e copie o token do bot para `DISCORD_TOKEN`.
2. Convide o bot para o servidor, trocando `APPLICATION_ID`:
   `https://discord.com/oauth2/authorize?client_id=APPLICATION_ID&scope=bot+applications.commands&permissions=361045814288`
   As permissões são as que o bot usa para criar a mesa: ver e gerenciar canais, cargos, mensagens e tópicos, e criar tópicos privados.
3. Em `instances.yaml`, ponha o ID do servidor em `servidores` e o seu em `mestres`.
4. Para desenvolver, ponha o ID do servidor de teste em `DISCORD_DEV_GUILD_ID`: os comandos aparecem na hora, só nele. Sem essa variável, os comandos são globais.

### Foundry de verdade

Com `FOUNDRY_CLIENT=playwright`, o bot entra em cada instância do `instances.yaml` por um Chromium sem janela.

1. No mundo, crie um usuário só para o bot, com o nome de `usuario` e o papel **Assistente do Mestre**. Ninguém mais deve entrar com ele, porque o Foundry aceita uma sessão por usuário.
2. Ponha a senha dele no `.env`, na variável indicada em `senhaEnv`.
3. Antes de ligar o bot, rode o diagnóstico. Ele entra no mundo, lê a ficha do primeiro jogador com personagem, faz uma rolagem que só o usuário do bot vê e mede a memória:

   ```sh
   pnpm build
   pnpm foundry:diagnose vampire            # ou: pnpm foundry:diagnose vampire <id do ator> --sem-rolagem
   ```

   A memória dos processos do Chromium só é medida no Linux. Para o número que vale na VPS, rode dentro da imagem:

   ```sh
   docker build -t waystone .
   docker run --rm --env-file .env -v ./instances.yaml:/app/instances.yaml:ro waystone node dist/foundry/playwright/diagnose.js vampire
   ```

O bot sobe mesmo com um mundo fechado: a sessão tenta de novo sozinha. Se o mundo da mesa ficar mais de dois minutos fora do ar, o bot avisa em `#mestre`, e avisa de novo quando ele volta. Uma vez por dia, na hora local de `DAILY_RESTART_HOUR` (6 por padrão; ajuste o `TZ` do contêiner), o bot reinicia cada sessão, para liberar a memória que o Foundry acumula, e apaga o histórico com mais de 90 dias.

## Uso

1. **Mesa:** o mestre roda `/world add` e escolhe a instância. `/world instances` mostra todas as instâncias, de qual servidor é cada uma e a mesa cadastrada em cada servidor. `/world remove` desfaz: os cargos e o cadastro saem, e os canais ficam arquivados.
2. **Jogadores:** num canal da mesa, o mestre convida com `/player link`, ou o jogador pede com `/link`. O vínculo vale quando os dois confirmam.
3. **Personagem:** ao ativar o vínculo, o personagem selecionado no usuário do Foundry ganha um tópico privado em `#personagens`, com o painel fixado. Sem personagem selecionado, vale a ficha de que o usuário é dono, se for uma só; fichas de grupo não contam.
4. **Jogo:** no painel, **Rolar** abre a tela de rolagem e **Recursos** ajusta valores com −, + e desfazer. **Histórico** mostra o que o personagem fez e o que aconteceu com ele, por combate e rodada.

| Comando            | Quem usa | O que faz                                                               |
| ------------------ | -------- | ----------------------------------------------------------------------- |
| `/panel`           | Jogador  | Abre ou recria o painel do personagem                                   |
| `/sheet`           | Jogador  | Mostra a ficha                                                          |
| `/roll`            | Jogador  | Faz uma rolagem, com autocomplete das rolagens do sistema               |
| `/resource`        | Jogador  | Altera um recurso, como pontos de vida                                  |
| `/action`          | Jogador  | Executa uma ação do sistema                                             |
| `/link`            | Jogador  | Pede o vínculo com um usuário do Foundry                                |
| `/unlink`          | Jogador  | Encerra o próprio vínculo                                               |
| `/world add`       | Mestre   | Cadastra o mundo ativo de uma instância neste servidor                  |
| `/world remove`    | Mestre   | Remove a mesa deste servidor e arquiva os canais, sem alterar o Foundry |
| `/world instances` | Todos    | Lista todas as instâncias, os servidores e as mesas de cada uma         |
| `/player link`     | Mestre   | Convida um jogador para o vínculo                                       |
| `/player unlink`   | Mestre   | Encerra o vínculo de um jogador                                         |

**Para onde vai cada coisa:** a rolagem pública vai para `#mesa`, a privada para o tópico e `#mestre`, a cega só para `#mestre`, e a própria fica só com quem rolou. O chat do Foundry segue as mesmas regras: narração e cartões públicos em `#mesa`, sussurros nos tópicos de quem escreveu e de quem recebeu e em `#mestre`. O que se escreve no Discord não vai para o Foundry.

## Sistemas de RPG

Todo sistema funciona no modo genérico: fórmulas livres, itens e recursos principais. Um perfil em JSON acrescenta campos e rolagens com nome, e uma especialização em código cuida das mecânicas próprias.

| Sistema                                                                 | Suporte                                          |
| ----------------------------------------------------------------------- | ------------------------------------------------ |
| [World of Darkness 5e](https://foundryvtt.com/packages/wod5e) (`wod5e`) | Especialização de Vampiro: A Máscara, versão 5.3 |
| [D&D 5e](https://foundryvtt.com/packages/dnd5e) (`dnd5e`)               | Perfil, versões 4 e 5 do sistema                 |
| Qualquer outro                                                          | Genérico, ou um perfil seu em `PROFILES_DIR`     |

### Vampiro: A Máscara (V5)

As rolagens passam pela API do sistema, que publica o cartão no chat e aplica a Fome.

- **Painel:** abaixo do nome, tipo, clã e geração, e ao lado do estado do mundo, a Potência do Sangue. Fome sobre Vitalidade e Humanidade sobre Força de Vontade, em caixinhas coloridas: vermelha para Fome ou dano agravado, clara para ponto ativo, laranja com barra para dano superficial ou Mancha. Num segundo cartão, atributos e habilidades em colunas Físicos, Sociais e Mentais, com pontos, e as Disciplinas com os poderes. O retrato aparece no canto quando o Foundry está em https. Em **Recursos**, − é um dano superficial e + cura um ponto, primeiro o superficial.
- **Rolar:** a tela Parada combina atributo com habilidade, Disciplina ou outro atributo, mais dificuldade, dados extras e modo. Os dados de Fome entram no lugar dos comuns. A última parada fica nas favoritas do `/roll` e no **Repetir**.
- **Blood Surge:** o botão ao lado de Rolar soma à parada os dados da Potência do Sangue (+1 a +6). O bot faz o Teste de sangue antes e rola com a Fome que ele deixar.
- **Resultado:** os sucessos em destaque, o resultado contra a dificuldade (crítico, crítico confuso, falha bestial) e os dados desenhados um a um: anj para sucesso, anj dourado para o 10 comum, traço para falha, presas para o 10 na Fome e caveira para o 1 na Fome. As rolagens de Vampiro feitas no Foundry chegam ao Discord do mesmo jeito.
- **Rerrolar com Força de Vontade:** rerrola até 3 dados comuns, nunca os de Fome, e marca 1 dano superficial na Força de Vontade. Só uma vez por rolagem, e só o dono do personagem ou o mestre.
- **Descrições:** **Ver descrição** mostra o texto do poder, da vantagem ou do item só para quem pediu. A aba **Clã e predador** mostra os dois com a descrição.
- **Caçada:** o tipo de predador com parada na ficha ganha a rolagem **Caçada** no `/roll`, em **Ações** e na aba Clã e predador.
- **Rolagens salvas:** as que a ficha guarda (itens `customRoll`, como os que a ficha [Everest — V5 Sheets](https://github.com/IgorFmatheus/everest-v5-sheets) cria em Salvar rolagem) aparecem primeiro no `/roll` e em **Ações**.
- **Ações** (botão no painel ou `/action`): rolagens salvas, Teste de sangue, Curar com sangue, Teste de Remorso, usar um poder (Testes de sangue do custo e a parada do poder), dano agravado e receber uma Mancha.
- **Ver como no Foundry:** botões para as abas da ficha que o personagem tem, como Atributos, Disciplinas, Sangue, Vantagens e Equipamento.

Ainda não entram os modificadores situacionais do sistema; use os dados extras da tela ou o Foundry. Carniçais usam as mesmas regras, sem Fome.

### Perfis de sistema

Um perfil em JSON diz onde ficam os recursos e os campos da ficha de um sistema e quais rolagens com nome ele tem. Os que vêm com o bot ficam em `src/systems/profiles/bundled/`. Para incluir ou ajustar um perfil sem gerar outra imagem, ponha o arquivo numa pasta e aponte `PROFILES_DIR` para ela; um perfil com o mesmo `systemId` substitui o do bot.

```json
{
  "systemId": "meu-sistema",
  "name": "Meu Sistema",
  "resources": [{ "path": "attributes.hp", "label": "PV" }],
  "sections": [
    {
      "label": "Atributos",
      "rows": [{ "label": "Força", "value": "@abilities.str.value", "roll": "forca" }]
    }
  ],
  "rolls": [{ "id": "forca", "label": "Teste de Força", "formula": "1d20 + @abilities.str.mod" }],
  "favorites": ["forca"]
}
```

`@caminho` lê o valor em `actor.system`. As rolagens aparecem no autocomplete do `/roll`, nas favoritas da tela de rolagem e no menu de cada aba da ficha. Um perfil inválido impede o bot de iniciar, com o motivo no log.

## Deploy

Cada push na `main` com o CI aprovado sobe o bot no Docker Manager de uma VPS na Hostinger, pelo workflow **Deploy**. Ele também roda à mão, em Actions → Deploy → Run workflow.

1. **Imagem:** o workflow constrói a imagem e publica em `ghcr.io/igorfmatheus/waystone-bot`, com a tag do commit e `latest`.
2. **Projeto:** `scripts/deploy-hostinger.ts` manda `deploy/compose.yaml` para a API da Hostinger como o projeto `waystone`, com as variáveis dos secrets. O Docker Manager não aceita `build`, por isso a imagem vem pronta.
3. **Conferência:** o script espera a ação da Hostinger terminar e confere se o contêiner do bot está rodando. Se não estiver, mostra os logs e o workflow falha.

O deploy substitui o projeto inteiro. Os dados ficam fora dele, em `/opt/waystone/data` na VPS: é essa pasta que entra no backup.

### Configuração, uma vez

Em Settings → Environments do GitHub, crie o ambiente `production` com:

| Tipo     | Nome                | Conteúdo                                                                                     |
| -------- | ------------------- | -------------------------------------------------------------------------------------------- |
| Secret   | `HOSTINGER_API_KEY` | Token da API, em hPanel → Perfil → API                                                       |
| Variável | `HOSTINGER_VM_ID`   | ID da VPS: `123456` em `srv123456.hstgr.cloud`, ou o número no endereço do hPanel            |
| Secret   | `WAYSTONE_ENV`      | O `.env` de produção: `DISCORD_TOKEN`, a senha de cada instância (`senhaEnv`) e os opcionais |
| Secret   | `INSTANCES_YAML`    | O `instances.yaml` de produção, inteiro                                                      |

- **WAYSTONE_ENV:** uma variável por linha, como no `.env`, sem `DISCORD_DEV_GUILD_ID`, para os comandos serem globais. Valores com aspas simples, quebra de linha ou mais de 256 caracteres, o limite do Docker Manager, são recusados. `FOUNDRY_CLIENT`, `DATABASE_PATH` e `INSTANCES_FILE` ficam de fora, porque o deploy define essas.
- **INSTANCES_YAML:** vai dentro do próprio Compose, como um `config` montado em `/app/instances.yaml`, e não como variável. Por isso aparece no Docker Manager; ele não tem segredos, porque as senhas ficam no `WAYSTONE_ENV`.
- **Endereço do Foundry:** o bot roda num projeto próprio, fora da rede do Compose do Foundry. Use no `instances.yaml` o endereço público, como `https://foundry.exemplo.com/`, e não o nome do serviço.
- **Imagem pública:** o pacote `waystone-bot` em Packages no GitHub precisa ser público, para a VPS baixar a imagem. A imagem não leva segredos: `.env` e `instances.yaml` ficam fora dela.
- **Um bot por vez:** pare o bot local enquanto o da VPS estiver no ar. Os dois usam o mesmo token do Discord e o mesmo usuário do Foundry, que só aceita uma sessão.
- **Banco:** o da VPS começa vazio. Para levar o local, pare os dois bots e copie `data/waystone.sqlite` para `/opt/waystone/data/` antes do deploy.

## Desenvolvimento

| Comando                             | O que faz                                          |
| ----------------------------------- | -------------------------------------------------- |
| `pnpm start:dev`                    | Sobe o bot com recarga automática                  |
| `pnpm test`                         | Roda os testes (Vitest)                            |
| `pnpm lint`                         | ESLint com regras de tipos                         |
| `pnpm typecheck`                    | Checagem do TypeScript                             |
| `pnpm format`                       | Formata com Prettier                               |
| `pnpm check`                        | Tudo o que o CI valida, exceto build e Docker      |
| `pnpm build`                        | Compila para `dist/`                               |
| `pnpm foundry:diagnose <instância>` | Testa a conexão real com um mundo e mede a memória |

Os testes abrem um Chromium de verdade contra um Foundry simulado. Na primeira vez, instale o navegador com `pnpm exec playwright install chromium`.

```
src/
  application/      regras do bot, como o cadastro de mundos
  common/           erros com mensagem para o jogador
  config/           variáveis de ambiente e instances.yaml
  dice/             validação e cálculo das fórmulas de dados
  discord/          comandos, embeds, componentes e as imagens que o bot desenha
  foundry/          interface FoundryClient, conexões, fake/ e playwright/ (sessão real)
  persistence/      SQLite com Drizzle; migrações em drizzle/
  systems/core/     contrato SystemAdapter, GenericAdapter e registro
  systems/profiles/ perfis de sistema em JSON; bundled/ tem os que vêm com o bot
  systems/wod5e/    especialização de Vampiro: A Máscara 5ª edição
test/               Foundry simulado em HTTP para testar a sessão real
scripts/            deploy na Hostinger
deploy/             Compose do Docker Manager
```

**Stack:** NestJS, TypeScript, [Necord](https://necord.org) e discord.js, Playwright, SQLite com Drizzle, zod, Vitest e [resvg](https://github.com/yisibl/resvg-js) para as imagens.

## Responsável

[@IgorFmatheus](https://github.com/IgorFmatheus)

## Contribuição

Issues e pull requests são bem-vindos. Para mudanças grandes, abra uma issue antes, para combinar a abordagem.

- A `main` só recebe mudanças por pull request, com o CI aprovado.
- PRs entram por merge commit ou rebase, sem squash; por isso cada commit precisa ser bom por conta própria.
- Commits seguem o [Conventional Commits](https://www.conventionalcommits.org/pt-br/v1.0.0/). O hook `commit-msg` e o CI conferem.
- O hook `pre-commit` roda ESLint e Prettier nos arquivos alterados.

O Waystone não é afiliado à Foundry Gaming LLC, ao Discord nem à Paradox Interactive. Vampire: The Masquerade é marca da Paradox Interactive AB.

## Licença

[MIT](LICENSE) © Igor Matheus
