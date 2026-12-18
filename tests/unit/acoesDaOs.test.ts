import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  acaoDaOs,
  chaveDaAcaoValida,
  etapaDeDestinoValida,
  etapaSeguinte,
  idDaOsValido,
  lerAnexosDaNota,
  lerMotivo,
  MAX_MOTIVO,
  MODOS_DE_ESCRITA,
  modoDeEscrita,
  motivoExigido,
  pedeLocal,
  podeEscreverNoModo,
  podeExecutarAcao,
} from '../../api/_lib/acoesDaOs.js';
import { impressaoDoPedido } from '../../api/_lib/transicaoDeEtapa.js';

/**
 * A TABELA DAS AÇÕES DA OS e as regras puras da troca de etapa (F2.0, 02/12/2026).
 * Os casos de ataque contra a rota estão em tests/integration/acao-trocar-etapa.mjs;
 * aqui ficam as decisões, uma por linha, para quem for mexer saber o que quebra.
 */
const ch = (n: number) => String.fromCharCode(n);

describe('a tabela de ações', () => {
  it('só o nome exato existe — nem apelido, nem caixa, nem herança de Object', () => {
    expect(acaoDaOs('trocar-etapa')).not.toBeNull();
    for (const nome of ['TROCAR-ETAPA', ' trocar-etapa', 'trocar-status', '__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      expect(acaoDaOs(nome)).toBeNull();
    }
    for (const nome of [['trocar-etapa'], null, undefined, 42, { toString: () => 'trocar-etapa' }]) {
      expect(acaoDaOs(nome as unknown as string)).toBeNull();
    }
  });

  it('escrever é de Admin e Gestor; o Diretor saiu (04/12/2026)', () => {
    expect(podeExecutarAcao('escrever', 'Admin')).toBe(true);
    expect(podeExecutarAcao('escrever', 'Gestor')).toBe(true);
    for (const papel of ['Diretor', 'Usuario', 'diretor', '', undefined]) {
      expect(podeExecutarAcao('escrever', papel as string)).toBe(false);
    }
  });

  it('trocar-etapa é de Admin e Gestor; Diretor, Usuario e papel desconhecido não', () => {
    expect(podeExecutarAcao('trocar-etapa', 'Admin')).toBe(true);
    expect(podeExecutarAcao('trocar-etapa', 'Gestor')).toBe(true);
    for (const papel of ['Diretor', 'Usuario', 'Coordenador', '', undefined, 'admin']) {
      expect(podeExecutarAcao('trocar-etapa', papel as string)).toBe(false);
    }
    expect(podeExecutarAcao('nao-existe', 'Admin')).toBe(false);
  });

  it('o módulo não importa nada de servidor (a tela vai importar)', () => {
    const texto = readFileSync(resolve(__dirname, '../../api/_lib/acoesDaOs.js'), 'utf8');
    const imports = [...texto.matchAll(/from\s*['"]([^'"]+)['"]/g)].map(m => m[1]);
    expect(imports.every(alvo => alvo === './etapas.js')).toBe(true);
  });
});

describe('id, chave e etapa: formato fechado', () => {
  it('id de OS', () => {
    expect(idDaOsValido('OS-0100')).toBe(true);
    for (const id of ['', 'OS-1/historyEntries/x', '../OS-1', 'os-0100', 'OS-', ['OS-1'], 123, null]) {
      expect(idDaOsValido(id as unknown as string)).toBe(false);
    }
  });

  it('chave = etapa-<uuid>, minúscula', () => {
    expect(chaveDaAcaoValida('etapa-0b9a4c1e-2f3d-4a5b-8c7d-112233445566')).toBe(true);
    for (const k of ['', 'a/b', 'x'.repeat(1500), 42, '__proto__', null, 'status-123', 'avaliacao-0b9a4c1e-2f3d-4a5b-8c7d-112233445566',
      'etapa-0B9A4C1E-2F3D-4A5B-8C7D-112233445566', 'etapa-0b9a4c1e-2f3d-4a5b-8c7d-112233445566 ']) {
      expect(chaveDaAcaoValida(k as unknown as string)).toBe(false);
    }
  });

  it('etapa de destino: igualdade exata com uma das oito', () => {
    expect(etapaDeDestinoValida('Em análise')).toBe(true);
    expect(etapaDeDestinoValida('Cancelada')).toBe(true);
    for (const e of ['Encerrada', 'Aguardando Parecer Técnico', ' em analise ', 'em análise', '', null, ['Concluída'], { toString: () => 'Concluída' }, '__proto__']) {
      expect(etapaDeDestinoValida(e as unknown as string)).toBe(false);
    }
  });
});

describe('a etapa seguinte', () => {
  it('anda uma casa entre as operacionais, e da execução vai para Concluída', () => {
    expect(etapaSeguinte('Nova OS')).toBe('Em análise');
    expect(etapaSeguinte('Aguardando Parecer Técnico')).toBe('Em orçamento');
    expect(etapaSeguinte('Aguardando Aprovação da Solução')).toBe('Em orçamento');
    expect(etapaSeguinte('Aguardando Ações Preliminares')).toBe('Aguardando Execução');
    expect(etapaSeguinte('Aguardando Execução')).toBe('Em execução');
    expect(etapaSeguinte('Aguardando pagamento')).toBe('Concluída');
  });

  it('Concluída, Cancelada e status fora do mapa não têm seguinte', () => {
    expect(etapaSeguinte('Encerrada')).toBeNull();
    expect(etapaSeguinte('Cancelada')).toBeNull();
    expect(etapaSeguinte('Status Legado X')).toBeNull();
    expect(etapaSeguinte('')).toBeNull();
  });
});

describe('quando o motivo é obrigatório', () => {
  it('avançar uma casa não pede motivo', () => {
    expect(motivoExigido('Em andamento', 'Concluída')).toBe(false);
    expect(motivoExigido('Nova OS', 'Em análise')).toBe(false);
  });

  it('pular ADIANTE não pede motivo (decisão do dono, 08/12)', () => {
    expect(motivoExigido('Nova OS', 'Em orçamento')).toBe(false);
    expect(motivoExigido('Aguardando Parecer Técnico', 'Concluída')).toBe(false);
    expect(motivoExigido('Nova OS', 'Concluída')).toBe(false);
  });

  it('voltar, cancelar e sair de Concluída/Cancelada pedem', () => {
    expect(motivoExigido('Em andamento', 'Em orçamento')).toBe(true);
    expect(motivoExigido('Em andamento', 'Nova OS')).toBe(true);
    expect(motivoExigido('Em andamento', 'Cancelada')).toBe(true);
    expect(motivoExigido('Encerrada', 'Em execução')).toBe(true);
    expect(motivoExigido('Encerrada', 'Cancelada')).toBe(true);
    expect(motivoExigido('Cancelada', 'Nova OS')).toBe(true);
  });

  it('status fora do mapa: qualquer destino pede motivo', () => {
    expect(motivoExigido('Status Legado X', 'Nova OS')).toBe(true);
    expect(motivoExigido('Status Legado X', 'Em análise')).toBe(true);
  });
});

describe('quando a troca de etapa pede o local (dono, 18/12/2026)', () => {
  const semLocal = (status: string) => ({ status });
  it('avançar, pular e concluir pedem, se a OS não tem', () => {
    expect(pedeLocal(semLocal('Aguardando Parecer Técnico'), 'Em orçamento')).toBe(true);
    expect(pedeLocal(semLocal('Aguardando Parecer Técnico'), 'Em execução')).toBe(true);
    expect(pedeLocal(semLocal('Em andamento'), 'Concluída')).toBe(true);
  });

  it('voltar, cancelar, reabrir e status fora do mapa não pedem', () => {
    expect(pedeLocal(semLocal('Em andamento'), 'Em orçamento')).toBe(false);
    expect(pedeLocal(semLocal('Em andamento'), 'Cancelada')).toBe(false);
    expect(pedeLocal(semLocal('Encerrada'), 'Em execução')).toBe(false);
    expect(pedeLocal(semLocal('Cancelada'), 'Em análise')).toBe(false);
    expect(pedeLocal(semLocal('Status Legado X'), 'Concluída')).toBe(false);
  });

  it('"tem local" é ambiente E andar; metade não conta', () => {
    const com = (extra: object) => pedeLocal({ status: 'Em andamento', ...extra }, 'Concluída');
    expect(com({ ambientes: ['banheiro'], andar: '2' })).toBe(false);
    expect(com({ ambientes: ['telhado'], andar: 'nao-se-aplica' })).toBe(false);
    for (const metade of [{ ambientes: ['banheiro'] }, { andar: '2' }, { ambientes: [], andar: '2' }, { ambientes: null, andar: null }, { ambientes: 'banheiro', andar: '2' }]) {
      expect(com(metade)).toBe(true);
    }
  });
});

describe('a impressão do pedido (idempotência)', () => {
  const pedido = { etapa: 'Concluída', motivo: null, classificacao: null, data: null, de: null, avisar: true, destinatarios: null };
  it('sem local é a MESMA de antes de 18/12: a repetição que atravessa o deploy não vira 409', () => {
    expect(impressaoDoPedido(pedido)).toBe('0ec573125cce2bda8ebaefc51fbd57b4');
    expect(impressaoDoPedido({ ...pedido, local: null })).toBe('0ec573125cce2bda8ebaefc51fbd57b4');
  });

  it('cada parte do local muda a impressão', () => {
    const com = (local: object) => impressaoDoPedido({ ...pedido, local: { ambientes: ['banheiro'], andar: '2', detalhe: null, ...local } });
    const todas = [impressaoDoPedido(pedido), com({}), com({ ambientes: ['telhado'] }), com({ andar: '3' }), com({ detalhe: 'Bloco D' })];
    expect(new Set(todas).size).toBe(todas.length);
  });
});

describe('o motivo digitado', () => {
  it('ausente é null; vazio, espaço e invisíveis também', () => {
    expect(lerMotivo(undefined)).toEqual({ motivo: null });
    expect(lerMotivo(null)).toEqual({ motivo: null });
    expect(lerMotivo('    ')).toEqual({ motivo: null });
    expect(lerMotivo(ch(0x200b) + ch(0xa0) + ch(0xfeff) + ' ')).toEqual({ motivo: null });
  });

  it('apara as pontas e tira os invisíveis do meio', () => {
    expect(lerMotivo('  refazer o forro  ')).toEqual({ motivo: 'refazer o forro' });
    expect(lerMotivo(`re${ch(0x200b)}fazer${ch(0xa0)}forro`)).toEqual({ motivo: 'refazer forro' });
    expect(lerMotivo('linha 1\nlinha 2')).toEqual({ motivo: 'linha 1\nlinha 2' });
  });

  it('não-string é recusado (sem toString forjado)', () => {
    expect(lerMotivo({ toString: () => 'forjado' })).toHaveProperty('erro');
    expect(lerMotivo(['x'])).toHaveProperty('erro');
    expect(lerMotivo(42)).toHaveProperty('erro');
  });

  it('controle (menos \\n) e bidi são recusados, não limpos', () => {
    for (const ruim of [`ok${ch(0)}`, `ok${ch(13)}${ch(10)}Bcc: z@evil.example`, `ok${ch(9)}x`, `ok${ch(0x7f)}`, `ok${ch(0x85)}`,
      `ok${ch(0x202e)}gnp.exe`, `ok${ch(0x2066)}x`, `ok${ch(0x200f)}x`]) {
      expect(lerMotivo(ruim)).toHaveProperty('erro');
    }
  });

  it(`acima de ${MAX_MOTIVO} caracteres é recusado, não cortado`, () => {
    expect(lerMotivo('x'.repeat(MAX_MOTIVO))).toEqual({ motivo: 'x'.repeat(MAX_MOTIVO) });
    expect(lerMotivo('x'.repeat(MAX_MOTIVO + 1))).toHaveProperty('erro');
  });

  it('URL no motivo é aceita (o e-mail é que não a transforma em link)', () => {
    expect(lerMotivo('ver https://exemplo.example/x')).toEqual({ motivo: 'ver https://exemplo.example/x' });
  });
});

describe('os modos de escrever (a mensagem à Diretoria saiu em 04/12/2026)', () => {
  it('só interna e solicitante existem', () => {
    expect([...MODOS_DE_ESCRITA.keys()].sort()).toEqual(['interna', 'solicitante']);
  });

  it.each(['diretoria', 'Diretoria', ' diretoria', 'director', '__proto__', 'constructor'])('%j não é modo', nome => {
    expect(modoDeEscrita(nome)).toBeNull();
    expect(podeEscreverNoModo(nome, 'Admin')).toBe(false);
  });

  it('os dois modos são de Admin e Gestor, e de mais ninguém', () => {
    for (const modo of ['interna', 'solicitante']) {
      expect(podeEscreverNoModo(modo, 'Admin')).toBe(true);
      expect(podeEscreverNoModo(modo, 'Gestor')).toBe(true);
      for (const papel of ['Diretor', 'Usuario', '']) expect(podeEscreverNoModo(modo, papel)).toBe(false);
    }
  });

  it('o anexo do canal antigo da Diretoria não entra numa nota nova', () => {
    const caminho = (canal: string) => `attachments/tickets/messages/OS-0100/${canal}/foto.jpg`;
    expect(lerAnexosDaNota([{ path: caminho('internal') }], 'OS-0100')).toEqual({ anexos: [{ path: caminho('internal'), name: 'foto.jpg' }] });
    expect(lerAnexosDaNota([{ path: caminho('director') }], 'OS-0100')).toMatchObject({ codigo: 'anexo-invalido' });
  });
});
