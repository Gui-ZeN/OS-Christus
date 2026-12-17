# Financeiro: como usar

Atualizado em 17/12/2026, para a tela nova do Serv3 (barra do topo).

## Para que serve

O Financeiro guarda **quanto cada OS custou**: o **orçado** (a previsão) e o **realizado** (o que foi pago, nota por nota).
Só o **Admin** e o **Gestor** veem esta tela. O Gestor vê só as sedes do território dele. O perfil Usuario não vê valores nem notas.

Lançar não pede aprovação de ninguém. Você lança, clica em **Salvar** e pronto.

![A tela do Financeiro. (1) Os filtros. (2) Os quatro números, que contam só as OS da lista. (3) Clique no valor, ou no traço, para lançar o orçado daquela OS.](img/guia-financeiro/1-tela-do-financeiro.png)

## 1. Lançar o orçado de uma OS

1. Na linha da OS, clique no valor da coluna **Orçado**. Se ainda não tem valor, aparece um traço (—).
2. Abre a janela **Orçamento da OS-XXXX**. Escolha o jeito que combina com o que você tem:
   - **Só o total:** digite no campo **Valor orçado**.
   - **Item por item:** em **Materiais e serviços**, escreva o material ou serviço e o valor. Para mais itens, use **Adicionar linha**.
   - **O PDF ou a foto da proposta:** clique em **Anexar PDFs ou fotos do orçamento**. Dá para escolher vários arquivos de uma vez.
3. Clique em **Salvar**.
4. Aparece o aviso "Orçado da OS-XXXX salvo".

![A janela do orçamento. (1) Anexar a proposta em PDF ou foto. (2) Item por item, em Materiais e serviços. (3) Ou só o total, em Valor orçado.](img/guia-financeiro/2-janela-do-orcamento.png)

> **Atenção:** se alguma linha tiver valor, o campo **Valor orçado** some. O total passa a ser a soma das linhas. Se quiser digitar um total redondo, não lance linhas.
>
> **O sistema não lê o PDF.** O valor que entra na conta é sempre o que você digitou.

## 2. Lançar o realizado (a nota fiscal)

1. Na linha da OS, clique no valor da coluna **Realizado**.
2. Abre a janela **Realizado da OS-XXXX**, com a parte **Notas fiscais**.
3. Em cada nota, preencha:
   - **Valor** (obrigatório);
   - **Data do pagamento** (obrigatória);
   - o arquivo: clique em **Anexar a nota** e escolha o PDF ou a foto da nota.
4. A obra teve mais de uma nota? Clique em **Adicionar nota**.
5. Clique em **Salvar**.

![A janela do realizado, com duas notas. (1) A nota sem PDF fica marcada "sem arquivo", em vermelho. (2) Mais uma nota. (3) Salva e já abre a próxima OS sem realizado.](img/guia-financeiro/3-janela-do-realizado.png)

> O realizado é a **soma das notas**. Ele aparece no rodapé da janela ("Realizado: R$ …").
>
> Ainda não tem o PDF? Dá para salvar a nota sem arquivo. Ela fica marcada em vermelho como **sem arquivo** até você anexar.
>
> Se a OS tinha um valor digitado na tela antiga, a janela mostra "Valor digitado antes, sem nota: R$ …". Depois que você lança notas, vale a soma das notas.

## 3. Arrastar o PDF da nota direto na linha (o jeito mais rápido)

1. Abra a pasta onde está o PDF da nota.
2. Arraste **um** arquivo até a **linha da OS**. A linha fica azul.
3. Solte. A janela **Realizado** abre com o arquivo subindo ("Enviando…") e o cursor já no **Valor**.
4. Digite o **Valor** e a **Data do pagamento**.
5. Clique em **Salvar**.

![O PDF sendo arrastado até a OS-0284: a linha fica azul. Solte em cima dela.](img/guia-financeiro/4-arrastar-o-pdf-na-linha.png)

> Se a OS já tem notas, o arquivo vira uma **nota nova** no fim da lista. Ele nunca substitui uma nota que já existe.
>
> Isso funciona no computador. No celular, use **Anexar a nota**.

## 4. Lançar várias OS seguidas ("Salvar e próxima")

1. Abra o orçado (ou o realizado) da primeira OS.
2. Preencha e clique em **Salvar e próxima**, e não em **Salvar**.
3. O aviso diz "… salvo · abrindo a OS-YYYY". A janela da próxima OS já abre.
4. Repita. Para parar, use **Salvar** ou **Cancelar**.

> A "próxima" é a OS seguinte **na ordem da lista** que ainda não tem **aquele** valor. Se você está lançando realizados, ela pula as OS que já têm realizado.
>
> O botão **Salvar e próxima** só aparece quando ainda sobra alguma OS sem aquele valor na lista que está na tela.
>
> Dica: ligue antes **Falta preencher** e o filtro da sua sede. A fila fica só com o que é seu e está vazio.

## 5. Achar uma OS pelo número (mesmo encerrada)

1. Clique na busca do topo ("Buscar OS, assunto ou sede") ou aperte **Ctrl K**.
2. Digite o número de qualquer jeito: `287`, `0287`, `OS-0287` ou `os 287`.
3. A OS aparece **mesmo se estiver encerrada** e mesmo fora dos filtros que estão ligados.

![(1) A busca do topo com 287. (2) A OS-0287 aparece, mesmo encerrada (etapa Concluída).](img/guia-financeiro/5-busca-pelo-numero.png)

A busca também acha por **assunto** e por **sede**. Nessa busca por palavra, as OS encerradas ficam de fora. Se só sobrarem encerradas, a tela avisa ("A OS-XXXX está encerrada.") e mostra o botão **Mostrar encerradas**.

Clicar no **número da OS** na tabela abre essa OS na **Gestão**.

## 6. Filtrar a lista

- **Sede**, **Serviço**, **Equipe** e **Etapa** aceitam **várias opções** ao mesmo tempo. Nada marcado quer dizer "todas". O número ao lado de cada opção mostra quantas OS ela tem. Listas compridas trazem um campo **Procurar…**.
- **Falta preencher** deixa só as OS **sem valor nenhum**, nem orçado nem realizado.
- **Mostrar encerradas** traz de volta as OS concluídas e canceladas. Filtrar uma etapa final (como **Concluída**) também mostra as encerradas.
- **Limpar** tira todos os filtros e a busca de uma vez.

![(1) O menu Sede aberto, com DL e PQL3 marcadas. O número ao lado de cada sede é quantas OS ela tem. (2) Falta preencher ligado.](img/guia-financeiro/6-filtro-de-sede-aberto.png)

> **Os filtros ficam guardados.** Na próxima visita, a lista abre como você deixou, inclusive com **Falta preencher** e **Mostrar encerradas** ligados. Eles ficam guardados **neste navegador e para você**. Em outro computador, você começa sem filtro. A busca não fica guardada.
>
> No celular, os filtros ficam atrás do botão **Filtros**.

## Como ler a tela

**No alto:** quantas OS estão na lista ("todas as sedes" para o Admin; "só as sedes do seu território" para o Gestor) e o total.

**Os quatro números de cima** contam só as OS que estão na lista agora:

| Quadro | O que quer dizer |
|---|---|
| **Sem valor registrado** | Quantas OS da lista ainda não têm nada. É por aqui que se começa. |
| **Orçado** | A soma dos orçados, "em N OS com orçado". |
| **Realizado** | A soma dos realizados, "em N OS com realizado". |
| **Diferença comparável** | Quanto o realizado ficou **acima** (em vermelho) ou **abaixo** do orçado, sem sinal de menos: "R$ 1.200,00 abaixo do orçado". Conta **só as OS concluídas que têm os dois** e diz em quantas, **mesmo as que a lista esconde** (quando "Mostrar encerradas" está desligado, o quadro avisa: "inclui concluídas fora da lista"). As em andamento com os dois valores ficam fora da conta, porque o realizado delas ainda vai crescer; o quadro avisa quantas: "(+ 3 em andamento, fora da conta)". |

> Não subtraia o quadro **Orçado** do **Realizado**: cada um soma um grupo diferente de OS. Para comparar, use a **Diferença comparável**.
>
> Os filtros e a busca valem também para a Diferença comparável; só a regra "encerradas fora da lista" não vale para ela. Por isso ela pode contar OS que **Orçado** e **Realizado** não contam.

**Em cada linha:**

- **Orçado:** o valor. Ao lado podem aparecer "N linhas" (itens lançados) e um clipe (tem proposta anexada).
- **Realizado:** o valor. Ao lado podem aparecer "N NF" (quantas notas), **"N sem arquivo"** em vermelho (nota sem PDF) e **"sem NF"** em vermelho (valor antigo, digitado sem nota).
- **Diferença:**
  - **+R$ 350,00 (+7%) em vermelho:** gastou **acima** do orçado.
  - **−R$ 200,00 (−9%) na cor normal:** gastou abaixo. Gastar menos não é alerta.
  - **"falta o orçado"** ou **"falta o realizado"**: ainda não dá para comparar.
  - Orçado zero e realizado com valor: aparece só a diferença em reais, sem porcentagem.

![(1) Gastou acima do orçado: vermelho. (2) Gastou abaixo: cor normal.](img/guia-financeiro/7-diferenca-acima-e-abaixo.png)

> **Em branco não é zero.** O traço (—) quer dizer "ninguém preencheu". **R$ 0,00** quer dizer "custou zero". A tela conta os dois de jeitos diferentes.

## Deu errado, e agora?

| O que aparece | O que houve | O que fazer |
|---|---|---|
| "Falta dado em nota preenchida. Nota 1: falta valor e data do pagamento." | Uma nota foi começada sem valor ou sem data. Os campos que faltam ficam em vermelho. | Preencha o que está vermelho, ou apague a nota na lixeira. Depois clique em **Salvar**. |
| "Não salvou. O valor da OS-XXXX não foi gravado. Verifique a conexão e tente de novo…" | Caiu a internet ou o servidor não respondeu. | A janela **não fecha** e o que você digitou continua lá. Confira a conexão e clique em **Salvar** de novo. |
| "“arquivo.xlsx” não é PDF nem foto." | O arquivo não é PDF nem imagem. | Salve a nota como PDF ou tire uma foto dela. |
| "Solte um arquivo por vez: cada nota fiscal tem o seu." | Você arrastou dois ou mais arquivos juntos. | Arraste um de cada vez. |
| "Solte o PDF da nota sobre a linha da OS." | Você soltou o arquivo fora de uma linha. | Solte em cima da linha da OS certa. |
| "Não anexou…" ou "Não foi possível anexar…" | O arquivo não subiu (veja a frase depois dos dois-pontos). | Arquivo grande demais: reduza o PDF ou fotografe a nota (as fotos são reduzidas sozinhas). "Não corresponde ao tipo": o PDF está corrompido ou renomeado; gere de novo. "Muitos anexos em pouco tempo": espere alguns minutos. "Falha ao enviar": em geral a conexão caiu; anexe de novo. |
| **Cancelar**, o X e o Esc não fazem nada | Tem arquivo subindo ("Enviando…") ou a tela está salvando ("Salvando…"). | Espere terminar. Fechar no meio perderia o arquivo. |
| "O Financeiro não carregou." | A lista não veio. Nada foi alterado. | Clique em **Tentar de novo**. |
| "O Financeiro é do Admin e do Gestor." | Você entrou com o perfil Usuario. | Peça ao Admin, se precisar mesmo de acesso. |

> **Cancelar e Esc jogam fora o que foi digitado, sem perguntar.** Só o **Salvar** (ou **Salvar e próxima**) grava.
>
> PDF de nota escaneada costuma ser grande. Acima de uns 4 MB ele pode não subir: prefira a foto da nota, que o sistema reduz sozinho.

## Atalhos de teclado (no computador)

| Tecla | Na lista | Dentro da janela |
|---|---|---|
| **Ctrl K** | vai para a busca | — |
| **↑ / ↓** (ou **J / K**) | sobe / desce uma OS | — |
| **Enter** | abre o **Orçado** da OS marcada | **Salvar**, quando o cursor está num campo |
| **Tab** | da OS marcada, passa para o **Realizado**; depois **Enter** abre o Realizado | anda entre os campos |
| **Esc** | sai da busca (aí as setas e o J/K voltam a andar na lista) | fecha a janela **sem salvar** |

O rodapé da tela sempre mostra os atalhos principais.

![O rodapé da tela, com os atalhos.](img/guia-financeiro/8-rodape-de-atalhos.png)

## Perguntas frequentes

**Lancei o valor na OS errada. Como desfaço?**
Abra a OS errada. No orçado, apague as linhas na lixeira e limpe o **Valor orçado**. No realizado, use a lixeira **Remover a nota**. Clique em **Salvar**. Depois lance na OS certa. Se havia arquivo, **anexe de novo** na OS certa: ele não passa de uma OS para outra.

**Onde vejo o PDF da nota que anexei?**
Na janela do Realizado aparece o **nome** do arquivo de cada nota, e o arquivo fica guardado no sistema como comprovante. Abrir o arquivo pela tela ainda não é possível.

**Por que a OS não aparece na lista?**
Confira nesta ordem: (a) ela está **encerrada**? Ligue **Mostrar encerradas** ou busque pelo número. (b) Ficou algum filtro **guardado** da última visita, como **Falta preencher** ou uma sede? Clique em **Limpar**. (c) Você é Gestor e a OS é de uma sede **fora do seu território**? A busca pelo número avisa: "Ou ela não existe, ou é de uma sede fora do seu território."

**Salvei e a OS sumiu da lista.**
Provavelmente **Falta preencher** estava ligado. A OS ganhou valor e saiu do filtro. Ela não foi apagada.

**O campo "Valor orçado" sumiu.**
Alguma linha de **Materiais e serviços** tem valor. Aí o total é a soma das linhas. Para voltar a digitar um total, apague as linhas.

**Paguei, mas ainda não tenho a nota. Lanço agora?**
Pode. Preencha **Valor** e **Data do pagamento** e salve. A linha vai mostrar **"1 sem arquivo"** em vermelho até você abrir de novo e clicar em **Anexar a nota**.

**Como digito o valor?**
Do jeito brasileiro: `1250,00` ou `1.250,00`. Letras e "R$" são ignorados.

**Meus filtros sumiram.**
Eles ficam guardados no **navegador**. Em outro computador, em outro navegador ou numa janela anônima, você começa sem filtro.
