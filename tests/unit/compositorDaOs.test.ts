import { describe, expect, it, vi } from 'vitest';
import { MAX_ANEXOS_DA_NOTA } from '../../api/_lib/acoesDaOs.js';
import {
  anexosPassamDoTeto,
  TETO_DE_ANEXOS,
  avisoDoEmail,
  comRetorno,
  criarGuardaDeRascunhos,
  depoisDeGravar,
  destinatariosDe,
  entregarOEmail,
  modosPara,
  modoValido,
  montarEscrita,
  mudarRascunho,
  rascunhoDe,
  retornoDe,
  semRascunhoDe,
  type EstadoDosRascunhos,
} from '../../src/hooks/compositorDaOs';
import type { TicketAttachment } from '../../src/types';

/**
 * O COMPOSITOR DA OS (F2.1c): o rascunho é de cada OS, e o que o envio limpa é o da OS
 * de onde ele saiu. A Gestão nova troca de OS com J/K no meio do texto e no meio do envio.
 */
const vazio = (): EstadoDosRascunhos => ({ rascunhos: {}, retornos: {}, enviandoDe: null });
const arquivo = (nome: string) => new File(['x'], nome);

describe('teto de anexos', () => {
  it('é o mesmo do servidor, e acima dele a tela barra antes de subir', () => {
    expect(TETO_DE_ANEXOS).toBe(MAX_ANEXOS_DA_NOTA);
    expect(anexosPassamDoTeto(TETO_DE_ANEXOS)).toBeNull();
    expect(anexosPassamDoTeto(TETO_DE_ANEXOS + 1)).toMatch(/limite é 10.*Tire 1/);
  });
});

describe('rascunho por OS', () => {
  it('cada OS tem o seu; a que nunca foi tocada começa vazia e em nota interna', () => {
    let e = mudarRascunho(vazio(), 'OS-1', { texto: 'da um' });
    e = mudarRascunho(e, 'OS-2', { texto: 'da dois', modo: 'solicitante' });
    expect(rascunhoDe(e, 'OS-1')).toEqual({ texto: 'da um', modo: 'interna', arquivos: [] });
    expect(rascunhoDe(e, 'OS-2')).toMatchObject({ texto: 'da dois', modo: 'solicitante' });
    expect(rascunhoDe(e, 'OS-3')).toEqual({ texto: '', modo: 'interna', arquivos: [] });
  });

  it('mudar uma OS não mexe no objeto da outra', () => {
    const e1 = mudarRascunho(vazio(), 'OS-1', { texto: 'a' });
    const e2 = mudarRascunho(e1, 'OS-2', { texto: 'b' });
    expect(e2.rascunhos['OS-1']).toBe(e1.rascunhos['OS-1']);
    expect(rascunhoDe(e1, 'OS-2').texto).toBe('');
  });

  it('o aviso e o erro também são da OS', () => {
    const e = comRetorno(vazio(), 'OS-1', { erro: 'falhou' });
    expect(retornoDe(e, 'OS-1')).toEqual({ aviso: '', erro: 'falhou' });
    expect(retornoDe(e, 'OS-2')).toEqual({ aviso: '', erro: '' });
    // Um retorno novo substitui o anterior inteiro: aviso de sucesso não convive com erro velho.
    expect(retornoDe(comRetorno(e, 'OS-1', { aviso: 'ok' }), 'OS-1')).toEqual({ aviso: 'ok', erro: '' });
  });
});

describe('depoisDeGravar', () => {
  it('limpa a OS de onde o envio saiu, e não a outra', () => {
    let e = mudarRascunho(vazio(), 'OS-A', { texto: 'para A', modo: 'solicitante' });
    const enviado = rascunhoDe(e, 'OS-A');
    // Com o envio no ar, a pessoa foi para a B e escreveu lá.
    e = mudarRascunho(e, 'OS-B', { texto: 'rascunho de B' });
    e = depoisDeGravar(e, 'OS-A', enviado);
    expect(rascunhoDe(e, 'OS-A').texto).toBe('');
    expect(rascunhoDe(e, 'OS-B').texto).toBe('rascunho de B');
    // O modo fica: limpar é tirar o que foi, não escolher por ela.
    expect(rascunhoDe(e, 'OS-A').modo).toBe('solicitante');
  });

  it('texto mexido durante o envio fica; anexo que foi sai, o novo fica', () => {
    const foi = arquivo('foi.pdf');
    const novo = arquivo('novo.pdf');
    let e = mudarRascunho(vazio(), 'OS-A', { texto: 'primeira versão', arquivos: [foi] });
    const enviado = rascunhoDe(e, 'OS-A');
    e = mudarRascunho(e, 'OS-A', { texto: 'primeira versão e mais', arquivos: [foi, novo] });
    e = depoisDeGravar(e, 'OS-A', enviado);
    expect(rascunhoDe(e, 'OS-A').texto).toBe('primeira versão e mais');
    expect(rascunhoDe(e, 'OS-A').arquivos).toEqual([novo]);
  });
});

describe('modos', () => {
  it('só Admin e Gestor respondem ao solicitante; a Diretoria não existe mais', () => {
    expect(modosPara('Admin')).toEqual(['interna', 'solicitante']);
    expect(modosPara('Gestor')).toEqual(['interna', 'solicitante']);
    expect(modosPara('Usuario')).toEqual(['interna']);
    expect(modosPara('Diretor')).toEqual(['interna']);
    expect(modosPara(undefined)).toEqual(['interna']);
  });

  it('o modo guardado que a pessoa não pode usar vira nota interna', () => {
    expect(modoValido('solicitante', ['interna'])).toBe('interna');
    expect(modoValido('solicitante', ['interna', 'solicitante'])).toBe('solicitante');
  });
});

describe('montarEscrita', () => {
  it('leva o modo do servidor, o texto e só caminho e nome dos anexos com caminho', () => {
    const anexos = [
      { id: '1', name: 'foto.jpg', path: 'attachments/x/foto.jpg', url: 'https://u', contentType: 'image/jpeg', size: 9 },
      { id: '2', name: 'sem-caminho.jpg', path: '', url: '' },
    ] as TicketAttachment[];
    expect(montarEscrita('solicitante', 'olá', anexos)).toEqual({
      modo: 'solicitante',
      texto: 'olá',
      anexos: [{ path: 'attachments/x/foto.jpg', name: 'foto.jpg' }],
    });
    expect(montarEscrita('interna', 'nota', [])).toEqual({ modo: 'interna', texto: 'nota', anexos: [] });
  });
});

describe('destinatários e aviso do e-mail', () => {
  it('quem abriu e as cópias, sem vazios', () => {
    expect(destinatariosDe({ requesterEmail: 'a@x', requesterCcEmails: ['', 'b@x'] })).toEqual(['a@x', 'b@x']);
    expect(destinatariosDe({ requesterEmail: '', requesterCcEmails: undefined } as never)).toEqual([]);
    expect(destinatariosDe(null)).toEqual([]);
  });

  it('o e-mail que não saiu é dito, com a mensagem já gravada, e sem mandar reenviar', () => {
    expect(avisoDoEmail('enviado')).toBe('Mensagem registrada e enviada.');
    expect(avisoDoEmail('na-fila')).toBe('Mensagem registrada. O e-mail não saiu agora; o sistema tenta de novo sozinho.');
    expect(avisoDoEmail('sem-destinatario')).toMatch(/não tem e-mail de solicitante — nada foi enviado/);
    expect(avisoDoEmail('sem-retorno')).toBe('Mensagem registrada na OS.');
    // ⚠️ Com a fila, reenviar grava outra resposta e manda o e-mail duas vezes (F2.2b-1).
    for (const envio of ['enviado', 'na-fila', 'sem-destinatario', 'sem-retorno'] as const) {
      expect(avisoDoEmail(envio)).not.toMatch(/reenvi/i);
    }
  });
});

describe('entregarOEmail (F2.2b-1)', () => {
  it('com o item da fila, pede a entrega dele e devolve o que a entrega disse', async () => {
    const entregar = vi.fn(async () => 'na-fila' as const);
    await expect(entregarOEmail('OS-1', { outboxKey: 'nota-abc' }, entregar)).resolves.toBe('na-fila');
    expect(entregar).toHaveBeenCalledWith('OS-1', 'nota-abc');
    entregar.mockResolvedValueOnce('enviado' as never);
    await expect(entregarOEmail('OS-1', { outboxKey: 'nota-abc' }, entregar)).resolves.toBe('enviado');
  });

  it('sem solicitante ou sem item, não pede entrega nenhuma', async () => {
    const entregar = vi.fn(async () => 'enviado' as const);
    await expect(entregarOEmail('OS-1', { semDestinatario: true }, entregar)).resolves.toBe('sem-destinatario');
    await expect(entregarOEmail('OS-1', undefined, entregar)).resolves.toBe('sem-retorno');
    expect(entregar).not.toHaveBeenCalled();
  });
});

describe('criarGuardaDeRascunhos', () => {
  it('avisa quem ouve, e quem saiu não é mais avisado', () => {
    const g = criarGuardaDeRascunhos();
    const ouvinte = vi.fn();
    const parar = g.ouvir(ouvinte);
    g.mudar(e => mudarRascunho(e, 'OS-1', { texto: 'a' }));
    expect(ouvinte).toHaveBeenCalledTimes(1);
    expect(rascunhoDe(g.ler(), 'OS-1').texto).toBe('a');
    parar();
    g.mudar(e => mudarRascunho(e, 'OS-1', { texto: 'b' }));
    expect(ouvinte).toHaveBeenCalledTimes(1);
  });

  it('cada guarda é independente: o rascunho de uma Gestão não aparece em outra', () => {
    const a = criarGuardaDeRascunhos();
    const b = criarGuardaDeRascunhos();
    a.mudar(e => mudarRascunho(e, 'OS-1', { texto: 'só em a' }));
    expect(rascunhoDe(b.ler(), 'OS-1').texto).toBe('');
  });
});

describe('semRascunhoDe (OS excluída)', () => {
  it('tira o rascunho e o retorno só da OS excluída', () => {
    let e = mudarRascunho(vazio(), 'OS-1', { texto: 'da excluída', modo: 'solicitante' });
    e = comRetorno(e, 'OS-1', { erro: 'falhou' });
    e = mudarRascunho(e, 'OS-2', { texto: 'da outra' });
    e = comRetorno(e, 'OS-2', { aviso: 'ok' });
    const depois = semRascunhoDe(e, 'OS-1');
    expect(Object.keys(depois.rascunhos)).toEqual(['OS-2']);
    expect(Object.keys(depois.retornos)).toEqual(['OS-2']);
    expect(rascunhoDe(depois, 'OS-1').texto).toBe('');
    expect(rascunhoDe(depois, 'OS-2').texto).toBe('da outra');
    expect(retornoDe(depois, 'OS-2').aviso).toBe('ok');
  });

  it('OS sem rascunho: nada muda', () => {
    const e = mudarRascunho(vazio(), 'OS-2', { texto: 'fica' });
    expect(semRascunhoDe(e, 'OS-9')).toEqual(e);
  });
});
