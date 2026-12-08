import { useState, useSyncExternalStore } from 'react';
import { useApp } from '../context/AppContext';
import { notifyTicketPublicReply } from '../services/ticketEmail';
import { uploadMessageAttachment } from '../services/ticketStorage';
import type { Ticket, TicketAttachment } from '../types';
import { mensagemDeErro } from '../utils/errorMessage';
import {
  anexosPassamDoTeto,
  avisoDoEmail,
  comRetorno,
  criarGuardaDeRascunhos,
  depoisDeGravar,
  destinatariosDe,
  modosPara,
  modoValido,
  montarEscrita,
  mudarRascunho,
  rascunhoDe,
  retornoDe,
  type GuardaDeRascunhos,
  type ModoDoCompositor,
  type Rascunho,
} from './compositorDaOs';
import { textoPassaDoTeto, useEscrever } from './useEscrever';

/**
 * ESCREVER NA OS — nota interna ou resposta ao solicitante — o MESMO caminho para a
 * conversa da Gestão antiga (`ConversaModal`) e para o painel da Gestão nova.
 *
 * ⚠️ UM CAMINHO SÓ. O envio nasceu dentro do `ConversaModal`, que proíbe um segundo
 * jeito de mandar e-mail; quando a Gestão nova precisou do compositor, ele saiu para cá
 * em vez de ser copiado. A ordem é a do modal: anexos sobem, a ação `escrever` grava,
 * e só então `notifyTicketPublicReply` (o serviço da Caixa) manda o e-mail.
 *
 * `guarda`: onde os rascunhos ficam. Sem ela, cada chamada tem a sua (o modal, que
 * mostra uma OS só). A Gestão nova passa a dela para o rascunho sobreviver ao painel
 * fechado.
 */
export function useCompositorDaOs(ticket: Ticket | null, guarda?: GuardaDeRascunhos) {
  const { currentUser } = useApp();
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
    // Lido da guarda, e não do render: o clique duplo chega antes de a tela redesenhar.
    if (!mensagem || g.ler().enviandoDe || textoPassaDoTeto(mensagem)) return;
    const avisar = (retorno: { aviso?: string; erro?: string }) => g.mudar(e => comRetorno(e, id, retorno));
    const anexosDemais = anexosPassamDoTeto(enviado.arquivos.length);
    if (anexosDemais) {
      avisar({ erro: anexosDemais });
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
          avisar({ erro: mensagemDeErro(e, 'Falha ao subir o anexo. Nada foi registrado — tente de novo.') });
          return;
        }
      }

      // Grava PRIMEIRO, envia depois: mensagem que saiu por e-mail e não ficou na OS
      // é pior que mensagem não enviada — ninguém sabe que ela existe. O servidor monta
      // a entrada (tipo, visibilidade, remetente) e acrescenta os anexos à OS.
      const resultado = await escrever(id, montarEscrita(modoDoEnvio, mensagem, anexos));
      if (resultado.ok === false) {
        const motivo = resultado.incerto ? resultado.mensagem : `A mensagem não foi registrada: ${resultado.mensagem}`;
        avisar({ erro: `${motivo.trim()} Seu texto foi mantido.` });
        return;
      }
      g.mudar(e => depoisDeGravar(e, id, enviado));

      // Nota interna NÃO manda e-mail — é o ponto dela. Sair daqui antes de chamar o
      // serviço de envio é o que garante isso, em vez de depender de um parâmetro.
      if (modoDoEnvio === 'interna') {
        avisar({ aviso: 'Nota interna registrada. Ninguém foi notificado.' });
        return;
      }

      // A OS como o servidor a devolveu: destinatário e cópias de agora, não os de quando a tela abriu.
      const envio = await notifyTicketPublicReply(
        resultado.ticket,
        currentUser?.name || 'Gestão',
        mensagem,
        anexos,
        resultado.ticket.requesterCcEmails || []
      );
      avisar({ aviso: avisoDoEmail(envio) });
    } catch (e) {
      avisar({ erro: mensagemDeErro(e, 'Falha ao enviar a mensagem.') });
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
    enviando,
    ocupadoCom,
    aviso: retorno.aviso,
    erro: retorno.erro,
    /** "O texto tem 5.230 caracteres; o limite é 5.000…" — ou `null` se cabe. */
    tetoEstourado,
    podeEnviar: Boolean(rascunho.texto.trim()) && !enviando && !ocupadoCom && !tetoEstourado,
    setTexto: (texto: string) => mudar(() => ({ texto })),
    setModo: (novo: ModoDoCompositor) => mudar(() => ({ modo: novo })),
    anexar: (novos: File[]) => mudar(atual => ({ arquivos: [...atual.arquivos, ...novos] })),
    tirarAnexo: (indice: number) => mudar(atual => ({ arquivos: atual.arquivos.filter((_, i) => i !== indice) })),
    /** Apaga o aviso e o erro desta OS (o "Aguardo retorno" do modal começa do zero). */
    limparRetorno: () => {
      if (osId) g.mudar(e => comRetorno(e, osId, {}));
    },
    enviar,
  };
}
