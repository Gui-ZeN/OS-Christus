import { describe, expect, it } from 'vitest';
import {
  AMBIENTES,
  ANDARES,
  ANDARES_OFERECIDOS,
  SEM_ANDAR,
  andarParaExibir,
  escolhaEhOPalpite,
  lerDetalhe,
  lerLocalDaOs,
  localPorExtenso,
  nomeDaOs,
  palpiteDoLocal,
} from '../../api/_lib/localDaOs.js';

/** O local da OS (F3.5): vocabulário compartilhado entre a triagem, o servidor e o nome. */
describe('vocabulário', () => {
  it('31 ambientes, ids únicos, os novos no fim, e os 8 primeiros pela frequência medida', () => {
    const ids = AMBIENTES.map(a => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.slice(0, 8)).toEqual(['sala', 'portao', 'quadra', 'telhado', 'refeitorio', 'estacionamento', 'fachada', 'banheiro']);
    expect(ids.slice(-5)).toEqual(['coordenacao', 'area-tecnica', 'calcada', 'sede-inteira', 'outro']);
  });

  it('SEM_ANDAR só tem ambientes que existem', () => {
    const ids = new Set(AMBIENTES.map(a => a.id));
    expect(SEM_ANDAR.every(id => ids.has(id))).toBe(true);
  });

  it('andares: térreo, 1º a 20º, vários, não informado; "não se aplica" existe mas não é oferecido', () => {
    expect(ANDARES_OFERECIDOS.map(a => a.id)).toEqual(['terreo', ...Array.from({ length: 20 }, (_, i) => String(i + 1)), 'varios', 'nao-informado']);
    expect(ANDARES.some(a => a.id === 'nao-se-aplica' && !a.oferecido)).toBe(true);
    expect(ANDARES.some(a => /mezanino|subsolo/.test(a.id))).toBe(false);
  });

  it('as listas exportadas são congeladas', () => {
    expect(Object.isFrozen(AMBIENTES) && Object.isFrozen(AMBIENTES[0]) && Object.isFrozen(SEM_ANDAR) && Object.isFrozen(ANDARES)).toBe(true);
  });
});

describe('lerLocalDaOs (seguranca, A7)', () => {
  const ok = (dados: object) => lerLocalDaOs(dados as never);

  it('grava na ordem canônica da tabela', () => {
    expect(ok({ ambientes: ['corredor', 'sala'], andar: '2' })).toEqual({ local: { ambientes: ['sala', 'corredor'], andar: '2', detalhe: null } });
  });

  it.each([
    ['não é lista', 'sala'],
    ['vazia', []],
    ['6 itens', ['sala', 'portao', 'quadra', 'banheiro', 'corredor', 'escada']],
    ['repetido', ['sala', 'sala']],
    ['caixa trocada', ['Sala']],
    ['espaço', [' sala']],
    ['protótipo', ['__proto__']],
    ['constructor', ['constructor']],
    ['número', [1]],
  ])('ambientes %s → ambiente-invalido', (_, ambientes) => {
    expect(ok({ ambientes, andar: '2' })).toMatchObject({ codigo: 'ambiente-invalido' });
  });

  it('lista enorme é recusada pelo tamanho, sem iterar', () => {
    const enorme = new Proxy(Array.from({ length: 100_000 }, () => 'sala'), {
      get(alvo, chave) {
        if (chave === '0') throw new Error('iterou');
        return Reflect.get(alvo, chave);
      },
    });
    expect(ok({ ambientes: enorme, andar: '2' })).toMatchObject({ codigo: 'ambiente-invalido' });
  });

  it.each([[4], ['04'], ['21'], ['0'], ['Térreo'], ['__proto__'], [null], [undefined]])('andar %j → andar-invalido', andar => {
    expect(ok({ ambientes: ['sala'], andar })).toMatchObject({ codigo: 'andar-invalido' });
  });

  it('não se aplica ⇔ todos os ambientes sem andar (os dois sentidos recusam)', () => {
    expect(ok({ ambientes: ['telhado', 'quadra'], andar: 'nao-se-aplica' })).toHaveProperty('local');
    expect(ok({ ambientes: ['telhado', 'sala'], andar: 'nao-se-aplica' })).toMatchObject({ codigo: 'andar-invalido' });
    expect(ok({ ambientes: ['telhado', 'quadra'], andar: '3' })).toMatchObject({ codigo: 'andar-invalido' });
    expect(ok({ ambientes: ['telhado'], andar: 'nao-informado' })).toMatchObject({ codigo: 'andar-invalido' });
  });

  it('Outro exige detalhe; só espaço ou invisível não conta', () => {
    for (const detalhe of [undefined, '', '   ', '​']) {
      expect(ok({ ambientes: ['outro'], andar: '1', detalhe })).toMatchObject({ codigo: 'detalhe-obrigatorio' });
    }
    expect(ok({ ambientes: ['outro'], andar: '1', detalhe: 'Casa de bombas' })).toHaveProperty('local.detalhe', 'Casa de bombas');
  });
});

describe('lerDetalhe', () => {
  it.each([['bidi', 'a‮b'], ['NUL', 'a\u0000b'], ['\\n', 'a\nb'], ['\\r', 'a\rb'], ['\\t', 'a\tb'], ['201', 'x'.repeat(201)], ['número', 5], ['objeto', {}]])(
    '%s → erro',
    (_, valor) => {
      expect(lerDetalhe(valor)).toHaveProperty('erro');
    }
  );

  it('200 pontos de código passam (emoji conta como 1); NBSP vira espaço; invisível sai', () => {
    expect(lerDetalhe('😀'.repeat(200))).toEqual({ detalhe: '😀'.repeat(200) });
    expect(lerDetalhe(' Sala 12​ ')).toEqual({ detalhe: 'Sala 12' });
    expect(lerDetalhe(null)).toEqual({ detalhe: null });
  });

  // seguranca R1 (F3.5): separadores de linha/parágrafo quebram a linha; formato (Cf) e preenchedores Hangul "parecem vazio".
  it.each([['U+2028', 'sala\u20283'], ['U+2029', 'sala\u20293']])('%s → erro (quebra de linha)', (_, valor) => {
    expect(lerDetalhe(valor)).toHaveProperty('erro');
  });
  it.each([['U+115F', '\u115F'], ['U+1160', '\u1160'], ['U+3164', '\u3164'], ['U+FFA0', '\uFFA0'], ['U+2061 (Cf)', '\u2061'], ['U+180E (Cf)', '\u180E']])(
    'só %s → ausente, não um detalhe em branco',
    (_, valor) => {
      expect(lerDetalhe(`  ${valor}  `)).toEqual({ detalhe: null });
    }
  );
  it('formato e preenchedor no meio saem; o texto fica', () => {
    expect(lerDetalhe('Sala\u3164 12\u2062')).toEqual({ detalhe: 'Sala 12' });
  });
});

describe('palpiteDoLocal', () => {
  it('forte pré-marca, fraco só sugere', () => {
    const p = palpiteDoLocal('Vazamento no banheiro da sala 3');
    expect(p.ambientes).toEqual(['banheiro']);
    expect(p.sugeridos).toEqual(['sala']);
  });

  it.each([
    ['GOTEIRAS COBERTURA PASSAGEM INFANTIL PARA PÁTIO', ['telhado', 'patio'], ['corredor']],
    ['Reforma da copa', [], ['refeitorio']],
    ['Limpeza do poço', [], ['caixa-dagua']],
    ['Depósito alagado', [], ['almoxarifado']],
    ['Poda de árvore', [], ['bosque']],
    ['Letreiro apagado', [], ['fachada']],
    ['Problema na cozinha', ['refeitorio'], []],
    ['Guarita sem luz', ['portaria'], []],
    ['Bomba da casa de máquinas', ['area-tecnica'], []],
    ['Ofício da Diretoria', [], ['coordenacao']],
    ['Aquisição de manômetro', [], []],
  ])('%j → fortes %j, fracos %j', (assunto, fortes, fracos) => {
    const p = palpiteDoLocal(assunto);
    expect(p.ambientes).toEqual(fortes);
    expect(p.sugeridos).toEqual(fracos);
  });

  it('andar do assunto convertido', () => {
    expect(palpiteDoLocal('Infiltração no 4º andar').andar).toBe('4');
    expect(palpiteDoLocal('Hall do 4⁰ andar').andar).toBe('4'); // zero sobrescrito do dado real
    expect(palpiteDoLocal('Sala do 01º andar').andar).toBe('1');
    expect(palpiteDoLocal('Banheiro 09º andar').andar).toBe('9');
    expect(palpiteDoLocal('Banheiro do térreo').andar).toBe('terreo');
    expect(palpiteDoLocal('Garagem do subsolo').andar).toBeNull();
    expect(palpiteDoLocal('Sala do mezanino').andar).toBeNull();
    expect(palpiteDoLocal('Prédio de 30 andar').andar).toBeNull();
  });

  it('o número do andar não pega o fim de um número maior (auditor, F3.5)', () => {
    expect(palpiteDoLocal('Sala 104 andar 1').andar).toBeNull();
    expect(palpiteDoLocal('Prédio de 112º andar').andar).toBeNull();
    expect(palpiteDoLocal('Sala 104, 2º andar').andar).toBe('2');
  });

  it('o primeiro andar citado vale', () => {
    expect(palpiteDoLocal('Goteira do 2º andar que desce para o 3º andar').andar).toBe('2');
    expect(palpiteDoLocal('Térreo e 5º andar').andar).toBe('terreo');
  });

  it('forte que também casa como fraco conta uma vez, como forte', () => {
    const p = palpiteDoLocal('Cozinha e copa sem água');
    expect(p.ambientes).toEqual(['refeitorio']);
    expect(p.sugeridos).toEqual([]);
  });

  it('acento DECOMPOSTO (NFD no original) também destaca o trecho inteiro', () => {
    const assunto = 'Infiltração no Pa\u0301tio';
    const p = palpiteDoLocal(assunto);
    expect(p.ambientes).toEqual(['patio']);
    expect(p.trechos.map(t => assunto.slice(t.inicio, t.fim))).toEqual(['Pa\u0301tio']);
  });

  it('🎯 os trechos apontam para o assunto ORIGINAL, mesmo com acento e emoji antes', () => {
    const assunto = '😀 Infiltração [PQL 02] no Pátio e no 4º andar';
    const p = palpiteDoLocal(assunto);
    expect(p.trechos.map(t => assunto.slice(t.inicio, t.fim))).toEqual(['Pátio', '4º andar']);
  });

  it('o código curto da sede não vira lugar; o assunto inteiro entre colchetes sobrevive', () => {
    expect(palpiteDoLocal('[Infiltrações – Clínica Escola de Odontologia (Campus Benfica)]').ambientes).toEqual(['clinica']);
  });

  it('entrada cortada em 500 caracteres (A12)', () => {
    expect(palpiteDoLocal(`${'x '.repeat(260)} telhado`).ambientes).toEqual([]);
    expect(palpiteDoLocal(`telhado ${'x '.repeat(260)}`).ambientes).toEqual(['telhado']);
  });

  it('o que não é texto responde vazio', () => {
    expect(palpiteDoLocal(null as never)).toEqual({ ambientes: [], sugeridos: [], andar: null, trechos: [] });
  });
});

describe('escolhaEhOPalpite', () => {
  it('é exatamente o conjunto forte', () => {
    expect(escolhaEhOPalpite('Vazamento no banheiro do 2º andar', ['banheiro'])).toBe(true);
    expect(escolhaEhOPalpite('Vazamento no banheiro do 2º andar', ['banheiro', 'corredor'])).toBe(false);
    expect(escolhaEhOPalpite('GOTEIRA TELHADO QUADRA', ['quadra', 'telhado'])).toBe(true);
    expect(escolhaEhOPalpite('Troca de lâmpada na sala 3', ['sala'])).toBe(false);
  });
});

describe('nomeDaOs', () => {
  it('Sede - Ambiente/Ambiente - Andar - Assunto', () => {
    expect(nomeDaOs({ sede: 'PQL1', subject: 'Goteira', ambientes: ['telhado', 'quadra'], andar: 'nao-se-aplica' })).toBe('PQL1 - Quadra/Telhado - Goteira');
    expect(nomeDaOs({ sede: 'PQL1', subject: 'Vazamento', ambientes: ['banheiro'], andar: '2' })).toBe('PQL1 - Banheiro - 2º andar - Vazamento');
    expect(nomeDaOs({ sede: 'PQL1', subject: 'Vazamento', ambientes: ['banheiro'], andar: 'terreo' })).toBe('PQL1 - Banheiro - Térreo - Vazamento');
    expect(nomeDaOs({ sede: 'PQL1', subject: 'Vazamento', ambientes: ['banheiro'], andar: 'nao-informado' })).toBe('PQL1 - Banheiro - Vazamento');
  });

  it('sem ambientes: Sede - Assunto; sem sede, a parte some', () => {
    expect(nomeDaOs({ sede: 'PQL1', subject: 'Goteira' })).toBe('PQL1 - Goteira');
    expect(nomeDaOs({ sede: '', subject: 'Goteira', ambientes: ['sala'], andar: '1' })).toBe('Sala - 1º andar - Goteira');
  });
});

describe('localPorExtenso e andarParaExibir', () => {
  it('rótulos do vocabulário, nada digitado', () => {
    expect(localPorExtenso(['banheiro'], '2')).toBe('Banheiro/vestiário, 2º andar');
    expect(localPorExtenso(['corredor', 'banheiro', 'sala'], 'varios')).toBe('Sala, Banheiro/vestiário e Corredor/hall, Vários andares');
    expect(localPorExtenso(['telhado'], 'nao-se-aplica')).toBe('Telhado/cobertura');
    expect(localPorExtenso(['<img src=x>'], '2')).toBe('');
    expect(andarParaExibir('nao-informado')).toBeNull();
  });
});
