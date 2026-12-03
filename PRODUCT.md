# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary: poucos gestores de manutenção, uso intenso.** Duas a seis pessoas que passam boa parte do dia no sistema operando as ordens de serviço (OS) de manutenção predial do Grupo Christus: localizar a OS, trocar a etapa, responder ao solicitante, atribuir responsável, registrar orçado e realizado. Trabalham em desktop. Conhecem o sistema a fundo; o que custa a eles é tempo e cliques repetidos dezenas de vezes por dia.
- **Diretor:** consulta e acompanha as OS do seu território; manda mensagem à Diretoria. Não edita a operação.
- **Admin:** configura catálogo, usuários, integrações; audita.
- **Usuario (unidade):** vê as próprias solicitações e os Indicadores.
- **Solicitante:** pessoa de uma unidade que pede manutenção. Quase nunca entra no sistema: abre a OS por e-mail, conversa pelo e-mail e acompanha por um link público sem login.

## Product Purpose

O Serv3 gerencia as ordens de serviço de manutenção predial do Grupo Christus (Fortaleza/CE), que tem duas operações de natureza diferente: a faculdade e o colégio. São cerca de 210 OS abertas ao mesmo tempo, distribuídas por regiões e sedes.

O sistema existe para que poucos gestores consigam conduzir centenas de OS sem perder nenhuma: saber o que está em cada etapa, o que está parado, quem é o responsável, o que o solicitante ouviu por último e quanto custou.

Sucesso, nas palavras do dono, para o redesenho de dezembro de 2026: **achar a OS rápido, menos cliques por ação, tela menos poluída** — mantendo tudo o que o sistema já faz.

## Positioning

**O solicitante não precisa aprender um sistema.** Ele manda e-mail como sempre mandou; o Serv3 identifica a sede pelo assunto (com apelidos), cria a OS, responde na mesma conversa e mantém a corrente de e-mail encadeada. A conversa É o histórico da OS. O acompanhamento é um link público por token, sem login, que não expõe dado financeiro nem nota interna. Um sistema de chamados comum obriga o solicitante a usar um portal; o Serv3 entra na conversa que já existe.

## Operating Context

- Entrada de OS: e-mail (inbound do Gmail, a maior parte) e formulário público na web.
- Ciclo da OS em seis etapas operacionais: Nova → Em análise → Orçamento → Contratação/Aguardando execução → Em execução → Concluída (ou Cancelada), com marcos datados de cada etapa.
- A tela central de trabalho é a **Gestão**: lista filtrável das OS do território, com etapa, dias parada, responsável, sede, classificação e atalhos (travadas, suspensas, água/goteira). A **Caixa de Entrada** sai como tela no redesenho; suas capacidades (conversa, triagem, propriedades da OS) vão para um detalhe único da OS aberto pela Gestão.
- Telas usadas de verdade hoje: **Gestão, Financeiro, Indicadores**. As demais (Hoje, Configurações, Auditoria, Saúde do E-mail) são de uso ocasional ou administrativo.
- Avisos ao solicitante saem por e-mail a cada troca de etapa relevante (no máximo um por OS a cada 30 min); o encerramento leva o link de avaliação.
- Escopo territorial: cada perfil vê só suas sedes/regiões, aplicado no servidor.
- Idioma pt-BR; fuso America/Fortaleza.

## Capabilities and Constraints

- Funcionalidades confirmadas: abertura por e-mail e formulário; triagem (aceitar com equipe e urgência, ou recusar); troca de etapa com data informada e motivo; responsável e próxima ação; conversa com o solicitante, nota interna e mensagem à Diretoria, com anexos, CC e @menção; orçado e realizado por OS; recorrência por local; aviso de chuva para pontos de goteira; PDF da lista; acompanhamento público, confirmação de visita e avaliação do serviço por link; auditoria; Saúde do E-mail.
- O redesenho mantém o comportamento; muda a experiência, o visual e a manutenibilidade do front. O motor (`api/_lib`) não é reescrito; stack mantida (React + Vite + Firebase + Vercel + Gmail).
- **Desktop primeiro.** Ninguém opera em campo pelo celular; funcionar bem no celular, sem otimizar para ele. As páginas públicas (acompanhamento, avaliação, formulário) são as exceções que o solicitante abre no celular.
- Terminologia que a operação usa: OS, etapa, sede, região, faculdade/colégio, solicitante, responsável, próxima ação, goteira/água, orçado/realizado, encerrar/reabrir.
- Fora do escopo do redesenho: a Agenda Operacional (planejado × realizado por data), que é projeto separado.

## Brand Commitments

- Nome **Serv3**, apresentado como "Serv3, Grupo Christus".
- **Logo (aprovado pelo dono em 02/12/2026, substitui o logo dourado):** "SERV" em Barlow Condensed ExtraBold + o **3 numa placa de sinalização amarela** (borda simples, cantos de placa). No código é texto e CSS, o componente `src/components/sv/Marca.tsx`; o símbolo sozinho (a placa com o 3) é `public/serv3-placa.svg`, também o favicon. Não vai sobre fundo amarelo.
- Fora o nome, a identidade visual é livre para o redesenho (decisão do dono, 02/12/2026). Não há manual de marca do Grupo Christus a seguir.

## Evidence on Hand

- Sistema em produção com ~210 OS abertas e o histórico desde 2026; dados reais só no Firestore de produção, não no repositório.
- Seed de desenvolvimento com OS, sedes e usuários fictícios: `scripts/dev/seed-emulator.mjs` e `scripts/dev/lifecycle-fixtures.mjs`.
- Não há depoimentos, métricas de uso por tela nem pesquisa com usuários registrados; não inventar.

## Product Principles

1. **O gestor é o usuário de poder.** Densidade e velocidade valem mais que explicação: a tela serve a quem a usa o dia todo, não a quem a vê pela primeira vez.
2. **A OS certa em segundos.** Encontrar, filtrar e abrir uma OS é a ação mais frequente; nada pode ficar entre o gestor e ela.
3. **Agir sem sair do lugar.** Trocar etapa, responder e atribuir acontecem onde a OS já está à vista, com o mínimo de passos.
4. **O sistema registra, não cobra.** Mostra constatações (parada há X dias, sem responsável), não broncas nem metas inventadas.
5. **O solicitante continua no e-mail.** Nenhuma mudança pode exigir que quem pede manutenção aprenda o sistema.

## Accessibility & Inclusion

WCAG 2.2 AA, já exigido por testes E2E do projeto: contraste medido por tema, foco visível em toda tela, alvo de clique de no mínimo 24 px, varredura axe nas telas do Admin e na porta pública, e nada inalcançável em nenhuma largura de tela.
