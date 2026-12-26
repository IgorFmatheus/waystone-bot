# Waystone: arquitetura do bot de Discord para FoundryVTT

25 de dez. de 2026 · @Igor

## Resumo

Waystone é um bot, em um único serviço NestJS, que permite jogar pelo Discord mesas hospedadas no FoundryVTT v13, com ficha, rolagens e recursos. O público são jogadores sem computador ou com um computador fraco.

Decisões principais:

- **Sem módulo no Foundry:** o serviço entra no mundo com um usuário próprio de Assistente do Mestre, por um navegador headless (Playwright).
- **Base genérica com especializações:** qualquer sistema de RPG funciona no básico, e cada sistema escolhido ganha um adaptador próprio.
- **Genérico primeiro:** a primeira versão funciona sem especialização; Vampiro: A Máscara é o primeiro sistema personalizado.
- **Tudo na mesma VPS:** as instâncias do Foundry e o bot rodam em contêineres Docker na Hostinger.
- **Mesa `vampire` por último:** é a primeira mesa real do bot, mas só entra depois que tudo estiver validado em um mundo de teste.
- **Vários servidores do Discord:** o mesmo bot atende mais de um servidor, e cada servidor pode ter várias mesas.

Em aberto:

- **Edição de Vampiro:** este documento assume a 5ª edição (V5); a 20ª (V20) usa outro sistema no Foundry e muda só o adaptador.
- **Versão de duas instâncias:** `vfttw` e `tagency` usam a pasta `foundry`, sem versão no nome.
- **Mundo de teste:** onde vai rodar o Foundry v13 separado, sem dados de campanha.
- **Guarda do histórico:** por quanto tempo o histórico de cada personagem fica salvo; este documento assume 90 dias.

## Visão geral

Um único contêiner NestJS, com o bot, se conecta às instâncias do Foundry que já rodam na VPS.

![Diagram: Só os adaptadores conhecem as regras de cada RPG (arquitetura · 1 bot, várias instâncias do Foundry)](images/arquitetura-visao-geral.png)

- VPS na Hostinger
  - Contêiner NestJS
    - Camada Discord · Comandos, botões, formulários e embeds · Não conhece regras de RPG
    - Aplicação · Vínculo entre jogador e personagem, permissões · Fila de ações e auditoria
    - SQLite · Vínculos, canais e cache da ficha
    - Adaptadores de sistema (highlighted) · Genérico: funciona em qualquer sistema · Perfil JSON: mapeia campos e rolagens · Especialização: Vampiro e futuros
    - Cliente Foundry · Navegador headless com Playwright · Login como Assistente do Mestre · Reconexão e escuta de eventos
  - Instâncias do FoundryVTT v13 · Um mundo ativo em cada instância · Fonte da verdade das fichas
- Discord · Jogador no celular
- Discord ↔ Camada Discord
- Camada Discord ↔ Aplicação
- Aplicação ↔ SQLite
- Aplicação ↔ Adaptadores de sistema
- Adaptadores de sistema ↔ Cliente Foundry
- Cliente Foundry ↔ Instâncias do FoundryVTT v13

Um sistema novo mexe só na camada de adaptadores; as outras três continuam iguais.

O navegador headless é necessário porque boa parte das regras do Foundry roda no cliente. Uma conexão direta por Socket.IO seria mais leve, mas entrega dados brutos e obrigaria a reescrever as regras de cada sistema.

## Instâncias e mundos

O bot atende várias instâncias do Foundry em paralelo, cada uma com um mundo ativo por vez.

- **Identidade:** um mundo é reconhecido por instância + ID do mundo, pois duas instâncias podem repetir o ID.
- **Isolamento:** um navegador, com um contexto e uma fila separados por instância. Uma queda afeta só aquele mundo.
- **Conexão permanente:** o bot fica conectado a todo mundo cadastrado que estiver ativo.
- **Troca de mundo:** o anterior passa a offline e mostra a última ficha salva; o novo fica online.
- **Sistema de RPG:** o adaptador é escolhido por mundo, e cada mesa pode usar um diferente.

### Servidores e mesas

Um servidor do Discord pode ter quantas mesas precisar, e cada mesa pertence a um único servidor.

```
Waystone
  Servidor A
    Mesa 1    instância vampire
    Mesa 2    instância wildlands
  Servidor B
    Mesa 3    instância the-delivery
```

- **Autorização:** cada instância lista os servidores e os mestres que podem usá-la. O bot recusa o cadastro fora dessa lista.
- **Separação:** comandos, buscas e autocomplete só enxergam as mesas do servidor em que foram usados.
- **Jogador em dois servidores:** tem um vínculo por mesa, sem mistura de fichas.
- **Mudança de servidor:** o mestre remove a mesa com `/world remove` e a cadastra no outro. Os jogadores confirmam o vínculo de novo; as fichas não mudam.
- **Mesa removida:** o bot apaga os cargos e o cadastro, e a categoria fica arquivada com o histórico das conversas, visível só para administradores.
- **Bot removido de um servidor:** as mesas dele são suspensas, sem apagar os vínculos, e voltam a valer se o bot voltar.

### Instâncias na VPS

Quatro instâncias usam a pasta `foundry13` e são as candidatas ao bot:

| Serviço                   | Endereço interno                       | Pasta do Foundry | Situação no bot                |
| ------------------------- | -------------------------------------- | ---------------- | ------------------------------ |
| `vampire`                 | `http://vampire:30004`                 | `foundry13`      | Primeira mesa, na última etapa |
| `wildlands`               | `http://wildlands:30000`               | `foundry13`      | Candidata                      |
| `forbidden-realms`        | `http://forbidden-realms:30002`        | `foundry13`      | Candidata                      |
| `the-delivery`            | `http://the-delivery:30003`            | `foundry13`      | Candidata                      |
| `vfttw`                   | `http://vfttw:30001`                   | `foundry`        | Conferir a versão              |
| `tagency`                 | `http://tagency:30006`                 | `foundry`        | Conferir a versão              |
| `bunker-red`              | `http://bunker-red:30007`              | `foundry12`      | Fora, por não ser v13          |
| `forbidden-realms-backup` | `http://forbidden-realms-backup:30004` | `foundry`        | Fora, é backup                 |

Cada mestre só pode cadastrar, com `/world add`, as instâncias autorizadas para ele naquele servidor.

As instâncias usadas pelo bot ficam em `instances.yaml`:

```yaml
instancias:
  - id: vampire
    url: http://vampire:30004
    usuario: Waystone
    senhaEnv: FOUNDRY_VAMPIRE_SENHA
    servidores: ['ID_DO_SERVIDOR']
    mestres: ['ID_DO_MESTRE']
```

## Canais e visibilidade no Discord

Cada mundo tem uma categoria própria, e cada personagem tem um tópico privado. O local define o contexto, então o jogador não escolhe mundo nem personagem a cada comando.

```
CRÔNICAS DO NORTE     online
  # mesa              chat público do Foundry e pedidos do mestre
  # personagens       abriga os tópicos privados
      Helena          painel da Helena
      Doran           painel do Doran
  # mestre            rolagens secretas e administração
```

| Local                | Dono do personagem | Outros jogadores do mundo | Mestre | Fora do mundo |
| -------------------- | ------------------ | ------------------------- | ------ | ------------- |
| `#mesa`              | Vê                 | Veem                      | Vê     | Não vê        |
| Tópico do personagem | Vê                 | Não veem                  | Vê     | Não vê        |
| `#mestre`            | Não vê             | Não veem                  | Vê     | Não vê        |
| Menus e erros        | Só quem clicou     | Não veem                  | Não vê | Não vê        |

O acesso vem de dois cargos por mundo, jogador e mestre. Administradores do servidor do Discord conseguem ver tudo.

As rolagens seguem o modo do Foundry: a pública vai para `#mesa`, a privada para o tópico e `#mestre`, e a cega só para `#mestre`. O resto do chat segue as regras de [Chat do Foundry no Discord](#chat-do-foundry-no-discord).

## Setup de mundo, jogador e personagem

O Foundry decide quem é dono de cada ficha; o bot só liga a conta do Discord ao usuário do Foundry.

### Mundo

1. No Foundry, o mestre cria o usuário assistente do bot. Isso se repete em cada mundo.
2. Com o mundo ativo, usa `/world add` e escolhe a instância.
3. Confere o mundo e o sistema detectados e confirma.
4. O bot cria a categoria, os canais e os cargos.

### Jogador

O mestre cria um usuário no Foundry para cada jogador e o define como Proprietário da ficha. O jogador não precisa fazer login lá.

O vínculo só vale depois que o mestre e o jogador confirmam. Quem começa já confirma a sua parte:

| Quem começa | Comando        | Onde o outro confirma                                                   |
| ----------- | -------------- | ----------------------------------------------------------------------- |
| Mestre      | `/player link` | Mensagem direta ao jogador, ou `#convites` se as DMs estiverem fechadas |
| Jogador     | `/link`        | Pedido em `#mestre`                                                     |

- **Enquanto está pendente:** o jogador não vê canais nem dados da ficha além do nome. O pedido expira em 7 dias.
- **Ao ativar:** o bot confere de novo a permissão no Foundry; se mudou, pede nova confirmação.
- **Para desfazer:** basta um dos lados, e o outro é avisado. A ficha não é alterada.
- **Mestre vinculando a si mesmo:** uma confirmação basta.

### Personagem

- **Personagem principal:** o que está selecionado no usuário do Foundry ganha tópico e painel automaticamente. Sem seleção, vale a única ficha de que o usuário é dono, fora as de grupo; com mais de uma, o mestre seleciona o personagem na Configuração do Usuário.
- **Demais fichas:** o mestre marca quais também ganham tópico; as outras ficam no painel do principal.
- **Personagem compartilhado:** todos os proprietários vinculados entram no mesmo tópico.
- **Troca de dono:** o antigo sai do tópico e o novo entra.
- **Morto ou aposentado:** o tópico é arquivado, sem apagar o histórico.

## Interface do jogador

O jogador usa um painel fixo no tópico do personagem e quase tudo acontece por botões. As telas estão no [protótipo da interface](https://claude.ai/artifact/CDC5EaWV2hZC3VCKBMYRFW).

| Tela          | O que o jogador faz                                                         | Quem vê                            |
| ------------- | --------------------------------------------------------------------------- | ---------------------------------- |
| Convite       | Confirma ou recusa o vínculo                                                | Só o jogador, por mensagem direta  |
| Painel        | Vê recursos; abre rolagem, recursos, ficha e itens; repete a última rolagem | Dono e mestre                      |
| Nova rolagem  | Escolhe favorita, dado, bônus e modo de rolagem                             | Só quem tocou                      |
| Mesa          | Responde ao teste pedido pelo mestre e vê os resultados                     | Jogadores do mundo e mestre        |
| Recursos      | Ajusta valores com − e +, com opção de desfazer                             | Só quem tocou                      |
| Ficha         | Navega por abas e rola ou usa cada linha                                    | Só quem tocou                      |
| Histórico     | Vê o que o personagem fez e o que aconteceu com ele, por combate e rodada   | Só quem tocou, entre dono e mestre |
| Mundo offline | Consulta a última ficha salva                                               | Dono e mestre                      |

- **Ação principal:** Rolar é sempre o botão em destaque.
- **Coerência com o Foundry:** recursos em barra, resultado como o cartão do chat e os modos pública, privada, cega e própria.
- **Limites do Discord:** cada linha tem até cinco botões ou um menu, e cada menu tem até 25 opções.
- **Toque duplo:** cada botão de rolagem vale uma vez, para não gerar rolagens repetidas.

No nível genérico, o painel mostra recursos, itens, favoritas e rolagem por fórmula. Atributos, condições e testes com nome dependem do perfil do sistema.

## Suporte a sistemas de RPG

Todo sistema começa no nível genérico e sobe de nível só quando a mesa precisar.

| Nível          | Como é feito                  | O que entrega                                                                      | Quando usar                             |
| -------------- | ----------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------- |
| Genérico       | Código único, compartilhado   | Fórmulas livres, nome, imagem, itens e recursos principais declarados pelo sistema | Qualquer sistema ainda não implementado |
| Perfil         | Arquivo JSON por sistema      | Campos da ficha, recursos e rolagens simples                                       | Sistemas sem mecânica especial de dados |
| Especialização | Classe que estende o genérico | Mecânicas próprias, como a Fome de Vampiro                                         | Sistemas em foco                        |

Ao conectar, o bot lê o `game.system.id` do mundo e procura, nesta ordem: especialização, perfil, genérico.

### Contrato dos adaptadores

```ts
export interface SystemAdapter {
  readonly systemId: string; // igual ao game.system.id do Foundry
  capabilities(): Capability[];
  getSheet(actorId: string): Promise<SheetView>;
  listRolls(actorId: string): Promise<RollOption[]>;
  favorites(): RollOption[]; // sugeridas na tela de rolagem
  roll(actorId: string, req: RollRequest): Promise<RollResult>;
  updateResource(actorId: string, key: string, delta: number): Promise<void>;
  describeRoll(actorId: string, rollId: string): Promise<string | undefined>;
  dicePool(actorId: string): Promise<DicePoolOptions>; // ex.: atributo + habilidade
  actions(actorId: string): Promise<SystemAction[]>; // ex.: teste de sangue
  runAction(actorId: string, actionId: string): Promise<string>;
  describeChatMessage(msg: ChatMessageData): ChatView; // cartão no Discord
  sheetTabs(): SheetTab[]; // abas da ficha do Foundry que podem virar print
}

export class VampireAdapter extends GenericAdapter {
  // sobrescreve só o que for diferente
}

// systems.module.ts: cada especialização entra no registro pelo game.system.id
new SystemRegistry(new Map([['wod5e', (foundry) => new VampireAdapter(foundry, 'wod5e')]]), perfis);
```

As `capabilities` definem quais botões aparecem no Discord, que assim nunca oferece algo sem suporte no sistema.

O histórico é montado fora dos adaptadores, a partir dos eventos do Foundry e do `describeChatMessage`; uma especialização detalha as linhas pelo cartão do chat.

### Comandos do Discord

Os nomes dos comandos são em inglês e iguais para todos os sistemas; as mensagens do bot são em português. O painel do personagem é o acesso principal, com botões, e os comandos servem de atalho.

| Comando            | Quem usa | Função                                                                  |
| ------------------ | -------- | ----------------------------------------------------------------------- |
| `/panel`           | Jogador  | Abre ou recria o painel do personagem                                   |
| `/sheet`           | Jogador  | Mostra a ficha                                                          |
| `/roll`            | Jogador  | Faz uma rolagem, com autocomplete do adaptador                          |
| `/resource`        | Jogador  | Altera um recurso, como pontos de vida                                  |
| `/action`          | Jogador  | Executa uma ação do sistema                                             |
| `/link`            | Jogador  | Pede o vínculo com um usuário do Foundry                                |
| `/unlink`          | Jogador  | Encerra o próprio vínculo                                               |
| `/world add`       | Mestre   | Cadastra o mundo ativo de uma instância neste servidor                  |
| `/world remove`    | Mestre   | Remove a mesa deste servidor e arquiva os canais, sem alterar o Foundry |
| `/world instances` | Todos    | Lista todas as instâncias, os servidores e as mesas de cada uma         |
| `/player link`     | Mestre   | Convida um jogador para o vínculo                                       |
| `/player unlink`   | Mestre   | Encerra o vínculo de um jogador                                         |
| `/request`         | Mestre   | Pede um teste a um ou mais jogadores                                    |
| `/party`           | Mestre   | Mostra o grupo e os vínculos pendentes                                  |

### Como incluir um sistema novo

1. Jogar com o genérico e anotar o que falta.
2. Criar o perfil JSON com os campos e as rolagens.
3. Criar a especialização só se houver mecânica que o JSON não expresse.
4. Adicionar testes do adaptador em um mundo de teste.

## Adaptador de Vampiro: A Máscara

Para a V5, o adaptador usa o sistema [World of Darkness 5e](https://foundryvtt.com/packages/wod5e) (`wod5e`), que tem versões verificadas no Foundry v13 e oferece uma [API para macros e módulos](https://wod5e-developers.github.io/wod5e-docs/api.html).

| Necessidade                        | Recurso de `WOD5E.api`                                           |
| ---------------------------------- | ---------------------------------------------------------------- |
| Rolar uma parada de dados          | `Roll`, com `basicDice` e `difficulty`                           |
| Incluir dados de Fome              | `getAdvancedDice` e `advancedDice`, descontados dos dados comuns |
| Não abrir janela na sessão do bot  | `quickRoll: true`                                                |
| Aumentar a Fome em caso de falha   | `increaseHunger: true`                                           |
| Gastar Força de Vontade na rolagem | `willpowerDamage`                                                |

A ficha no Discord mostra Fome, Vitalidade, Força de Vontade, Humanidade, atributos, habilidades e Disciplinas.

A API não devolve a rolagem, então a sessão do bot marca a mensagem criada no `preCreateChatMessage` e a lê no `createChatMessage`. A parada escolhida no Discord vira um id de rolagem (`p.<atributo>.<segunda>.<dificuldade>.<modificador>`), e assim passa pelo mesmo caminho das rolagens com nome: favoritas, Repetir e histórico. A Potência do Sangue define a cura com sangue e quais poderes têm o Teste de sangue rerrolado, como no sistema.

Para a V20, o sistema é o [World of Darkness 20th](https://foundryvtt.com/packages/worldofdarkness) (`worldofdarkness`). A versão compatível com o Foundry v13 e a API dele ainda precisam ser verificadas.

## Fluxo de uma rolagem

A rolagem acontece no Foundry, então a mesa e o Discord veem o mesmo resultado.

1. O jogador usa `/roll` e escolhe Força + Briga, dificuldade 3.
2. O bot chama `deferReply()`, porque o Discord exige resposta em 3 segundos.
3. A aplicação confere se o personagem pertence àquele jogador.
4. O pedido entra na fila do mundo, que evita alterações simultâneas na mesma ficha.
5. O adaptador separa os dados comuns dos dados de Fome.
6. O cliente executa a rolagem no Foundry, que a publica no chat da mesa.
7. O resultado volta ao Discord como embed.

No sentido inverso, o cliente escuta os hooks do Foundry, espelha o chat nos canais do mundo, atualiza o painel e registra o histórico de cada personagem.

## Chat do Foundry no Discord

O chat do Foundry aparece no Discord, para quem joga pelo celular acompanhar a cena inteira. O caminho é de mão única: o que se escreve no Discord não vai para o chat do Foundry, e o caminho de volta são os comandos do bot.

| Mensagem no Foundry          | Exemplo                                | Vai para                                               |
| ---------------------------- | -------------------------------------- | ------------------------------------------------------ |
| Rolagem                      | Ataque de um NPC, teste de um jogador  | Canal do modo de rolagem                               |
| Cartão de item ou habilidade | NPC usa uma magia, jogador usa um item | Canal do modo de rolagem                               |
| Texto                        | Narração, fala de um NPC               | `#mesa`                                                |
| Sussurro                     | Mestre manda uma pista para um jogador | Tópico do personagem de cada destinatário, e `#mestre` |

| Modo de rolagem | Canal                                          |
| --------------- | ---------------------------------------------- |
| Pública         | `#mesa`                                        |
| Privada         | Tópico do personagem de quem rolou e `#mestre` |
| Cega            | `#mestre`                                      |
| Própria         | Resposta visível só para quem rolou pelo bot   |

Quando quem rola é o mestre com um NPC, que não tem tópico, as rolagens privadas e próprias vão para `#mestre`. A rolagem própria de um jogador não fica no tópico, que o mestre também vê; se foi feita direto no Foundry, ela não vai para o Discord. Ninguém vê no Discord algo que não veria no Foundry.

- **Nível genérico:** autor (personagem ou NPC), título do cartão, fórmula, total e o texto sem HTML.
- **Adaptadores:** detalham o cartão, como os sucessos e os dados de Fome em Vampiro.
- **Sem duplicar:** mensagens criadas pelo bot levam uma marca própria e não voltam ao Discord.
- **Edição e exclusão:** mensagem editada no Foundry é editada no Discord; apagada lá, é apagada aqui.
- **Limites do Discord:** o envio passa por uma fila por canal, e textos longos são cortados com um aviso.

## Histórico do personagem

Cada personagem tem um histórico com tudo o que ele fez e tudo o que aconteceu com ele. O jogador abre pelo botão Histórico no painel.

```
Combate na taverna · rodada 2
  Turno de Helena
  Helena atacou o Goblin: 1d20 + 5 = 17
  Goblin atacou Helena: 1d20 + 3 = 15
  HP 12 → 5 (−7)
  Efeito Envenenado aplicado
```

| Evento                   | Exemplo                                 | De onde vem no Foundry                        | Nível     |
| ------------------------ | --------------------------------------- | --------------------------------------------- | --------- |
| Ação do personagem       | Ataque, teste, habilidade, item usado   | Mensagem do chat com o personagem como autor  | Genérico  |
| Recurso alterado         | HP 12 → 5 (−7), alterado pelo mestre    | `updateActor`, comparado com o valor anterior | Genérico  |
| Efeito                   | Envenenado aplicado ou removido         | `createActiveEffect` e `deleteActiveEffect`   | Genérico  |
| Item                     | Recebeu Poção de cura                   | `createItem` e `deleteItem`                   | Genérico  |
| Combate                  | Entrou no combate, início do turno dele | `combatStart` e `updateCombat`                | Genérico  |
| Ação que o tem como alvo | Goblin atacou Helena                    | Alvos da mensagem, que cada sistema guarda    | Adaptador |
| Causa de uma alteração   | Recebeu 7 de dano cortante do Goblin    | Dados do sistema na mensagem e na alteração   | Adaptador |

No nível genérico, o bot sabe que o HP caiu 7 e quem fez a alteração, mas nem sempre o motivo. Os adaptadores ligam a alteração ao ataque, à magia ou ao efeito que a causou.

- **Organização:** em combate, as entradas ficam agrupadas por combate e rodada; fora dele, por sessão de jogo.
- **Aviso no tópico:** o que acontece com o personagem sem ser ação dele, como dano, cura, efeito ou início do turno, também vira uma mensagem curta no tópico privado, para o jogador receber a notificação no celular.
- **Visibilidade:** o histórico segue os modos de rolagem. Uma rolagem cega do mestre contra o personagem não aparece, mas o dano que ela causou aparece, como apareceria na ficha do Foundry. As rolagens próprias do jogador aparecem só para ele, nunca para o mestre.
- **Desconexão:** o bot só registra o que vê conectado. Ao reconectar, compara a ficha com o cache e registra a diferença como alterações feitas enquanto ele estava fora.
- **Telas:** filtros Combate atual e Tudo, em páginas que respeitam o limite de tamanho do Discord.
- **Combate só leitura:** o bot lê o combate do Foundry para organizar o histórico; controlar turnos pelo Discord continua para depois da etapa 6.

## Dados e segurança

O Foundry é a fonte da verdade das fichas. O SQLite guarda só vínculos, canais, configurações, auditoria, o histórico dos personagens e um cache da última ficha, para consulta com o mundo fechado. O histórico fica salvo por 90 dias e sai junto com a mesa.

O usuário assistente pode editar os personagens de todos, por isso a proteção fica no NestJS:

- **Dono do personagem:** toda ação confere o vínculo antes de chegar ao Foundry.
- **Vínculo confirmado pelos dois:** mestre e jogador confirmam antes de qualquer acesso ser liberado.
- **Ações predefinidas:** o bot nunca executa código ou macro enviados pelo Discord.
- **Fórmulas validadas:** quantidade de dados e tamanho da expressão têm limite.
- **Auditoria:** cada alteração registra quem fez, em qual personagem e o valor anterior.
- **Isolamento entre servidores:** toda consulta e ação filtra pelo servidor de origem, e um servidor nunca vê nem controla a mesa de outro.

## Implantação na VPS

O bot roda como um projeto próprio no Docker Manager da Hostinger, o `waystone`, com o Compose de `deploy/compose.yaml`. O workflow **Deploy** publica a imagem no GitHub Container Registry e manda o projeto pela API da VPS a cada push na `main` com o CI aprovado; o README tem a configuração.

- **Rede:** o projeto fica fora da rede do Compose do Foundry, então o bot acessa cada instância pelo endereço público dela, em `instances.yaml`.
- **Dados:** o SQLite fica em `/opt/waystone/data` na VPS, fora do projeto, porque cada deploy substitui o projeto inteiro. Um serviço curto, `waystone-data`, dá a pasta ao usuário do contêiner antes de o bot subir.
- **Configuração:** o Docker Manager limita cada variável a 256 caracteres, então o `instances.yaml` vai dentro do Compose, como um `config` montado em `/app/instances.yaml`.
- **Imagem:** a oficial do Playwright, que não tem suporte oficial ao Alpine, com versão fixada e `shm_size: 1gb`.
- **Memória:** limite de 6 GB no contêiner, dos 14 GB livres na VPS de 32 GB. Pela estimativa de até 800 MB por mundo, cabem cerca de 6 mundos simultâneos, a confirmar com medição.
- **Canvas:** desabilitado no usuário do bot para poupar recursos; só volta se o bot enviar imagens do mapa.
- **Imagens:** bloqueadas na sessão do bot, a não ser durante o print de uma ficha (**Ver como no Foundry**). As fontes carregam, para os ícones aparecerem no print.
- **Segredos:** token do Discord, senha do assistente de cada instância e `instances.yaml` nos secrets do ambiente `production` do GitHub, fora do repositório e da imagem.
- **Health check:** confirma que cada mundo está pronto e refaz o login após queda, reinício ou troca de mundo. Cada sessão reinicia uma vez por dia, fora do horário de jogo.
- **Atualizações:** versões do Foundry e do sistema fixadas; os testes dos adaptadores rodam em um mundo de teste antes de atualizar.
- **Backup:** a pasta `/opt/waystone/data` incluída na rotina de backup do Foundry.

## Estrutura e entregas

O bot é construído com um Foundry simulado, validado em um mundo de teste e só então ligado à mesa `vampire`.

```
src/
  discord/        comandos, embeds, componentes
  application/    vínculos, permissões, fila
  foundry/
    client.ts     interface FoundryClient
    fake/         cliente simulado, com dados falsos
    playwright/   sessão real, eventos, health check
  systems/
    core/         interface, registro, GenericAdapter
    profiles/     *.json
    wod5e/        especialização de Vampiro
  persistence/    SQLite
```

O resto do código só conhece esta interface, então trocar o simulado pela conexão real não afeta as telas:

```ts
export interface FoundryClient {
  getStatus(): Promise<WorldStatus>;
  getActor(actorId: string): Promise<ActorData>;
  roll(req: RollCommand): Promise<RollResult>;
  updateActor(actorId: string, changes: ActorChanges): Promise<void>;
  events$: Observable<FoundryEvent>;
}
```

### Etapas

1. **Planejamento:** comandos, telas e regras do genérico.
2. **Bot com Foundry simulado:** vínculo, painel, `/roll`, `/resource` e `/sheet` com dados falsos.
3. **Conexão real em um mundo de teste:** login, leitura de uma ficha, uma rolagem e medição de memória.
4. **Genérico completo:** vários servidores e instâncias, setup, reconexão, modo offline, perfis em JSON, espelhamento do chat e histórico do personagem.
5. **Adaptador de Vampiro:** Fome, teste de sangue, dano e Disciplinas, com cartões e histórico detalhados, ainda no mundo de teste.
6. **Mesa `vampire`:** backup, entrada do bot no Compose e vínculo dos jogadores.

A etapa 3 vem cedo porque a sessão headless é a parte mais incerta. Cenas, imagem do mapa e controle de turnos ficam para depois da etapa 6.

### Riscos

| Risco                             | Efeito                       | Resposta                                                   |
| --------------------------------- | ---------------------------- | ---------------------------------------------------------- |
| Sessão headless cai               | Bot fica sem acesso ao mundo | Health check, novo login e aviso no Discord                |
| Consumo de memória alto           | VPS lenta para toda a mesa   | Canvas desligado, limite no contêiner e medição na etapa 3 |
| Atualização muda a ficha ou a API | Adaptador quebra             | Versões fixadas e testes em mundo separado                 |
| Rolagem abre uma janela           | Ação trava na sessão do bot  | Rolagem rápida, tempo limite e fechamento da janela        |
| Mundo fechado                     | Rolagens indisponíveis       | Ficha do cache e mensagem clara ao jogador                 |
| Chat movimentado demais           | Discord atrasa as mensagens  | Fila por canal e mensagens seguidas agrupadas              |
| Bot desconectado na sessão        | Histórico com lacunas        | Comparação com o cache ao reconectar                       |
