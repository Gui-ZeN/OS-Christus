import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useApp } from '../context/AppContext';
import { uploadMessageAttachment } from '../services/ticketStorage';
import { entregarEmailAgora } from '../services/ticketsApi';
import type { Ticket, TicketAttachment } from '../types';
import { mensagemDeErro } from '../utils/errorMessage';
import {
  anexosPassamDoTeto,
  avisoDoEmail,
  comCopiasSalvas,
  comFalhaDoEnvio,
  comRetorno,
  copiasNaTela,
  criarGuardaDeRascunhos,
  depoisDeGravar,
  depoisDeGravarCopias,
  destinatariosDe,
  entregarOEmail,
  escreverDepoisDasCopias,
  falhaDeOutraOs,
  mexerNasCopias,
  modosPara,
  modoValido,
  montarEscrita,
  mudarRascunho,
  planoDoRascunho,
  rascunhoDe,
  retornoDe,
  type GuardaDeRascunhos,
  type ModoDoCompositor,
  type PlanoDasCopias,
  type Rascunho,
} from './compositorDaOs';
import { textoPassaDoTeto, useEscrever } from './useEscrever';

const SEM_MUDANCA_NAS_COPIAS: PlanoDasCopias = { gravar: null, erro: null };

/**
 * ESCREVER NA OS — nota interna ou resposta ao solicitante — o MESMO caminho para a
 * conversa da Gestão antiga (`ConversaModal`) e para o painel da Gestão nova.
 *
 * ⚠️ UM CAMINHO SÓ. O envio nasceu dentro do `ConversaModal`, que proíbe um segundo
 * jeito de mandar e-mail; quando a Gestão nova precisou do compositor, ele saiu para cá
 * em vez de ser copiado. A ordem é a do modal: anexos sobem, as cópias mexidas gravam
 * (só na resposta ao solicitante, F3.3), a ação `escrever` grava (e, na resposta ao
 * solicitante, enfileira o e-mail na mesma gravação), e só então `entregarOEmail` pede a
 * entrega daquele item — o mesmo caminho da Caixa.
 *
 * `guarda`: onde os rascunhos ficam. Sem ela, cada chamada tem a sua (o modal, que
 * mostra uma OS só). A Gestão nova passa a dela para o rascunho sobreviver ao painel
 * fechado.
 *
 * `voltarParaInterna`: depois de gravar, o modo volta à nota interna (o compositor da
 * Gestão nova, F3.3). O modal antigo não passa, e o modo fica.
 */
export function useCompositorDaOs(
  ticket: Ticket | null,
  guarda?: GuardaDeRascunhos,
  { voltarParaInterna = false }: { voltarParaInterna?: boolean } = {}
) {
  const { currentUser, updateTicket } = useApp();
  const [propria] = useState(criarGuardaDeRascunhos);
  const g = guarda ?? propria;
  const estado = useSyncExternalStore(g.ouvir, g.ler);
  // A chave da tentativa mora na guarda, junto do rascunho: o reenvio depois de J/K ou
  // do painel fechado é o MESMO pedido para o servidor, e não uma segunda entrada.
  const escrever = useEscrever(g.chaves);

  const osId = ticket?.id ?? '';
  const modos = modosPara(currentUser?.role);
  const rascunho = rascunhoDe(estado, osId);
  const modo = modoValido(rascunho.modo, modos);
  const tetoEstourado = textoPassaDoTeto(rascunho.texto.trim());
  const enviando = Boolean(osId) && estado.enviandoDe === osId;
  /** Outra OS com mensagem no ar: esta espera a vez (o botão diz de quem é a vez). */
  const ocupadoCom = estado.enviandoDe && estado.enviandoDe !== osId ? estado.enviandoDe : null;
  const copiasDaOs = ticket?.requesterCcEmails;

  /*
   * A OS QUE A TELA MOSTRA, lida na hora da falha (F3.3): o envio da A que falha com a
   * pessoa já na B marca a falha para a B mostrar. Painel fechado = nenhuma OS na tela.
   */
  const osNaTela = useRef<string | null>(null);
  useEffect(() => {
    osNaTela.current = osId || null;
    return () => {
      osNaTela.current = null;
    };
  }, [osId]);
  // Voltou à OS da falha: ali o erro aparece no lugar de sempre, e o aviso das outras sai.
  useEffect(() => {
    if (osId && estado.falhaForaDaTela === osId) g.mudar(e => ({ ...e, falhaForaDaTela: null }));
  }, [g, osId, estado.falhaForaDaTela]);

  // A mudança lê o rascunho da guarda, e não o do render: dois anexos escolhidos antes
  // de a tela redesenhar não se atropelam.
  const mudar = (mudanca: (atual: Rascunho) => Partial<Rascunho>) => {
    if (osId) g.mudar(e => mudarRascunho(e, osId, mudanca(rascunhoDe(e, osId))));
  };

  const enviar = async () => {
    if (!ticket) return;
    // ⚠️ TUDO DAQUI PARA BAIXO É DA OS DE ONDE O ENVIO SAIU. A pessoa pode trocar de OS
    // (J/K) com a mensagem no ar: o resultado, a limpeza e o aviso vão para `id`, e
    // nunca para a OS que a tela mostra quando a resposta chega.
    const id = ticket.id;
    const enviado = rascunhoDe(g.ler(), id);
    const modoDoEnvio = modoValido(enviado.modo, modos);
    const mensagem = enviado.texto.trim();
    // Só anexo, sem texto, também vai (F3.3): o servidor aceita e escreve a frase dele.
    // Lido da guarda, e não do render: o clique duplo chega antes de a tela redesenhar.
    if ((!mensagem && enviado.arquivos.length === 0) || g.ler().enviandoDe || textoPassaDoTeto(mensagem)) return;
    const avisar = (retorno: { aviso?: string; erro?: string }) => g.mudar(e => comRetorno(e, id, retorno));
    const falhar = (erro: string) => g.mudar(e => comFalhaDoEnvio(e, id, erro, osNaTela.current));
    const anexosDemais = anexosPassamDoTeto(enviado.arquivos.length);
    if (anexosDemais) {
      avisar({ erro: anexosDemais });
      return;
    }
    // As cópias são da OS e só contam na resposta ao solicitante. O teto é conferido aqui,
    // ANTES de subir anexo: depois, a recusa deixaria os arquivos órfãos no Storage.
    // A mexida vai sobre as cópias da OS de AGORA (`ticket` é a OS viva do contexto): a cópia
    // que outra pessoa tirou nesse meio-tempo não volta (ressalva R1, F3.3).
    const plano = modoDoEnvio === 'solicitante' ? planoDoRascunho(enviado, ticket.requesterCcEmails) : SEM_MUDANCA_NAS_COPIAS;
    if (plano.erro) {
      avisar({ erro: `${plano.erro} Seu texto foi mantido.` });
      return;
    }
    g.mudar(e => comRetorno({ ...e, enviandoDe: id }, id, {}));
    try {
      // Anexos SOBEM antes de gravar: se a subida falhar, nada foi registrado e a
      // pessoa tenta de novo com o texto na mão. Gravar primeiro deixaria a entrada
      // no histórico prometendo um anexo que não existe.
      let anexos: TicketAttachment[] = [];
      if (enviado.arquivos.length > 0) {
        try {
          anexos = await Promise.all(
            enviado.arquivos.map(arquivo => uploadMessageAttachment(id, modoDoEnvio === 'interna' ? 'internal' : 'public', arquivo))
          );
        } catch (e) {
          falhar(mensagemDeErro(e, 'Falha ao subir o anexo. Nada foi registrado — tente de novo.'));
          return;
        }
      }

      // Grava PRIMEIRO, envia depois: mensagem que saiu por e-mail e não ficou na OS
      // é pior que mensagem não enviada — ninguém sabe que ela existe. O servidor monta
      // a entrada (tipo, visibilidade, remetente) e acrescenta os anexos à OS. As cópias
      // mexidas vão antes dela (a mesma ordem da Caixa: `escreverDepoisDasCopias`).
      const passo = await escreverDepoisDasCopias(
        plano,
        copias => updateTicket(id, { requesterCcEmails: copias }),
        () => escrever(id, montarEscrita(modoDoEnvio, mensagem, anexos))
      );
      if ('erroDasCopias' in passo) {
        falhar(`${passo.erroDasCopias} Seu texto foi mantido.`);
        return;
      }
      const { resultado, copiasGravadas } = passo;
      // Resposta ao solicitante que chegou aqui = a mexida está na OS (gravada agora, ou já
      // estava lá): sai do rascunho. ⚠️ Na nota interna as cópias nem foram ao servidor: ficam.
      const mexida = modoDoEnvio === 'solicitante' ? enviado.copias : null;
      if (mexida) g.mudar(e => depoisDeGravarCopias(e, id, mexida));
      if (resultado.ok === false) {
        const motivo = resultado.incerto ? resultado.mensagem : `A mensagem não foi registrada: ${resultado.mensagem}`;
        falhar(`${comCopiasSalvas(motivo.trim(), copiasGravadas)} Seu texto foi mantido.`);
        return;
      }
      g.mudar(e => depoisDeGravar(e, id, enviado, voltarParaInterna));

      // Nota interna NÃO manda e-mail — é o ponto dela. Sair daqui antes de chamar o
      // serviço de envio é o que garante isso, em vez de depender de um parâmetro.
      if (modoDoEnvio === 'interna') {
        avisar({ aviso: 'Nota interna registrada. Ninguém foi notificado.' });
        return;
      }

      // O e-mail já está na fila do servidor, com destinatário e cópias lidos na gravação:
      // daqui só sai o pedido de entregar aquele item agora.
      avisar({ aviso: avisoDoEmail(await entregarOEmail(id, resultado.email, entregarEmailAgora)) });
    } catch (e) {
      falhar(mensagemDeErro(e, 'Falha ao enviar a mensagem.'));
    } finally {
      g.mudar(e => (e.enviandoDe === id ? { ...e, enviandoDe: null } : e));
    }
  };

  const retorno = retornoDe(estado, osId);
  return {
    texto: rascunho.texto,
    modo,
    modos,
    arquivos: rascunho.arquivos,
    destinatarios: destinatariosDe(ticket),
    /** As cópias desta OS como a tela mostra: as mexidas no rascunho, ou as da OS. */
    copias: copiasNaTela(rascunho, copiasDaOs),
    enviando,
    ocupadoCom,
    aviso: retorno.aviso,
    erro: retorno.erro,
    /** O envio de OUTRA OS que falhou com a pessoa aqui: `{ osId, erro }` ou `null`. */
    falhaDeOutra: osId ? falhaDeOutraOs(estado, osId) : null,
    dispensarFalhaDeOutra: () => g.mudar(e => ({ ...e, falhaForaDaTela: null })),
    /** "O texto tem 5.230 caracteres; o limite é 5.000…" — ou `null` se cabe. */
    tetoEstourado,
    podeEnviar: (Boolean(rascunho.texto.trim()) || rascunho.arquivos.length > 0) && !enviando && !ocupadoCom && !tetoEstourado,
    setTexto: (texto: string) => mudar(() => ({ texto })),
    setModo: (novo: ModoDoCompositor) => mudar(() => ({ modo: novo })),
    anexar: (novos: File[]) => mudar(atual => ({ arquivos: [...atual.arquivos, ...novos] })),
    tirarAnexo: (indice: number) => mudar(atual => ({ arquivos: atual.arquivos.filter((_, i) => i !== indice) })),
    adicionarCopias: (emails: string[]) => mudar(atual => mexerNasCopias(atual, copiasDaOs, lista => [...lista, ...emails])),
    tirarCopia: (email: string) => mudar(atual => mexerNasCopias(atual, copiasDaOs, lista => lista.filter(item => item !== email))),
    /** Apaga o aviso e o erro desta OS (o "Aguardo retorno" do modal começa do zero). */
    limparRetorno: () => {
      if (osId) g.mudar(e => comRetorno(e, osId, {}));
    },
    enviar,
  };
}
