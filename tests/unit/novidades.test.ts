import { beforeEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement, Fragment } from 'react';
import {
  agoraEmFortaleza,
  chaveDasNovidades,
  esquecerAba,
  gravarNovidades,
  LEVA,
  lerNovidades,
  marcarVista,
  memoriaPadrao,
} from '../../src/novidades/memoria';
import { chegouPorLinkDireto, telaParaAbrir, telasDoPapel, type TelaNaFrente } from '../../src/novidades/regra';
import { ondeFoiParar, passosDaTela } from '../../src/novidades/conteudo';

/**
 * AS NOVIDADES DA VIRADA (F3.12): o "já vi" por pessoa no navegador, a regra de quando o
 * quadro abre sozinho e o conteúdo por papel. O quadro na tela (foco, teclas, Esc) é do
 * `tests/novidades.e2e.spec.ts`: os unitários rodam em Node, sem DOM.
 */

/** Um `localStorage` de mentira; `recusar` imita o modo privado / a política que nega. */
function armazenamento(recusar = false) {
  const dados = new Map<string, string>();
  return {
    dados,
    getItem: (k: string) => {
      if (recusar) throw new DOMException('negado', 'SecurityError');
      return dados.has(k) ? dados.get(k)! : null;
    },
    setItem: (k: string, v: string) => {
      if (recusar) throw new DOMException('negado', 'SecurityError');
      dados.set(k, v);
    },
  };
}

let local = armazenamento();
beforeEach(() => {
  local = armazenamento();
  (globalThis as unknown as { window: unknown }).window = { localStorage: local };
  esquecerAba(); // cada teste é um "recarregar"
});

describe('memória das Novidades', () => {
  it('a chave é por pessoa, com o e-mail em minúsculas e sem espaços', () => {
    expect(chaveDasNovidades('  Joana.Prado@Test.Local ')).toBe('serv3-novidades:joana.prado@test.local');
    gravarNovidades('Joana.Prado@test.local', { ...memoriaPadrao(), vistas: { gestao: '2026-12-16T08:05' } });
    esquecerAba();
    expect(lerNovidades('joana.prado@test.local ').vistas.gestao).toBe('2026-12-16T08:05');
  });

  it('outra pessoa no mesmo navegador tem o seu "já vi"', () => {
    gravarNovidades('a@test.local', { ...memoriaPadrao(), vistas: { inicio: '2026-12-16T08:05' }, desligadas: true });
    esquecerAba();
    expect(lerNovidades('b@test.local')).toEqual(memoriaPadrao());
    expect(lerNovidades('a@test.local').desligadas).toBe(true);
  });

  it('grava no formato do contrato', () => {
    gravarNovidades('a@test.local', { ...memoriaPadrao(), vistas: { triagem: '2026-12-16T09:00' }, desligadas: true });
    expect(JSON.parse(local.dados.get('serv3-novidades:a@test.local')!)).toEqual({
      leva: '2026-12-virada',
      vistas: { triagem: '2026-12-16T09:00' },
      desligadas: true,
    });
  });

  it.each([
    ['JSON quebrado', '{leva:'],
    ['nulo', 'null'],
    ['lista', '[]'],
    ['texto', '"oi"'],
    ['outra leva', JSON.stringify({ leva: '2026-08', vistas: { gestao: '2026-08-01T10:00' }, desligadas: true })],
    ['sem vistas', JSON.stringify({ leva: LEVA, desligadas: true })],
    ['vistas em lista', JSON.stringify({ leva: LEVA, vistas: ['gestao'], desligadas: true })],
  ])('lixo vira o padrão: %s', (_, bruto) => {
    local.dados.set('serv3-novidades:a@test.local', bruto);
    expect(lerNovidades('a@test.local')).toEqual(memoriaPadrao());
  });

  it('poda tela que não existe e data fora do formato; desligadas só com true', () => {
    local.dados.set(
      'serv3-novidades:a@test.local',
      JSON.stringify({
        leva: LEVA,
        vistas: { gestao: '2026-12-16T08:05', hoje: '2026-12-16T08:05', financeiro: '16/12/2026', triagem: 3, diretoria: 'x' },
        desligadas: 'true',
      })
    );
    expect(lerNovidades('a@test.local')).toEqual({ leva: LEVA, vistas: { gestao: '2026-12-16T08:05' }, desligadas: false });
  });

  it('localStorage recusado: vale só na aba, sem erro', () => {
    local = armazenamento(true);
    (globalThis as unknown as { window: unknown }).window = { localStorage: local };
    expect(() => lerNovidades('a@test.local')).not.toThrow();
    expect(lerNovidades('a@test.local')).toEqual(memoriaPadrao());
    expect(() => gravarNovidades('a@test.local', { ...memoriaPadrao(), desligadas: true })).not.toThrow();
    expect(lerNovidades('a@test.local').desligadas).toBe(true); // na mesma aba
    esquecerAba(); // recarregou
    expect(lerNovidades('a@test.local').desligadas).toBe(false);
  });

  it('sem e-mail não guarda nada', () => {
    gravarNovidades('  ', { ...memoriaPadrao(), desligadas: true });
    expect(local.dados.size).toBe(0);
    expect(lerNovidades('')).toEqual(memoriaPadrao());
  });

  it('marcar vista guarda a 1ª data e não mexe no guardado', () => {
    const antes = { ...memoriaPadrao(), vistas: { gestao: '2026-12-16T08:05' } };
    const depois = marcarVista(marcarVista(antes, 'gestao', '2026-12-17T10:00'), 'triagem', '2026-12-17T10:00');
    expect(depois.vistas).toEqual({ gestao: '2026-12-16T08:05', triagem: '2026-12-17T10:00' });
    expect(antes.vistas).toEqual({ gestao: '2026-12-16T08:05' });
  });

  it('a hora é a de Fortaleza, não a de UTC', () => {
    // 01:30 em UTC do dia 17 ainda é 22:30 do dia 16 em Fortaleza (UTC-3).
    expect(agoraEmFortaleza(new Date('2026-12-17T01:30:00Z'))).toBe('2026-12-16T22:30');
  });
});

describe('quando o quadro abre sozinho', () => {
  const frente = (mudar: Partial<TelaNaFrente> = {}): TelaNaFrente => ({ tela: 'gestao', pronta: true, linkDireto: false, ...mudar });
  const nada = memoriaPadrao();

  it('as telas de cada papel; o Diretor não existe mais', () => {
    expect(telasDoPapel('Admin')).toHaveLength(8);
    expect(telasDoPapel('Gestor')).toEqual(telasDoPapel('Admin'));
    expect(telasDoPapel('Usuario')).toEqual(['minhas', 'indicadores']);
    expect(telasDoPapel('Diretor')).toEqual([]);
    expect(telasDoPapel(undefined)).toEqual([]);
  });

  it('abre na 1ª visita, com a tela pronta', () => {
    expect(telaParaAbrir(frente(), 'Gestor', nada)).toBe('gestao');
  });

  it('não abre carregando, em erro ou sem acesso (a tela diz pronta: false)', () => {
    expect(telaParaAbrir(frente({ pronta: false }), 'Gestor', nada)).toBeNull();
    expect(telaParaAbrir(null, 'Gestor', nada)).toBeNull();
  });

  it('não abre por link direto', () => {
    expect(telaParaAbrir(frente({ linkDireto: true }), 'Admin', nada)).toBeNull();
  });

  it('não abre tela de fora do papel', () => {
    expect(telaParaAbrir(frente(), 'Usuario', nada)).toBeNull();
    expect(telaParaAbrir(frente(), 'Diretor', nada)).toBeNull();
    expect(telaParaAbrir(frente({ tela: 'minhas' }), 'Admin', nada)).toBeNull();
    expect(telaParaAbrir(frente({ tela: 'indicadores' }), 'Usuario', nada)).toBe('indicadores');
  });

  it('não abre a tela já vista nem com as Novidades desligadas', () => {
    expect(telaParaAbrir(frente(), 'Admin', { ...nada, vistas: { gestao: '2026-12-16T08:05' } })).toBeNull();
    expect(telaParaAbrir(frente({ tela: 'triagem' }), 'Admin', { ...nada, vistas: { gestao: '2026-12-16T08:05' } })).toBe('triagem');
    expect(telaParaAbrir(frente(), 'Admin', { ...nada, desligadas: true })).toBeNull();
  });

  it.each([
    ['?view=gestao&os=OS-0123', true],
    ['?view=gestao&os=OS-0123&triar=1', true],
    ['?view=gestao&recorte=0012.0345&de=x', true],
    ['?view=gestao&placa=goteira', false],
    ['?view=gestao&minhas=1', false],
    ['', false],
  ])('link direto em %s: %s', (query, esperado) => {
    expect(chegouPorLinkDireto(query)).toBe(esperado);
  });
});

describe('o conteúdo por papel', () => {
  const texto = (tela: Parameters<typeof passosDaTela>[0], papel: string) =>
    passosDaTela(tela, papel)
      .map(p => `${p.titulo} ${renderToStaticMarkup(createElement(Fragment, null, p.texto, p.figura))}`)
      .join(' ')
      .replace(/<[^>]+>/g, ' ');

  it.each(['Admin', 'Gestor', 'Usuario'])('%s: cada tela do papel tem de 2 a 4 passos', papel => {
    for (const tela of telasDoPapel(papel)) {
      const n = passosDaTela(tela, papel).length;
      expect(n, tela).toBeGreaterThanOrEqual(2);
      expect(n, tela).toBeLessThanOrEqual(4);
    }
  });

  it('fora do papel não há quadro', () => {
    expect(passosDaTela('gestao', 'Usuario')).toEqual([]);
    expect(passosDaTela('gestao', 'Diretor')).toEqual([]);
    expect(passosDaTela('minhas', 'Admin')).toEqual([]);
  });

  it('as decisões do dono de 16/12 estão no texto', () => {
    const gestao = texto('gestao', 'Gestor');
    expect(gestao).toMatch(/Nova OS, aqui na Gestão/);
    expect(gestao).toMatch(/Equipe/);
    expect(gestao).toMatch(/Responsável/);
    expect(gestao).toMatch(/mais recentes/);
    expect(texto('indicadores', 'Admin')).toMatch(/Reincidência/);
    expect(texto('indicadores', 'Admin')).toMatch(/Locais com repetição/); // o nome que a tela usa
    expect(texto('gestao', 'Gestor')).toMatch(/Mais paradas|mais paradas/);
    expect(texto('inicio', 'Gestor')).toMatch(/não resolvidas/);
    expect(ondeFoiParar('Gestor').map(([a]) => a)).toContain('Nova OS, na Caixa');
  });

  it('Admin e Gestor diferem onde o acesso difere', () => {
    expect(texto('configuracoes', 'Admin')).toMatch(/Auditoria/);
    expect(texto('configuracoes', 'Gestor')).not.toMatch(/Auditoria/);
    expect(texto('inicio', 'Admin')).toMatch(/Configurações › Auditoria/);
    expect(texto('inicio', 'Gestor')).not.toMatch(/Auditoria/);
    // O Usuario não abre a Gestão: o passo dos Indicadores fala dos filtros, não do clique.
    expect(texto('indicadores', 'Usuario')).not.toMatch(/Gestão/);
  });
});
