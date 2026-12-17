import { describe, expect, it } from 'vitest';
import { caminhoDaTela, osDaQuery, telaDoCaminho, telaDoNome, traduzirEndereco, traduzirQueryAntiga } from '../../src/navegacao/url';

/** C1 da virada (F3.12): os links da Caixa, da Gestão de OS e da Hoje caem nas telas novas. */
describe('as URLs de antes da virada', () => {
  const p = (query: string) => new URLSearchParams(traduzirQueryAntiga(query));

  it('a Caixa com OS abre a Gestão com a OS (normalizada)', () => {
    const q = p('?view=inbox&ticketId=os-0123');
    expect(q.get('view')).toBe('gestao');
    expect(q.get('os')).toBe('OS-0123');
    expect(q.has('ticketId')).toBe(false);
    expect(osDaQuery(traduzirQueryAntiga('?view=inbox&ticketId=OS-0123'))).toBe('OS-0123');
  });

  it('id sem formato de OS vira só a Gestão', () => {
    for (const ruim of ['javascript:alert(1)', '../../admin', '', 'OS-12']) {
      const q = p(`?view=inbox&ticketId=${encodeURIComponent(ruim)}`);
      expect(q.get('view')).toBe('gestao');
      expect(q.has('os')).toBe(false);
      expect(q.has('ticketId')).toBe(false);
    }
  });

  it('Caixa e Gestão de OS sem OS viram a Gestão; a Hoje vira o Início', () => {
    expect(traduzirQueryAntiga('?view=inbox')).toBe('?view=gestao');
    expect(traduzirQueryAntiga('?view=os-board')).toBe('?view=gestao');
    expect(traduzirQueryAntiga('?view=today')).toBe('?view=home');
  });

  it('a volta do login (`redirectView`) também é traduzida', () => {
    const q = p('?redirectView=inbox&ticketId=OS-0042&view=login');
    expect(q.get('redirectView')).toBe('gestao');
    expect(q.get('os')).toBe('OS-0042');
    expect(q.get('view')).toBe('login');
    expect(p('?redirectView=today').get('redirectView')).toBe('home');
  });

  it('um `os` já na URL não é trocado pelo ticketId', () => {
    expect(p('?view=inbox&ticketId=OS-0002&os=OS-0001').get('os')).toBe('OS-0001');
  });

  it('os filtros da Caixa saem; o resto fica', () => {
    expect(traduzirQueryAntiga('?status=Nova,Em%20andamento&priority=Alta&region=Sul&site=ALD&type=x')).toBe('');
    expect(traduzirQueryAntiga('?view=inbox&status=Nova&acompanhar=OS-0001')).toBe('?view=gestao&acompanhar=OS-0001');
  });

  it('o que não é antigo volta igual (a mesma string)', () => {
    for (const query of ['', '?view=gestao&os=OS-0001', '?view=finance&ticketId=OS-0009', '?view=home', '?tracking=abc', '?redirectView=gestao&os=OS-0003']) {
      expect(traduzirQueryAntiga(query)).toBe(query);
    }
  });
});

/** 17/12: as telas da equipe saíram do `?view=` e foram para o caminho (`/gestao?os=…`). */
describe('o caminho das telas', () => {
  const em = (caminho: string, query = '') => {
    const r = traduzirEndereco(caminho, query);
    return `${r.tela ?? '∅'} ${r.caminho}${r.query}`;
  };

  it('cada `?view=` antigo vira o caminho novo, na tela certa', () => {
    expect(em('/', '?view=home')).toBe('home /inicio');
    expect(em('/', '?view=today')).toBe('home /inicio');
    expect(em('/', '?view=gestao')).toBe('gestao /gestao');
    expect(em('/', '?view=inbox')).toBe('gestao /gestao');
    expect(em('/', '?view=os-board')).toBe('gestao /gestao');
    expect(em('/', '?view=finance')).toBe('finance /financeiro');
    expect(em('/', '?view=kpi')).toBe('kpi /indicadores');
    expect(em('/', '?view=triagem')).toBe('triagem /triagem');
    expect(em('/', '?view=terceiros')).toBe('terceiros /terceiros');
    expect(em('/', '?view=catalogo')).toBe('catalogo /catalogo');
    expect(em('/', '?view=settings')).toBe('settings /configuracoes');
    // As rotas de aba continuam abrindo a aba delas (a tela), no caminho das Configurações.
    expect(em('/', '?view=audit-logs')).toBe('audit-logs /configuracoes');
    expect(em('/', '?view=email-health')).toBe('email-health /configuracoes');
    expect(em('/', '?view=users')).toBe('users /configuracoes');
  });

  it('os outros parâmetros ficam; o ticketId (que nenhuma tela lê) sai', () => {
    expect(em('/', '?view=inbox&ticketId=OS-0001')).toBe('gestao /gestao?os=OS-0001');
    expect(em('/', '?view=inbox&ticketId=OS-0287&status=Nova')).toBe('gestao /gestao?os=OS-0287');
    expect(em('/', '?view=finance&ticketId=OS-0002')).toBe('finance /financeiro');
    expect(em('/', '?view=finance&ticketId=')).toBe('finance /financeiro');
    expect(em('/', '?view=gestao&os=OS-0287&placa=agua&minhas=1')).toBe('gestao /gestao?os=OS-0287&placa=agua&minhas=1');
    expect(em('/', '?view=gestao&recorte=0012.0345&de=Travadas')).toBe('gestao /gestao?recorte=0012.0345&de=Travadas');
    expect(em('/', '?view=gestao&busca=vazamento')).toBe('gestao /gestao?busca=vazamento');
    // A volta do login é traduzida, mas não é a tela de agora: fica na query.
    expect(em('/', '?redirectView=inbox&ticketId=OS-0042&view=login')).toBe('login /?redirectView=gestao&view=login&os=OS-0042');
  });

  it('o `?view=` vence o caminho (link antigo relativo, aberto de dentro de uma tela)', () => {
    expect(em('/inicio', '?view=gestao&minhas=1')).toBe('gestao /gestao?minhas=1');
  });

  it('o caminho novo é a tela, com ou sem a barra final; a query não muda', () => {
    expect(em('/inicio')).toBe('home /inicio');
    expect(em('/gestao', '?os=OS-0287')).toBe('gestao /gestao?os=OS-0287');
    expect(em('/financeiro/')).toBe('finance /financeiro/');
    expect(em('/indicadores')).toBe('kpi /indicadores');
    expect(em('/triagem')).toBe('triagem /triagem');
    expect(em('/terceiros')).toBe('terceiros /terceiros');
    expect(em('/catalogo')).toBe('catalogo /catalogo');
    expect(em('/configuracoes')).toBe('settings /configuracoes');
  });

  it('caminho desconhecido não é tela (vira a entrada), nem os nomes internos', () => {
    for (const caminho of ['/', '/xyz', '/home', '/finance', '/kpi', '/settings', '/gestao/x', '/GESTAO', '/api/tickets', '/index.html']) {
      expect(traduzirEndereco(caminho, '').tela, caminho).toBeNull();
    }
    expect(em('/', '?view=tracking')).toBe('∅ /?view=tracking');
    expect(em('/', '?view=constructor')).toBe('∅ /?view=constructor');
  });

  it('as páginas públicas ficam como estão', () => {
    for (const [caminho, query] of [
      ['/', '?tracking=abc'],
      ['/tracking/abc', ''],
      ['/', '?acompanhar=OS-0001'],
      ['/', '?avaliar=tok'],
      ['/', '?confirmar=tok'],
      ['/', '?revisar=tok'],
      ['/', '?view=public-form'],
      ['/', '?view=login'],
    ]) {
      const r = traduzirEndereco(caminho, query);
      expect(`${r.caminho}${r.query}`, `${caminho}${query}`).toBe(`${caminho}${query}`);
    }
    expect(traduzirEndereco('/', '?view=public-form').tela).toBe('public-form');
    expect(traduzirEndereco('/', '?view=login').tela).toBe('login');
    expect(traduzirEndereco('/tracking/abc', '').tela).toBeNull();
  });

  it('o caminho de cada tela, e o nome da volta do login (novo ou antigo)', () => {
    expect(caminhoDaTela('home')).toBe('/inicio');
    expect(caminhoDaTela('audit-logs')).toBe('/configuracoes');
    expect(caminhoDaTela('login')).toBeNull();
    expect(caminhoDaTela('tracking')).toBeNull();
    expect(telaDoCaminho('/indicadores/')).toBe('kpi');
    expect(telaDoNome('indicadores')).toBe('kpi');
    expect(telaDoNome('/indicadores')).toBe('kpi');
    expect(telaDoNome('kpi')).toBe('kpi');
    expect(telaDoNome('gestao')).toBe('gestao');
    expect(telaDoNome('acompanhar')).toBeNull();
    expect(telaDoNome('https://evil.example/gestao')).toBeNull();
    expect(telaDoNome(null)).toBeNull();
  });
});
