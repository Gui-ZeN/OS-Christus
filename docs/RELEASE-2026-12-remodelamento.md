# Go/no-go — deploy do remodelamento (dez/2026)

Candidato: `main` @ `7cfedd6` — **51 commits** à frente do publicado (`origin/main` @ `20bab95`, 04/12).
Preparado em 17/12/2026 pelo Chefe. Quem decide e publica: o dono. Nada aqui foi executado em produção.

> **Veredito: NO-GO até fechar os 6 itens "antes" da seção 3. Depois deles, GO** — com o plano da
> seção 4, a fumaça da seção 5 e os gatilhos de volta da seção 6 combinados antes.

Legenda: ✔ com evidência · ✘ falhou · ⚪ não verificado (diz o porquê) · 👤 só o dono faz.

---

## 1. O que vai junto (blast radius = 100% dos usuários, de uma vez)

É um deploy em bloco: Fase 0, F2 (ações no servidor, e-mail pela fila) e F3.0–F3.12 (todas as telas novas,
virada). Não há feature flag: a Vercel publica tudo para todos.

- **Telas**: Início (entrada de Admin/Gestor), Gestão, Triagem, Terceiros, Catálogo, Configurações, Financeiro,
  Indicadores, Minhas solicitações; saem Caixa, Gestão antiga, Hoje, barra lateral, sino.
- **Servidor**: ações `trocar-etapa`, `escrever`, `aceitar`, `corrigir-local`; e-mail ao solicitante e de
  nova OS pela fila (`emailOutbox` + `waitUntil`); PATCH de campos aposentados responde 409; regra de
  território "por região" (`regioesInteiras`); BN compartilhada; código de sede repetido → 409; código de
  primeiro acesso; contenção do relay do formulário público.
- **Regras do Firestore**: +1 bloco `codigosDeAcesso` (`allow read, write: if false`) — só documenta o que o
  fallback já fecha. Storage, índices e `vercel.json`: sem mudança.
- **Dependência nova**: `@vercel/functions` (para o `waitUntil`).
- **Modelo de dados**: campos novos opcionais (`regioesInteiras`, `ambientes`/`andar`, `siteCodes/c_<código>`,
  `codigosDeAcesso`, itens novos na `emailOutbox`). Nada é migrado à força.

## 2. Evidências automáticas

| Item | Estado | Evidência |
|---|---|---|
| Tipos (`tsc --noEmit`) | ✔ | 0 erros na versão final (17/12) |
| Build (`vite build`) | ✔ | ok; CSS 107 → ~85 KB depois de apagar as telas velhas |
| Unitários (`vitest`) | ✔ | 143 arquivos, 2489 testes, 0 falhas |
| E2E completo (33 specs, emulador) | ✔ | 266 passaram + 1 login lento (`financeiro`) que passou rodando sozinho (19/19); 1 pulado (prints) |
| Integração do servidor (cadeia `test:integration`, 52 arquivos) | ✔ com 1 ressalva | 51 arquivos verdes (mais de 1.600 verificações). Dois testes estavam desatualizados pelas fatias F3 e foram corrigidos sem mexer no servidor nem afrouxar asserção: `codigo-de-acesso` (usava sedes que não existem; a F3.8 recusa — e o caso Q1 passou a provar de fato o 409) e `papel-diretor-aposentado` A4 (aceitava pelo PATCH; desde a F3.5 é a ação `aceitar`). **Ressalva:** `territorio-por-regiao` dá 119/119 sozinho e 118/119 no fim da cadeia: na corrida de dois Gestores criando o mesmo código, só uma sede grava (o que importa), mas quem perde recebe 400 com a mensagem crua do gRPC em vez de 409 — provável peculiaridade do emulador (INVALID_ARGUMENT no lugar de ABORTED). Não bloqueia; melhoria pequena em `api/catalog.js` depois do deploy |
| Acessibilidade (axe nas telas novas) | ✔ | `acessibilidade.e2e`: nenhuma violação crítica ou séria; `foco-visivel`, `alvo-de-clique`, `largura-da-tela` verdes |
| Revisão de segurança | ✔ | `seguranca` LIBERA (F3.12; fatias anteriores, cada uma com o seu parecer no devlog) |
| Auditoria de QA | ✔ | `auditor` APROVADO COM RESSALVAS (fechadas) |
| CI no GitHub | ⚪ | só roda depois do push; a 1ª rodada completa (integração + E2E) desde set/2026 acontece aí |
| `npm audit` (produção) | ⚪ não bloqueia | 3 críticas, 5 altas — **todas anteriores a este deploy** e fora do caminho de produção: `vite`/`launch-editor` (só servidor de desenvolvimento), `cross-spawn` (só Windows com .bat; a Vercel é Linux), `websocket-driver` e `@grpc/grpc-js` (Node, não o navegador), `re2js` (regex do Firestore cliente). Atualizar dependência na véspera do deploy é risco maior: fazer depois, com o `cyberops` |

## 3. Checagens do dono

### Antes do deploy (bloqueiam)

> **Medido pelo dono em 17/12 (produção):** itens 1–3 ✔.
> - Papéis: 34 cadastros, claims 34/34, ninguém ganha nem perde OS com a regra nova, 0 código de sede repetido fora a BN (7 cadastros com a BN, compartilhada por decisão).
> - Gmail: 2.361 rodadas em 7 dias, fora do horário em 8 de 8 dias, maior intervalo 0,1 h — o agendador está vivo sem a Caixa.
> - Hoje: 4 OS abertas com próxima ação (2 vencidas, que aparecem no Início), 2 visitas já confirmadas pelo link da sede, 0 cobrança em aberto — nada a resolver antes.

1. 👤 **Medir papéis e território** — `node scripts/infra/medir-papeis-e-claims.mjs`. Conferir: quem ganha
   ou perde acesso com a regra "por região" (ganho pela BN é esperado), OS com sede × região inconsistentes,
   marcas que não casam, tipo errado e **códigos de sede repetidos fora a BN — corrigir antes** (o servidor
   novo recusa código repetido).
2. 👤 **Sincronização do Gmail sem a Caixa** — `node scripts/infra/medir-uso-da-caixa.mjs 7`, seção de
   sincronização: rodadas fora do horário em 7 de 7 dias e maior intervalo ≤ ~15 min. Sem a Caixa aberta,
   ninguém mais dispara o sync pelo navegador; só o agendador externo e o `ciclo-operacional.yml`.
3. 👤 **Visitas em aberto** — `node scripts/infra/medir-uso-da-hoje.mjs 60`. Compromisso de visita aberto
   que dependa da equipe (sede sem resposta, falta sem desfecho) **precisa ser resolvido na Hoje antes**:
   depois do deploy não há tela para isso.
4. ✔ (dono, 17/12) **Regras do Firestore** — `npx firebase-tools deploy --only firestore:rules --project os-christus`
   (sem `--yes`). Pode ir antes do código: o bloco novo só fecha o que já estava fechado.
5. ✔ **`APP_BASE_URL`** — dispensável: a URL pública é `https://serv3.vercel.app`, que já é o valor padrão do código (`api/_lib/linkDeAvaliacao.js`, `passwordAccess.js`). Só precisa ser configurada se o endereço mudar (domínio próprio).
6. 👤 **Janela**: dia útil, de manhã, com você disponível por 2 h depois. **Não na sexta à tarde.** Semana
   de festas = menos gente usando (menos risco, mas também menos olhos para notar defeito).

### Antes, mas não bloqueiam (risco já aceito por você)

- Chave da service account do Firebase e `CRON_SECRET` comprometidos, ainda ativos (adiado "até estabilizar").
- DMARC do domínio em `p=none` (pedir ao TI).
- Link nativo de reset do Firebase (F15) e pasta Enviados (48 h): aceitos.
- Material de usuário desatualizado: `docs/Manual_Solicitante_Usuario_Serv3.pdf`, `Guia_Treinamento_Serv3.pdf`
  e `guia-treinamento-operacional-serv3.md` descrevem telas que saem (o guia ainda fala em 13 etapas; o
  sistema tem 6). Os quadros de Novidades e `docs/onde-esta-cada-coisa.md` cobrem a transição.

## 4. Plano de deploy

1. Fechar os 6 itens "antes" (seção 3).
2. `git push origin main` → a Vercel gera o **preview**; o CI do GitHub roda integração + E2E.
3. **Fumaça no preview** (seção 5), com o CI verde. Se o preview usa o Firestore de produção, a fumaça é
   **só leitura + uma OS de teste** apagada no fim.
4. Promover para produção.
5. **Fumaça em produção** nos primeiros 15 min (seção 5, itens 1–6).
6. Acompanhar 2 h (seção 7) e anotar a hora do deploy (para comparar as leituras).

## 5. Fumaça (≈ 10 min, à mão; dados de teste)

1. Abrir o site deslogado: página de login sem erro no console.
2. **Admin** entra → cai no **Início**; números aparecem; um clique leva à Gestão filtrada.
3. **Gestão**: abrir uma OS, ver a linha do tempo, trocar etapa de uma OS de teste (com motivo), escrever
   uma nota interna.
4. **Link antigo**: `?view=inbox&ticketId=<OS de teste>` abre a Gestão com essa OS (favoritos e e-mails velhos).
5. **Usuario** entra → cai em **Minhas solicitações**; abrir uma OS dele (com a chave) e uma do colega (só leitura).
6. **Formulário público** (deslogado): criar uma OS de teste → em até 1 min o item da `emailOutbox` vira
   `sent` (prova do `waitUntil`, pendente desde a F2.2b-2) e o e-mail de confirmação chega.
7. **Gestor**: vê só o território dele; Configurações mostra só Território; "Nova OS" só lista as sedes dele.
8. Triagem: o número do menu aparece ao entrar.

## 6. Gatilhos de volta (decididos antes — sem debate na hora)

**Como voltar**: Vercel → Deployments → o deploy anterior (`20bab95`) → **Instant Rollback** (≈ 1 min).
O servidor antigo lê os dados novos? Os campos novos são opcionais e o modelo é o mesmo — mas **isso não
foi ensaiado** (⚪). Itens da `emailOutbox` criados pela versão nova podem ficar sem worker que os entenda; a
regra nova do Firestore não precisa voltar.

Voltar **se, nos primeiros 60 min**:
- login de Admin, Gestor ou Usuario falha para alguém que entrava antes;
- uma tela abre em branco ou com erro para um papel;
- alguém vê OS fora do território dele (ou deixa de ver as próprias) — **segurança, volta na hora**;
- troca de etapa ou nota não grava;
- o formulário público não cria OS.

Não é motivo para voltar (corrigir para frente): texto, alinhamento, número do Início divergente de
uma placa, quadro de Novidades aparecendo onde não devia.

## 7. Depois do deploy

**0–15 min**: fumaça (seção 5, 1–6); Vercel → Logs sem 5xx novos.
**15 min–2 h**:
- **Leituras do Firestore** (Firebase → Firestore → Uso): a curva por hora não pode apontar para
  > 50 mil no dia (cota do Spark; passou, o Firestore recusa leituras até ~4–5 h). A madrugada é só o ciclo;
  o dia é aba aberta. Os cortes da F3.12 miram 35–50 mil no cenário normal — **é estimativa, não medição**.
- `emailOutbox`: itens novos viram `sent`; nada novo em `failed`/dead-letter.
- E-mails chegando entram (Triagem ou OS) no ritmo de antes.
**24–48 h**:
- `node scripts/infra/medir-uso-da-caixa.mjs 2`: maior intervalo do sync em horário de trabalho ≤ 15 min,
  agora sem a Caixa tapando buracos.
- TTL de `inboundDropped` ativo? e TTL em `codigosDeAcesso.expiraEm` (console do Google Cloud; a
  coleção só existe depois do 1º código).
- As duas curas do recebimento (ensaio → `--aplicar` → ensaio com 0 OS).
- `girar-links-da-validacao` (ensaio → aplicar).

## 8. Backlog de depois (não bloqueia)

- `gmail-sync` aceita Gestor (sobra da Caixa) → só Admin (`seguranca` R2).
- Coleção `notifications` só recebe escrita; avisos de dead-letter/bounce sem tela para o Gestor (R4).
- Delta com lápide no lugar da reconciliação; cache da autenticação; Usuario sem ler a coleção inteira
  (cortes F/G/H, com `seguranca`).
- F4 "campos mínimos e origem" (documento do diretor).
- `npm audit fix` sem major, com o `cyberops`.
- Atualizar o manual do solicitante e o guia de treinamento.
