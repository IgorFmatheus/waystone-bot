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

Os testes abrem um Chromium de verdade contra um Foundry simulado. Na primeira vez, instale o navegador com `pnpm exec playwright install chromium`.

### Foundry de verdade

Com `FOUNDRY_CLIENT=playwright`, o bot entra em cada instância do `instances.yaml` por um Chromium sem janela.

1. No mundo, crie um usuário só para o bot, com o nome de `usuario` e o papel **Assistente do Mestre**. Ninguém mais deve entrar com ele, porque o Foundry aceita uma sessão por usuário.
2. Ponha a senha dele no `.env`, na variável indicada em `senhaEnv`.
3. Antes de ligar o bot, rode o diagnóstico. Ele entra no mundo, lê a ficha do primeiro jogador com personagem, faz uma rolagem própria (só o usuário do bot a vê) e mede a memória:

   ```sh
   pnpm build
   pnpm foundry:diagnose vampire            # ou: pnpm foundry:diagnose vampire <id do ator> --sem-rolagem
   ```

   A memória dos processos do Chromium só é medida no Linux. Para o número que vale na VPS, rode dentro da imagem:

   ```sh
   docker build -t waystone .
   docker run --rm --env-file .env -v ./instances.yaml:/app/instances.yaml:ro waystone node dist/foundry/playwright/diagnose.js vampire
   ```

O bot sobe mesmo com um mundo fechado: a sessão tenta de novo sozinha. Com o mundo fechado, o painel e o `/sheet` mostram a última ficha lida, com a hora em que foi salva, e Rolar e Recursos ficam desligados até o mundo voltar. Se o mundo da mesa ficar mais de dois minutos fora do ar, o bot avisa em `#mestre`, e avisa de novo quando ele volta.

Uma vez por dia, na hora local de `DAILY_RESTART_HOUR` (6 por padrão; ajuste o `TZ` do contêiner), o bot reinicia cada sessão, para liberar a memória que o Foundry acumula, e apaga o histórico com mais de 90 dias.

### Bot no Discord

1. No [Developer Portal](https://discord.com/developers/applications), crie a aplicação e copie o token do bot para `DISCORD_TOKEN`.
2. Convide o bot para o servidor de teste, trocando `APPLICATION_ID`:
   `https://discord.com/oauth2/authorize?client_id=APPLICATION_ID&scope=bot+applications.commands&permissions=361045814288`
3. Coloque o ID do servidor em `DISCORD_DEV_GUILD_ID`, para os comandos aparecerem na hora.
4. Em `instances.yaml`, ponha o ID do servidor em `servidores` e o seu em `mestres`.
5. Rode `/world add` e escolha a instância. `/world instances` mostra todas as instâncias, de qual servidor é cada uma e a mesa cadastrada em cada servidor. Para desfazer, use `/world remove`: os cargos e o cadastro saem, e os canais ficam arquivados.
6. Em um canal da mesa, convide jogadores com `/player link`, ou peça para eles usarem `/link`. O vínculo vale quando o mestre e o jogador confirmam; no mundo simulado, os usuários do Foundry são Ana, Bruno e Carla.
7. Ao ativar o vínculo, o personagem selecionado no usuário do Foundry ganha um tópico privado em `#personagens`, com o painel fixado (Ana tem Helena, Bruno tem Doran; Carla não tem personagem). Sem personagem selecionado, vale a ficha de que o usuário é dono, se for uma só; fichas de grupo não contam. `/panel` recria o painel e `/sheet` mostra a ficha.
8. No painel, **Rolar** abre a tela de rolagem e **Recursos** ajusta valores com −, + e desfazer. Os comandos `/roll` e `/resource` fazem o mesmo. A rolagem pública vai para `#mesa`, a privada para o tópico e `#mestre`, a cega só para `#mestre`, e a própria fica só com quem rolou.
9. O chat do Foundry aparece no Discord com as mesmas regras: narração e cartões públicos em `#mesa`, sussurros nos tópicos de quem escreveu e de quem recebeu e em `#mestre`, e rolagens conforme o modo. O que se escreve no Discord não vai para o Foundry.
10. **Histórico**, no painel, mostra o que o personagem fez e o que aconteceu com ele, por combate e rodada. Dano, efeitos e início do turno vindos do Foundry também chegam como aviso no tópico.

As permissões do link são as que o bot usa para criar a mesa: ver e gerenciar canais, cargos, mensagens e tópicos, e criar tópicos privados.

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

### Estrutura

```
src/
  application/    regras do bot, como o cadastro de mundos
  common/         erros com mensagem para o jogador
  config/         variáveis de ambiente e instances.yaml
  dice/           validação e cálculo das fórmulas de dados
  discord/        comandos, embeds, componentes; worlds/ tem o /world add
  foundry/        interface FoundryClient, conexões, fake/ e playwright/ (sessão real)
  persistence/    SQLite com Drizzle; migrações em drizzle/
  systems/core/   contrato SystemAdapter, GenericAdapter e registro
  systems/profiles/ perfis de sistema em JSON; bundled/ tem os que vêm com o bot
  systems/wod5e/  especialização de Vampiro: A Máscara 5ª edição
test/             Foundry simulado em HTTP para testar a sessão real
```

### Perfis de sistema

Um perfil em JSON diz onde ficam os recursos e os campos da ficha de um sistema e quais rolagens com nome ele tem. O bot traz o de `dnd5e` (versões 4 e 5 do sistema), em `src/systems/profiles/bundled/`. Para incluir ou ajustar um perfil sem gerar outra imagem, ponha o arquivo numa pasta e aponte `PROFILES_DIR` para ela; um perfil com o mesmo `systemId` substitui o do bot.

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

### Ver como no Foundry

O botão **Ver como no Foundry** do painel, em qualquer sistema, manda um print da ficha do personagem como o Foundry a desenha, só para quem tocou. A sessão do bot abre a ficha, tira o print e a fecha; enquanto isso, a página carrega as imagens, que no resto do tempo ficam bloqueadas para poupar memória. Precisa do mundo aberto, e os prints de um mundo saem um por vez. No modo fake, o print é uma imagem de exemplo.

### Vampiro: A Máscara (V5)

Mundos com o sistema [World of Darkness 5e](https://foundryvtt.com/packages/wod5e) (`wod5e`) usam a especialização de Vampiro, testada com a versão 5.3 do sistema. As rolagens passam pela API do sistema, que publica o cartão no chat e aplica a Fome.

- **Painel:** como o desenho da Opção 1. Abaixo do nome, tipo, clã e geração, e ao lado do estado do mundo, a Potência do Sangue. Fome sobre Vitalidade e Humanidade sobre Força de Vontade, em duas colunas, numa imagem que o bot desenha com as caixinhas coloridas da ficha, já que texto no Discord não tem cor: vermelha para Fome ou dano agravado, clara para ponto ativo, laranja com barra para dano superficial ou Mancha. Num segundo cartão, atributos e habilidades em colunas Físicos, Sociais e Mentais, com pontos, e as Disciplinas com os poderes. No rodapé, a última rolagem em sucessos. O retrato aparece no canto quando o Foundry está em https, porque o Discord busca a imagem direto nele. Em **Recursos**, − é um dano superficial e + cura um ponto, primeiro o superficial.
- **Rolar:** abre a tela Parada: atributo, depois habilidade, Disciplina ou outro atributo, dificuldade, dados extras e modo. Os dados de Fome entram no lugar dos comuns. A última parada fica nas favoritas do `/roll` e no **Repetir**.
- **Blood Surge:** o botão ao lado de Rolar, na tela Parada, soma à parada os dados da Potência do Sangue (+1 a +6). O bot faz o Teste de sangue antes e rola com a Fome que ele deixar. A tela sempre abre com ele desligado.
- **Resultado:** os sucessos em destaque, o resultado contra a dificuldade (crítico, crítico confuso, falha bestial) e os dados desenhados um a um: anj para sucesso, anj dourado para o 10 comum, traço para falha, presas para o 10 na Fome (sucesso bestial) e caveira para o 1 na Fome (falha bestial). Os dados de Fome ficam em vermelho. As rolagens de Vampiro feitas no Foundry chegam ao Discord do mesmo jeito.
- **Rerrolar com Força de Vontade:** o menu do resultado rerrola até 3 dados comuns, nunca os de Fome, e marca 1 dano superficial na Força de Vontade. O cartão troca pelo novo resultado, com os dados rerrolados em destaque, e só se rerrola uma vez. Só o dono do personagem ou o mestre pode usar.
- **Descrições:** **Itens** abre a ficha na primeira aba com descrições, como Disciplinas. Em **Ver descrição**, o texto do poder, da vantagem ou do item aparece só para quem pediu. A aba **Clã e predador** mostra os dois com a descrição.
- **Caçada:** o tipo de predador com parada na ficha ganha a rolagem **Caçada** no `/roll`, em **Ações** e na aba Clã e predador.
- **Rolagens salvas:** as que a ficha guarda (itens `customRoll`, como os que a ficha [Everest — V5 Sheets](https://github.com/IgorFmatheus/everest-v5-sheets) cria em Salvar rolagem) aparecem primeiro no autocomplete do `/roll`, em **Ações** e na mesma ordem da ficha. O bot rola as características delas mais o modificador, com os dados de Fome no lugar dos comuns.
- **Ações** (botão no painel ou `/action`): as rolagens salvas, Teste de sangue, Curar com sangue (pela Potência do Sangue), Teste de Remorso, usar um poder (Testes de sangue do custo, rerrolados quando a Potência permite, e a parada do poder), dano agravado e receber uma Mancha.
- **Ficha:** atributos, habilidades e Disciplinas em pontos, com os poderes; os poderes podem ser rolados pelo menu da aba.
- **Ver como no Foundry:** um print da ficha como o Foundry a desenha, só para quem tocou, com botões para as abas Em sessão e Evolução (da Everest), Atributos, Disciplinas, Sangue, Vantagens e Equipamento; só aparecem as que a ficha do personagem tem. Anotações, biografia, experiência e configurações ficam de fora. A imagem não é clicável, e cada print leva alguns segundos.

Ainda não entram: modificadores situacionais do sistema, Surto de Sangue e rerrolagem com Força de Vontade; use os dados extras da tela ou o Foundry. Carniçais usam as mesmas regras, sem Fome.

Para testar sem um Foundry, use `FOUNDRY_CLIENT=fake` com `FAKE_WORLD=vampire`: Ana joga com Lúcia, uma vampira, e Bruno com Marcos, um carniçal.

## Fluxo de trabalho

- A `main` só recebe mudanças por pull request, com o CI aprovado.
- PRs entram por merge commit ou rebase, sem squash; por isso cada commit precisa ser bom por conta própria.
- Commits seguem o [Conventional Commits](https://www.conventionalcommits.org/pt-br/v1.0.0/). O hook `commit-msg` e o CI conferem.
- O hook `pre-commit` roda ESLint e Prettier nos arquivos alterados.

## Deploy na Hostinger

Cada push na `main` com o CI aprovado sobe o bot no Docker Manager da VPS, pelo workflow **Deploy**. Ele também roda à mão, em Actions → Deploy → Run workflow.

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

- **WAYSTONE_ENV:** uma variável por linha, como no `.env`. Valores com aspas simples, quebra de linha ou mais de 256 caracteres, o limite do Docker Manager, são recusados. `FOUNDRY_CLIENT`, `DATABASE_PATH` e `INSTANCES_FILE` ficam de fora, porque o deploy define essas.
- **INSTANCES_YAML:** vai dentro do próprio Compose, como um `config` montado em `/app/instances.yaml`, e não como variável. Por isso aparece no Docker Manager; ele não tem segredos, porque as senhas ficam no `WAYSTONE_ENV`.
- **Endereço do Foundry:** o bot roda num projeto próprio, fora da rede do Compose do Foundry. Use no `instances.yaml` o endereço público, como `https://foundry.exemplo.com/`, e não o nome do serviço.
- **Imagem pública:** depois do primeiro deploy, abra o pacote `waystone-bot` em Packages no GitHub e mude a visibilidade para pública em Package settings. Sem isso, a VPS não consegue baixar a imagem. Rode o workflow de novo em seguida. A imagem não leva segredos: `.env` e `instances.yaml` ficam fora dela.
- **Um bot por vez:** pare o bot local enquanto o da VPS estiver no ar. Os dois usam o mesmo token do Discord e o mesmo usuário do Foundry, que só aceita uma sessão.
- **Banco:** o da VPS começa vazio, e as mesas e os vínculos precisam ser feitos de novo. Para levar os da máquina local, pare os dois bots e copie `data/waystone.sqlite` para `/opt/waystone/data/` antes do deploy.
