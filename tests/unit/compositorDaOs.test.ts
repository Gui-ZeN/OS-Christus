import { describe, expect, it, vi } from 'vitest';
import { MAX_ANEXOS_DA_NOTA } from '../../api/_lib/acoesDaOs.js';
import { MAX_DESTINATARIOS } from '../../api/_lib/avisoAoSolicitante.js';
import {
  anexosPassamDoTeto,
  COPIAS_NAO_SALVARAM,
  comCopiasSalvas,
  comFalhaDoEnvio,
  copiasNaTela,
  depoisDeGravarCopias,
  escreverDepoisDasCopias,
  falhaDeOutraOs,
  inserirMencao,
  mencaoNoCursor,
  mexerNasCopias,
  pessoasDaMencao,
  planoDasCopias,
  planoDoRascunho,
  RASCUNHO_VAZIO,
  TETO_DE_COPIAS,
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
    expect(rascunhoDe(e, 'OS-1')).toEqual({ texto: 'da um', modo: 'interna', arquivos: [], copias: null });
    expect(rascunhoDe(e, 'OS-2')).toMatchObject({ texto: 'da dois', modo: 'solicitante' });
    expect(rascunhoDe(e, 'OS-3')).toEqual({ texto: '', modo: 'interna', arquivos: [], copias: null });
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
    // O modo fica: limpar é tirar o que foi, não escolher por ela (a conversa da Gestão
    // antiga; o compositor da Gestão nova pede a volta, no teste da F3.3 abaixo).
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

describe('as cópias da OS (F3.3)', () => {
  it('o teto é o do servidor', () => {
    expect(TETO_DE_COPIAS).toBe(MAX_DESTINATARIOS);
  });

  it('sem mexida, a tela mostra as cópias da OS como estão agora, e não há o que gravar', () => {
    expect(copiasNaTela(RASCUNHO_VAZIO, ['A@x.com', 'b@x.com'])).toEqual(['a@x.com', 'b@x.com']);
    expect(planoDoRascunho(RASCUNHO_VAZIO, ['a@x.com'])).toEqual({ gravar: null, erro: null });
  });

  it('acrescentar e tirar mexe só no rascunho daquela OS', () => {
    let e = mudarRascunho(vazio(), 'OS-A', mexerNasCopias(RASCUNHO_VAZIO, ['a@x.com'], l => [...l, 'Novo@x.com', 'a@x.com']));
    expect(copiasNaTela(rascunhoDe(e, 'OS-A'), ['a@x.com'])).toEqual(['a@x.com', 'novo@x.com']);
    // A B, com J/K, não herda nada.
    expect(rascunhoDe(e, 'OS-B').copias).toBeNull();
    expect(copiasNaTela(rascunhoDe(e, 'OS-B'), ['b@x.com'])).toEqual(['b@x.com']);
    e = mudarRascunho(e, 'OS-A', mexerNasCopias(rascunhoDe(e, 'OS-A'), ['a@x.com'], l => l.filter(x => x !== 'a@x.com')));
    expect(copiasNaTela(rascunhoDe(e, 'OS-A'), ['a@x.com'])).toEqual(['novo@x.com']);
    expect(planoDoRascunho(rascunhoDe(e, 'OS-A'), ['a@x.com'])).toEqual({ gravar: ['novo@x.com'], erro: null });
  });

  it('mexer e desfazer é não mexer: a lista volta a seguir a OS (a cópia de outra pessoa aparece)', () => {
    const ida = mexerNasCopias(RASCUNHO_VAZIO, ['a@x.com'], l => [...l, 'b@x.com']);
    const volta = mexerNasCopias({ ...RASCUNHO_VAZIO, ...ida }, ['a@x.com'], l => l.filter(x => x !== 'b@x.com'));
    expect(volta.copias).toBeNull();
    expect(copiasNaTela({ ...RASCUNHO_VAZIO, ...volta }, ['a@x.com', 'de.outra@x.com'])).toEqual(['a@x.com', 'de.outra@x.com']);
  });

  /**
   * ⚠️ RESSALVA R1 DO `seguranca` (F3.3): B mexeu (base [x,y] → [x,y,z]) e saiu; A tirou y
   * da OS; B volta e envia. Gravar a lista do rascunho trazia y de volta.
   */
  it('a cópia que outra pessoa TIROU não volta com o rascunho velho; a que ela PÔS fica', () => {
    const r = { ...RASCUNHO_VAZIO, ...mexerNasCopias(RASCUNHO_VAZIO, ['x@x.com', 'y@x.com'], l => [...l, 'z@x.com']) };
    // Na OS agora: y saiu (A tirou) e w entrou (outra pessoa pôs).
    const agora = ['x@x.com', 'w@x.com'];
    expect(copiasNaTela(r, agora)).toEqual(['x@x.com', 'w@x.com', 'z@x.com']);
    expect(planoDoRascunho(r, agora)).toEqual({ gravar: ['x@x.com', 'w@x.com', 'z@x.com'], erro: null });
    // A remoção de B também vale sobre a OS de agora, sem desfazer o resto.
    const semX = { ...RASCUNHO_VAZIO, ...mexerNasCopias(RASCUNHO_VAZIO, ['x@x.com', 'y@x.com'], l => l.filter(e => e !== 'x@x.com')) };
    expect(planoDoRascunho(semX, ['x@x.com', 'w@x.com'])).toEqual({ gravar: ['w@x.com'], erro: null });
    // O que B pôs já está na OS: nada a gravar.
    expect(planoDoRascunho(r, ['x@x.com', 'z@x.com'])).toEqual({ gravar: null, erro: null });
  });

  it('planoDasCopias (o da Caixa): diferença sobre as atuais; acima de 10 no RESULTADO, diz quantas tirar e não grava', () => {
    expect(planoDasCopias(['A@x.com'], ['a@x.com'], ['a@x.com'])).toEqual({ gravar: null, erro: null });
    expect(planoDasCopias(['b@x.com', 'a@x.com'], ['a@x.com', 'b@x.com'], ['a@x.com', 'b@x.com'])).toEqual({ gravar: null, erro: null });
    expect(planoDasCopias(['a@x.com', 'c@x.com'], ['a@x.com'], ['a@x.com'])).toEqual({ gravar: ['a@x.com', 'c@x.com'], erro: null });
    // Montada [x,y], editada [x,y,z], a OS agora [x]: y não volta.
    expect(planoDasCopias(['x@x.com', 'y@x.com', 'z@x.com'], ['x@x.com', 'y@x.com'], ['x@x.com'])).toEqual({
      gravar: ['x@x.com', 'z@x.com'],
      erro: null,
    });
    const onze = Array.from({ length: 11 }, (_, i) => `c${i}@x.com`);
    expect(planoDasCopias(onze.slice(0, 10), [], [])).toEqual({ gravar: onze.slice(0, 10), erro: null });
    expect(planoDasCopias([...onze, 'mais@x.com'], onze, onze)).toEqual({
      gravar: null,
      erro: 'Nada foi gravado: a OS aceita no máximo 10 cópias. Tire 2 e envie de novo.',
    });
    // O teto conta o resultado: a pessoa pôs 1 sobre 9, mas a OS agora tem 10.
    expect(planoDasCopias([...onze.slice(0, 9), 'mais@x.com'], onze.slice(0, 9), onze.slice(0, 10)).erro).toMatch(/Tire 1/);
    // A OS que já chegou com 11 (aberta por e-mail) e ninguém mexeu: não há PATCH a recusar.
    expect(planoDasCopias(onze, onze, onze)).toEqual({ gravar: null, erro: null });
  });

  it('depois do PATCH: a mexida que foi sai do rascunho; a feita com o envio no ar fica', () => {
    const enviada = { base: ['a@x.com'], lista: ['a@x.com', 'b@x.com'] };
    let e = mudarRascunho(vazio(), 'OS-A', { copias: enviada });
    expect(rascunhoDe(depoisDeGravarCopias(e, 'OS-A', enviada), 'OS-A').copias).toBeNull();
    const nova = { base: ['a@x.com'], lista: ['a@x.com', 'b@x.com', 'c@x.com'] };
    e = mudarRascunho(e, 'OS-A', { copias: nova });
    expect(rascunhoDe(depoisDeGravarCopias(e, 'OS-A', enviada), 'OS-A').copias).toEqual(nova);
  });
});

describe('escreverDepoisDasCopias: a ordem da resposta (F3.3)', () => {
  const ok = { ok: true } as const;

  it('cópias mexidas: PATCH primeiro, escrita depois', async () => {
    const ordem: string[] = [];
    const passo = await escreverDepoisDasCopias(
      { gravar: ['a@x.com'], erro: null },
      async copias => (ordem.push(`patch ${copias.join(',')}`), true),
      async () => (ordem.push('escrever'), ok)
    );
    expect(ordem).toEqual(['patch a@x.com', 'escrever']);
    expect(passo).toEqual({ resultado: ok, copiasGravadas: ['a@x.com'] });
  });

  it('cópias intocadas: nenhum PATCH', async () => {
    const gravar = vi.fn(async () => true);
    const passo = await escreverDepoisDasCopias({ gravar: null, erro: null }, gravar, async () => ok);
    expect(gravar).not.toHaveBeenCalled();
    expect(passo).toEqual({ resultado: ok, copiasGravadas: null });
  });

  it('PATCH falhou ou teto estourado: a escrita NÃO acontece (nenhum e-mail sai)', async () => {
    const escrever = vi.fn(async () => ok);
    await expect(escreverDepoisDasCopias({ gravar: ['a@x.com'], erro: null }, async () => false, escrever)).resolves.toEqual({
      erroDasCopias: COPIAS_NAO_SALVARAM,
    });
    const gravar = vi.fn(async () => true);
    await expect(escreverDepoisDasCopias({ gravar: null, erro: 'teto' }, gravar, escrever)).resolves.toEqual({ erroDasCopias: 'teto' });
    expect(escrever).not.toHaveBeenCalled();
    expect(gravar).not.toHaveBeenCalled();
  });

  it('a escrita que falha depois das cópias diz que as cópias ficaram', () => {
    expect(comCopiasSalvas('A resposta não foi salva: x', ['a@x.com'])).toBe('As cópias da mensagem foram salvas. A resposta não foi salva: x');
    expect(comCopiasSalvas('A resposta não foi salva: x', null)).toBe('A resposta não foi salva: x');
  });
});

describe('falha do envio com a pessoa em outra OS (F3.3)', () => {
  it('com a tela na B, a falha da A aparece na B; com a tela na A, fica só na A', () => {
    const naB = comFalhaDoEnvio(vazio(), 'OS-A', 'falhou', 'OS-B');
    expect(retornoDe(naB, 'OS-A').erro).toBe('falhou');
    expect(falhaDeOutraOs(naB, 'OS-B')).toEqual({ osId: 'OS-A', erro: 'falhou' });
    // Na própria A, o erro aparece no lugar de sempre, e não como "de outra OS".
    expect(falhaDeOutraOs(naB, 'OS-A')).toBeNull();
    // Painel fechado (nenhuma OS na tela): a próxima que abrir mostra.
    expect(falhaDeOutraOs(comFalhaDoEnvio(vazio(), 'OS-A', 'falhou', null), 'OS-C')).toEqual({ osId: 'OS-A', erro: 'falhou' });

    const naA = comFalhaDoEnvio(vazio(), 'OS-A', 'falhou', 'OS-A');
    expect(falhaDeOutraOs(naA, 'OS-B')).toBeNull();
  });

  it('OS excluída leva a falha marcada junto', () => {
    const e = comFalhaDoEnvio(vazio(), 'OS-A', 'falhou', 'OS-B');
    expect(falhaDeOutraOs(semRascunhoDe(e, 'OS-A'), 'OS-B')).toBeNull();
  });
});

describe('@menção (F3.3)', () => {
  it('acha o @ logo antes do cursor, no começo ou depois de espaço', () => {
    expect(mencaoNoCursor('@Gest', 5)).toEqual({ consulta: 'Gest', inicio: 0 });
    expect(mencaoNoCursor('oi @joão', 8)).toEqual({ consulta: 'joão', inicio: 3 });
    expect(mencaoNoCursor('oi @', 4)).toEqual({ consulta: '', inicio: 3 });
    // E-mail no meio do texto não é menção; espaço depois do nome fecha.
    expect(mencaoNoCursor('fulano@x', 8)).toBeNull();
    expect(mencaoNoCursor('@Ana ', 5)).toBeNull();
  });

  it('oferece por nome ou e-mail, sem acento, sem quem não tem e-mail e sem desativado', () => {
    const gente = [
      { id: '1', name: 'João Silva', email: 'joao@x.com' },
      { id: '2', name: 'Joana', email: '' },
      { id: '3', name: 'Joaquim', email: 'jq@x.com', status: 'Inativo' },
      { id: '4', name: 'Maria', email: 'maria.joa@x.com' },
      { id: '5', name: 'Jo Saída', email: 'saiu@x.com', active: false },
    ];
    expect(pessoasDaMencao(gente, 'joa').map(p => p.id)).toEqual(['1', '4']);
    expect(pessoasDaMencao(gente, '').map(p => p.id)).toEqual(['1', '4']);
    expect(pessoasDaMencao(Array.from({ length: 9 }, (_, i) => ({ name: `P${i}`, email: `p${i}@x.com` })), '')).toHaveLength(6);
  });

  it('troca o @consulta por @Nome e põe o cursor depois do espaço', () => {
    expect(inserirMencao('oi @ges, tudo', { consulta: 'ges', inicio: 3 }, 'Gestor E2E')).toEqual({
      texto: 'oi @Gestor E2E , tudo',
      cursor: 15,
    });
  });
});

describe('depoisDeGravar: o modo volta à nota interna (F3.3)', () => {
  it('com voltarParaInterna, e só na OS de onde o envio saiu', () => {
    let e = mudarRascunho(vazio(), 'OS-A', { texto: 'para A', modo: 'solicitante' });
    e = mudarRascunho(e, 'OS-B', { texto: 'para B', modo: 'solicitante' });
    e = depoisDeGravar(e, 'OS-A', rascunhoDe(e, 'OS-A'), true);
    expect(rascunhoDe(e, 'OS-A').modo).toBe('interna');
    expect(rascunhoDe(e, 'OS-B').modo).toBe('solicitante');
  });
});
