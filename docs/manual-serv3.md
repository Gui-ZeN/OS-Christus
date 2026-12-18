# Serv3: passo a passo

Atualizado em 18/12/2026. Para Gestor e Admin da manutenção.

Procure a sua dúvida no sumário, vá à página e siga os passos. Não precisa ler do começo ao fim.

Nos prints, o contorno amarelo mostra onde clicar, e o número é o mesmo da legenda. Os nomes e as OS dos prints são inventados.

<!-- sumario -->

## Entrar no Serv3

### Entrar pela primeira vez

Quando o Admin cria o seu acesso, chega um e-mail com o assunto "Serv3 - Seu código de primeiro acesso". O código vale **48 horas** e só serve uma vez.

1. Abra o Serv3 e digite o seu **E-mail institucional**.
2. No campo **Senha ou código de acesso**, digite o código do e-mail. Com ou sem os traços, tanto faz.
3. Clique em **Acessar o sistema**.
4. A tela **Crie sua senha** abre. Digite a senha nova duas vezes (pelo menos 8 caracteres) e clique em **Criar senha e entrar**.

![(1) E-mail. (2) Senha ou código. (3) Entrar. (4) Conta Google. (5) Esqueceu a senha.](img/manual-serv3/01-login.png)
![(1) e (2) A senha nova, duas vezes. (3) Entra no sistema.](img/manual-serv3/02-criar-senha.png)

### Esqueci minha senha

1. Digite o seu **E-mail institucional**.
2. Clique em **Esqueci minha senha**.
3. Chega um e-mail com um código que vale **1 hora**. Digite o código no campo da senha e crie uma senha nova, como no primeiro acesso.

> Tem conta Google com o mesmo e-mail do cadastro? O botão é **Entrar com Google**. Conta Google de outro e-mail não entra.

### Sair do sistema

1. Clique no seu nome, no alto à direita.
2. Clique em **Sair**.

![(1) O Sair fica no menu do seu nome. A barra preta, com as telas, aparece em todo lugar.](img/manual-serv3/03-menu-da-conta.png)

### O que tem em cada tela

Cada tela tem um endereço. Dá para copiar o endereço e mandar para um colega.

| Tela | Para que serve | Endereço |
|---|---|---|
| **Início** | O que precisa de você hoje | `/inicio` |
| **Gestão** | A lista das OS. É onde se trabalha | `/gestao` |
| **Financeiro** | Quanto cada OS custou | `/financeiro` |
| **Indicadores** | Os números e os gráficos da manutenção | `/indicadores` |
| **Triagem** | E-mails que chegaram e não viraram OS | `/triagem` |
| **Terceiros** | O cadastro dos prestadores | `/terceiros` |
| **Catálogo** | Os serviços que classificam a OS | `/catalogo` |
| **Configurações** | Sedes e regiões. Para o Admin, também os acessos | `/configuracoes` |

## Começar o dia

### Ver o que precisa de mim

1. Abra o **Início**. Cada linha tem um número e diz o que ele conta.
2. Clique na linha. A **Gestão** abre só com aquelas OS.
3. À direita ficam as **Próximas ações**: **Vencidas**, **Hoje** e **Esta semana**. Para mudar uma data, clique nela e use o botão **Mudar** no painel da OS.

![(1) Clique no número para abrir essas OS. (2) As próximas ações com data.](img/manual-serv3/04-inicio.png)

- **Travadas:** falta classificar o serviço. Veja "Destravar uma OS".
- **Sem andamento:** tem responsável, mas passou 7 dias sem mensagem e sem trocar de etapa.
- **Avaliadas como não resolvidas:** a OS foi concluída e o solicitante respondeu que o problema continua.

Número zerado não aparece na tela.

## O caminho de uma OS

### As etapas, do pedido ao fim

![As seis etapas de trabalho e os dois jeitos de terminar.](img/manual-serv3/00-etapas.png)

| Etapa | O que está acontecendo | Quem faz o quê |
|---|---|---|
| **Nova OS** | O pedido chegou e ninguém aceitou ainda | O Gestor usa o **Triar**: aceita ou recusa |
| **Em análise** | A equipe vê o que é e o que precisa | O Gestor classifica o serviço |
| **Em orçamento** | Falta saber quanto custa | O Gestor pede a proposta e lança o orçado no Financeiro |
| **Contratação** | Fechando com o terceiro | O Gestor acerta a contratação |
| **Aguardando Execução** | Tudo certo, falta a equipe começar | O Gestor combina a data em **Quando anda** |
| **Em execução** | O serviço está sendo feito | A equipe ou o terceiro faz. O Gestor acompanha |
| **Concluída** | O serviço foi feito | O Gestor conclui. O solicitante avalia pelo link do e-mail |
| **Cancelada** | O serviço não vai ser feito | O Gestor cancela e diz o motivo |

> Não precisa passar por todas. Serviço simples pode ir de **Em análise** direto para **Concluída**.

## Achar e abrir uma OS

### Achar uma OS

1. Na **Gestão**, clique na busca do topo ou aperte **Ctrl K**.
2. Digite o número (`286`), uma palavra do assunto, a sede, o solicitante ou o responsável.
3. Aparecem sugestões. Clique numa delas, ou escolha com as setas **↑ ↓** e aperte **Enter**. A OS abre.

![A busca procura em todas as OS, inclusive nas concluídas e fora dos filtros.](img/manual-serv3/06-busca-sugestoes.png)

### Filtrar e ordenar a lista

1. Clique numa **placa** (Nova OS, Em análise, Travadas, Goteira, Sem responsável…). O número é quantas OS ela tem.
2. Para cortar mais, use **Minhas**, **Sedes**, **Equipe** e **Responsável**. Em Sedes, Equipe e Responsável dá para marcar várias opções.
3. A lista não mostra as OS terminadas. Para ver, clique em **Concluídas**.
4. Clique em **Etapa · dias**, no cabeçalho, para alternar entre as mais paradas primeiro e as mais recentes primeiro.
5. Para levar a lista para uma reunião, clique em **PDF da lista**. Ele sai com os filtros da tela.

![(1) Busca. (2) Placa. (3) Filtro. (4) Ordem. (5) Clique em qualquer ponto da linha para abrir a OS.](img/manual-serv3/05-gestao.png)

**O que as cores dizem:** a faixa amarela e preta ao lado do número é OS **travada**. Os dias em fundo amarelo são OS **sem andamento**. A gota azul é **goteira**. O símbolo de pausa é OS **suspensa**.

### Abrir e fechar o painel da OS

1. Clique na linha da OS. O painel abre à direita, e a lista continua no lugar.
2. Com o painel aberto, as setas **↑ ↓** passam para a OS de cima ou de baixo.
3. Para fechar, clique de novo na mesma linha, clique no **X** ou aperte **Esc**.

![(1) A linha aberta fica azul. Clicar nela de novo fecha. (2) O X também fecha.](img/manual-serv3/07-painel.png)

## Tirar uma OS de Nova OS

### Triar: aceitar a OS

Uma **Nova OS** só sai dessa etapa pelo **Triar**.

1. Abra a OS e clique em **Triar** (tecla **T**).
2. Escolha o **Ambiente** (até 5). Se o assunto já diz onde é, ele vem marcado: confira.
3. Escolha o **Andar**. Não sabe? Use **Não informado**. Para telhado, quadra ou estacionamento, o andar não é pedido.
4. Escolha a **Equipe** e a **Urgência**.
5. Se já souber, escolha o **Macroserviço** e o **Serviço**. Assim a OS não trava depois.
6. Clique em **Aceitar · Em análise**. Você vira o responsável, se a OS ainda não tiver um.

![(1) Onde é. (2) Que andar. (3) Quem faz. (4) Urgência. (5) Aceita e manda para Em análise.](img/manual-serv3/08-triar.png)

> **O solicitante só é avisado se você marcar** a caixa **Avisar o solicitante por e-mail**. Ela vem desmarcada.

Depois do aceite, o nome da OS passa a dizer onde é: "DL - Banheiro - 2º andar - Torneira do banheiro pingando". O assunto dos e-mails não muda.

### Triar: recusar a OS

1. Abra a OS e clique em **Triar**.
2. Clique em **Recusar…**, ao lado do botão de aceitar.
3. Escreva o motivo. Só a equipe vê.
4. Clique em **Recusar a OS**. Ela vai para **Cancelada**.

### Triar e Triagem são coisas diferentes

| | **Triar** | **Triagem** |
|---|---|---|
| O que é | Um botão, dentro da OS | Uma tela, no menu do alto |
| Para quê | Aceitar ou recusar uma **OS que já existe** | Decidir o que fazer com um **e-mail que não virou OS** |
| Onde fica | Gestão, no painel de uma OS em Nova OS | Menu **Triagem**, com o número de e-mails esperando |

## Andar com a OS

### Passar para a próxima etapa

1. Abra a OS e clique em **Trocar etapa** (tecla **E**).
2. Clique em **Avançar**. O botão já diz qual é a próxima etapa.
3. Se o botão termina em "…", falta alguma coisa. O campo aparece embaixo: preencha e clique em **Mover para…**. Sem "…", o clique já grava.

![(1) Próxima etapa. (2) Conclui direto. (3) Cancela. No meio: voltar ou pular etapas.](img/manual-serv3/09-trocar-etapa.png)
![Esta OS não tinha local. (1) Ambiente e (2) Andar vão junto com a troca. (3) Grava.](img/manual-serv3/10-etapa-pede-local.png)

O que pode ser pedido:

- **Ambiente e Andar:** quando a OS ainda não tem local e você avança ou conclui.
- **Macroserviço e Serviço:** de **Em orçamento** em diante, quando a OS não está classificada.
- **O motivo:** para voltar, cancelar ou reabrir.

> Trocou a etapa só hoje, mas aconteceu ontem? Antes de confirmar, clique em **mudar**, ao lado de "Data da troca".

### Concluir uma OS

1. Clique em **Trocar etapa** e depois em **Concluir…**.
2. A caixa **Avisar por e-mail, com o link para avaliar o serviço** já vem marcada. Confira os endereços: o **X** tira um, **Adicionar** põe outro.
3. Clique em **Concluir a OS**.

![(1) O aviso com o link de avaliação já vem marcado. (2) Confirma.](img/manual-serv3/11-concluir.png)

> Foi a própria manutenção que abriu a OS? Troque o endereço pelo de quem pediu o serviço. Senão, o pedido de avaliação volta para a equipe.

### Cancelar uma OS

1. Clique em **Trocar etapa** e depois em **Cancelar OS…**.
2. Escreva o **Motivo do cancelamento**. O solicitante não vê.
3. Clique em **Cancelar a OS**.

![(1) O motivo é obrigatório. (2) Confirma. Se o serviço foi feito, conclua em vez de cancelar.](img/manual-serv3/12-cancelar.png)

### Reabrir uma OS

1. Ache a OS pela busca, ou ligue **Concluídas** na lista.
2. Abra a OS e clique em **Reabrir**.
3. Escreva **Por que reabrir?**.
4. Clique no botão azul de baixo, **Reabrir em…**. A concluída volta para **Em execução**. Para outra etapa, escolha em "Ou reabrir em".

![(1) O motivo é obrigatório. (2) Confirma.](img/manual-serv3/13-reabrir.png)

### Destravar uma OS

**Travada** quer dizer: a OS está **Em análise** e ninguém classificou o serviço. Sem isso ela não avança.

1. Na Gestão, clique na placa **Travadas** para ver todas.
2. Abra a OS e clique na placa vermelha **Travada · Falta classificar o serviço**.
3. Escolha o **Macroserviço** e depois o **Serviço**.
4. Clique em **Salvar**. A placa vermelha some.

![(1) Clique na placa vermelha, no painel da OS.](img/manual-serv3/14-travada.png)
![(2) Macroserviço. (3) Serviço. (4) Salvar.](img/manual-serv3/15-classificar.png)

> O serviço não está na lista? Use **+ novo serviço** ali mesmo.

## Escrever na OS

### Escrever uma nota interna

Só a equipe vê. Nenhum e-mail sai.

1. Abra a OS e clique em **Escrever** (tecla **R**).
2. Deixe **Nota interna** marcada.
3. Escreva. Para anexar um arquivo, use o clipe.
4. Clique em **Registrar** (ou **Ctrl Enter**).

![(1) Nota interna. (2) O texto. (3) Anexo. (4) Grava.](img/manual-serv3/16-nota-interna.png)

> **Marcar alguém com @ na nota não avisa a pessoa.** O nome fica só no texto. Precisa que ela saiba? Fale com ela ou passe a OS para ela em **Atribuir**.

### Responder ao solicitante

1. Abra a OS, clique em **Escrever** e marque **Solicitante**.
2. Confira quem recebe, em **Para** e **Cc**. Para pôr alguém em cópia, digite o e-mail em **+ cópia** e aperte **Enter**. O **X** tira.
3. Escreva. Aqui, marcar uma pessoa com **@** põe ela em cópia.
4. Clique em **Enviar e-mail**.

![(1) Solicitante. (2) Cópia. (3) O texto. (4) Envia.](img/manual-serv3/17-ao-solicitante.png)

> Quem você põe em cópia continua em cópia nas próximas mensagens dessa OS, até alguém tirar.

### Saber quem viu cada mensagem

A conversa fica na **Linha do tempo**, no painel da OS.

- **Selo E-mail:** chegou por e-mail de alguém que não é o solicitante, como um terceiro. Só a equipe vê.
- **Selo Nota interna:** alguém da equipe escreveu no Serv3. Só a equipe vê.
- **"→ solicitante":** resposta da equipe que foi para o solicitante.
- **Sem selo:** mensagem do próprio solicitante.

![(1) E-mail de um terceiro. (2) Nota da equipe. (3) Resposta que foi ao solicitante.](img/manual-serv3/22-linha-do-tempo.png)

Para ver a página do solicitante, clique em **⋯** no painel e depois em **Ver como o solicitante vê**.

## Combinar datas

### Combinar a próxima ação

A próxima ação diz o que vai acontecer e quando. Ela aparece no Início, na data.

1. Abra a OS. Em **Quando anda**, clique em **Combinar** (ou **Mudar**, se já houver uma).
2. Escreva em **O que vai acontecer**.
3. Escolha a data, num botão pronto ou no calendário. Só vale data futura.
4. Clique em **Salvar**.

![(1) O que vai acontecer. (2) Quando. (3) Salva. (4) Vai para a suspensão.](img/manual-serv3/18-combinar.png)

### Suspender uma OS parada

Use quando a OS depende de algo de fora: material, verba, férias. Suspensa, ela não conta dias.

1. Em **Quando anda**, clique em **Combinar** ou **Mudar** e depois em **Suspender…**.
2. Escolha o motivo.
3. Escolha a data em **Rever em**. Nesse dia ela volta sozinha para a fila.
4. Clique em **Suspender**.

![(1) O motivo. (2) A data para rever. (3) Suspende.](img/manual-serv3/19-suspender.png)

**Resolveu antes?** Abra a OS, clique em **Mudar** e depois em **Retomar agora**.

## Mudar dados da OS

### Passar a OS para uma pessoa

1. Abra a OS e clique em **Atribuir** (tecla **A**).
2. Clique no nome. Grava na hora.

![(1) Você. (2) Outra pessoa. O clique já grava.](img/manual-serv3/20-atribuir.png)

O **responsável** é quem responde para a OS não parar. Quem faz o serviço é a **equipe**. Se a OS não tem responsável, o botão **Assumir** põe você.

### Escolher o terceiro da OS

1. Abra a OS e clique em **Terceiro**. Se ela já tem um, o botão mostra o nome dele.
2. Procure pelo nome ou pela especialidade.
3. Clique no terceiro para marcar. Para tirar, clique no **X** do nome dele.
4. Clique em **Salvar**.

![(1) Nome ou especialidade. (2) Clique para marcar. (3) Salva.](img/manual-serv3/32-terceiro-da-os.png)

> **A equipe muda junto.** Se a equipe era interna, ela passa a ser **Terceiro** ao salvar. Tirar o terceiro depois não traz a equipe antiga de volta: troque em **Editar**.
>
> Empresa nova? Cadastre na tela **Terceiros**, ou em **Editar** quando a equipe da OS já é Terceiro.

### Corrigir local, equipe, urgência ou serviço

1. Abra a OS e clique em **Editar** (tecla **P**).
2. Mude o que precisar: local, ambiente, andar, equipe, urgência, classificação, terceiro ou a data de abertura.
3. Clique em **Salvar**.

O botão **Editar** é o número 5 do print de "Marcar goteira".

> **Esc** e **Cancelar** fecham sem salvar.

### Marcar goteira

1. Abra a OS e clique em **Marcar goteira**. Na lista, dá para clicar na gota da linha.
2. Para desmarcar, clique em **Goteira**.

As OS de goteira ficam na placa **Goteira** e entram no aviso de chuva.

![(1) Goteira. (2) Quando anda. (3) Atribuir. (4) Terceiro. (5) Editar. (6) Mais ações: ver como o solicitante vê e, só para o Admin, Excluir OS.](img/manual-serv3/21-acoes-do-painel.png)

### Abrir uma Nova OS

1. Na **Gestão**, clique em **Nova OS**.
2. Preencha **Assunto**, **Descrição curta**, **Local**, **Detalhe do local**, **Região** e **Sede**. Um problema por OS.
3. Se tiver, anexe fotos.
4. Clique em **Enviar solicitação**. A OS abre na Gestão, em **Nova OS**. Falta triar.

![(1) Um problema só. (2) A região vem antes. (3) Depois, a sede.](img/manual-serv3/23-nova-os.png)

> A OS nasce com o **seu** nome e e-mail. Para outra pessoa receber as mensagens, ponha o e-mail dela em **Pessoas interessadas na OS**.

## Resolver e-mails soltos (tela Triagem)

### Decidir o que fazer com o e-mail

Aqui caem os e-mails sem a sede no assunto e que não são resposta de nenhuma OS. O número ao lado de **Triagem**, no menu, diz quantos esperam.

1. Abra a **Triagem** e clique na mensagem.
2. Leia e escolha um dos três botões.

![(1) A mensagem. (2) É sobre uma OS que já existe. (3) É um pedido novo. (4) Não é pedido.](img/manual-serv3/24-triagem.png)

### Vincular a uma OS que já existe

1. Clique em **Vincular a uma OS**.
2. Escolha uma das OS sugeridas, ou procure pelo número ou pelo assunto.
3. Clique em **Vincular à OS-…**. O e-mail entra no histórico dela, e as próximas respostas vão direto.

![(1) Escolha a OS. (2) Confirma.](img/manual-serv3/25-vincular.png)

### Criar uma OS a partir do e-mail

1. Clique em **Criar OS**.
2. Escolha a **sede**.
3. Clique em **Criar OS em…**. Ela nasce em **Nova OS**, com o texto do e-mail. Falta triar.

![(1) Escolha a sede. (2) Confirma.](img/manual-serv3/26-criar-os.png)

### Descartar

1. Clique em **Descartar** e confirme em **Descartar**.

> Descartado, ele não volta para a Triagem. O e-mail original continua no Gmail.

## As outras telas

### Cadastrar um terceiro ou mandar a lista de OS para ele

1. Em **Terceiros**, clique em **Novo terceiro**. Só o **Nome** é obrigatório. Clique em **Cadastrar terceiro**.
2. Para mandar as OS abertas a um terceiro, clique no nome dele e em **Copiar lista para o WhatsApp**. Depois cole na conversa.

![(1) Copia as OS abertas dele. (2) Muda o cadastro. (3) Cadastra outro.](img/manual-serv3/27-terceiros.png)

> O terceiro não recebe e-mail do Serv3 por estar numa OS. Quem avisa é você.

### Criar um serviço no Catálogo

1. Em **Catálogo**, busque antes: o serviço pode já existir.
2. Clique em **Novo serviço**, escreva o **Nome** e escolha o **Macroserviço**.
3. Clique em **Criar serviço**.

Para tirar um serviço da lista, clique em **Desativar**. As OS antigas não mudam. Errou? Clique em **Desfazer** logo em seguida.

![(1) Nome. (2) Macroserviço. (3) Cria.](img/manual-serv3/28-novo-servico.png)

### Ler os Indicadores

1. Escolha o período e os filtros no alto.
2. **Fila agora** é como a fila está neste momento. **No período** é o que aconteceu nas datas escolhidas.
3. Clique num número sublinhado: a Gestão abre só com aquelas OS. Para voltar, clique em **Voltar à fila toda**.
4. Para levar em papel, clique em **Exportar PDF**.

![(1) Período. (2) Clique no número para ver as OS. (3) PDF.](img/manual-serv3/29-indicadores.png)

### Lançar valores no Financeiro

O **orçado** é a previsão. O **realizado** é a soma das notas pagas.

1. Abra o **Financeiro** e ache a OS.
2. Clique no valor da coluna **Orçado** ou **Realizado**. Sem valor, aparece um traço.
3. Preencha e clique em **Salvar**.

O passo a passo completo está em outro PDF, o **guia do Financeiro** (arquivo `Guia_Financeiro_Serv3.pdf`).

## Configurações

### Criar uma sede (Gestor e Admin)

1. Em **Configurações**, aba **Território**, clique em **Nova sede**.
2. Escolha a **Região**, o **Código** e o **Nome**. O código é o que vem entre colchetes no assunto do e-mail, como [PQL3].
3. Se as pessoas usam outro nome no assunto, ponha em **Apelidos no assunto do e-mail**.
4. Confira o quadro **Quem passa a ver esta sede** e clique em **Criar sede**.

![(1) Região. (2) Código do assunto. (3) Nome. (4) Cria.](img/manual-serv3/30-nova-sede.png)

> O Gestor só cria. Editar e excluir é com o Admin. Confira antes de criar.

### Criar um usuário (só Admin)

1. Em **Configurações**, aba **Acessos**, clique em **Novo usuário**.
2. Preencha **Nome**, **E-mail** e **Papel**.
3. Em **Território**, marque a região. **Região inteira** inclui as sedes que forem criadas depois. Para limitar, marque só algumas sedes.
4. No fim da janela, clique em **Criar usuário**.

A pessoa recebe o e-mail "Serv3 - Seu código de primeiro acesso", com o código e o botão **Abrir o Serv3**. O código vale 48 horas. Se vencer, ela pede outro em **Esqueci minha senha**.

![(1) Nome. (2) E-mail. (3) Papel. (4) Território. O Criar usuário fica no fim.](img/manual-serv3/31-novo-usuario.png)

### O que cada papel pode

| Papel | O que pode |
|---|---|
| **Admin** | Tudo, em todas as sedes |
| **Gestor** | Trabalha nas OS das sedes dele. Não mexe em acessos |
| **Usuário** | Acompanha as solicitações da sede dele e vê os Indicadores. Não vê a Gestão nem valores |

### As outras abas (só Admin)

| Aba | Para que serve |
|---|---|
| **Comunicação** | O texto dos e-mails automáticos e quem pode autorizar por e-mail |
| **Prioridades** | Mostra as três urgências. Nenhuma tem prazo automático |
| **Integrações** | Saúde do e-mail e ações técnicas. Na dúvida, não mexa |
| **Auditoria** | Quem fez o quê, e quando |

## Deu errado, e agora?

### O que aparece e o que fazer

| O que aparece | O que fazer |
|---|---|
| "E-mail, senha ou código incorretos" | Confira o e-mail. O código pode ter vencido: clique em **Esqueci minha senha** para pedir outro |
| "O navegador bloqueou a janela de login com Google" | Libere os pop-ups, ou entre com e-mail e senha |
| Não acho o **Trocar etapa** | A OS está em **Nova OS**. Use o **Triar** |
| "Falta escolher…" | Preencha o campo que a frase diz. O aviso some sozinho. Depois, confirme de novo |
| "Classifique o serviço para avançar" | Escolha o **Macroserviço** e o **Serviço** ali mesmo |
| "Diga o porquê…" | Voltar, cancelar e reabrir pedem motivo. Escreva e confirme |
| "outra pessoa já triou" | Um colega triou antes. Feche e confira a OS |
| "Outra pessoa já decidiu esta mensagem" | Um colega resolveu esse e-mail antes. Clique em **Fechar e ir para a próxima** |
| "O e-mail não saiu agora; o sistema tenta de novo sozinho" | A mensagem está gravada. Não escreva de novo |
| "A OS-… não está entre as OS que você vê" | O número não existe, ou a OS é de uma sede fora do seu território. Fale com o Admin |
| A lista está vazia ou faltam OS | Pode ser um filtro ligado. Clique em **Todas** e desligue **Minhas**, **Sedes**, **Equipe** e **Responsável** |
| "As OS não carregaram" | Confira a internet e clique em **Tentar de novo** |

### Atalhos de teclado

| Tecla | Onde | O que faz |
|---|---|---|
| **Ctrl K** | Em todas as telas | Vai para a busca |
| **↑ ↓** | Nas listas | Anda de linha em linha |
| **Enter** | Gestão | Abre a OS marcada |
| **Esc** | Em todo lugar | Fecha a janela ou o painel, **sem salvar** |
| **T** | OS em Nova OS | Triar |
| **E** | Com a OS aberta | Trocar etapa |
| **1** a **6** | Dentro do Trocar etapa | Escolhe a etapa |
| **A** | Com a OS aberta | Atribuir |
| **P** | Com a OS aberta | Editar |
| **R** | Com a OS aberta | Escrever |
| **Ctrl Enter** | Escrevendo | Registra a nota ou envia o e-mail |
| **N** | Terceiros, Catálogo, Território | Cadastra um novo |

As letras não funcionam com o cursor dentro de um campo. Aperte **Esc** antes.
