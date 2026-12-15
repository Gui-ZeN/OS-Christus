import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AdicionarIcon, AlertaCirculoIcon, AtualizarIcon, AvisoIcon, CarregandoIcon, LixeiraIcon, OkIcon } from '../../components/icons/src';
import { Dialogo } from '../../components/sv/Dialogo';
import { ModalConfirmar } from '../../components/sv/ModalConfirmar';
import { acao, acaoPerigo, acaoPrincipal, campo, escolha, rotuloDoCampo } from '../../components/sv/denso';
import { fetchCatalog, type CatalogRegion, type CatalogSite } from '../../services/catalogApi';
import { createUser, deleteUser, fetchUsers, updateUser, type DirectoryUser } from '../../services/directoryApi';
import { ApiError } from '../../services/apiClient';
import { mensagemDeErro } from '../../utils/errorMessage';
import { barraDaAba, cabecaDaTabela, etiqueta, linhaBtn, linhaBtnPerigo, vazio } from './estilos';
import { Recado, type TomDoRecado } from './Recado';
import { ativo, escopoDe, fecharPorCodigo, plural, regioesInteirasDe, resolverMarcas, sedesDe } from './territorio';

/**
 * ACESSOS (F3.8): quem entra, com que papel, e que território vê. Era o `UsersView`
 * embutido em Configurações; os campos, as mensagens e as regras são os mesmos, no
 * visual `sv`, e o cadastro abre em modal.
 *
 * O que mudou de fato (adendo A12 do contrato, decisão do dono): cada região marcada diz
 * se vale INTEIRA (inclui sedes criadas depois) ou "Só: X, Y", e isso grava
 * `regioesInteiras`. Cadastro antigo, sem o campo, aparece como o servidor o lê hoje
 * (`regioesInteirasDe`) e só ganha o campo quando o Admin salva.
 *
 * ⚠️ O erro de salvar mora DENTRO do modal (achado A-UI do `auditor`, 03/12): fora dele
 * ficava atrás do fundo escuro e o Admin via o modal parado sem saber que o servidor recusou.
 */
type Papel = 'Admin' | 'Gestor' | 'Usuario';
type Usuario = DirectoryUser & { regioesInteiras?: string[] | null };

interface Formulario {
  id?: string;
  name: string;
  /** '' = o cadastro veio com um papel que não existe mais (ver `papelDesconhecido`). */
  role: Papel | '';
  /** O papel gravado que a tela não reconhece (ex.: 'Diretor', aposentado em 04/12/2026). */
  papelDesconhecido: string | null;
  email: string;
  status: 'Ativo' | 'Inativo';
  regionIds: string[];
  siteIds: string[];
  regioesInteiras: string[];
  avisoDeChuva: boolean;
}

const PAPEIS: Array<{ value: Papel; label: string; description: string }> = [
  { value: 'Admin', label: 'Admin', description: 'Acesso administrativo amplo ao sistema.' },
  { value: 'Gestor', label: 'Gestor', description: 'Gerencia OS e catálogo técnico, sem acessos administrativos sensíveis.' },
  { value: 'Usuario', label: 'Usuário', description: 'Acesso operacional restrito às sedes vinculadas.' },
];

const VAZIO: Formulario = {
  name: '',
  role: 'Usuario',
  papelDesconhecido: null,
  email: '',
  status: 'Ativo',
  regionIds: [],
  siteIds: [],
  regioesInteiras: [],
  avisoDeChuva: false,
};

type CampoDoTerritorio = 'regionIds' | 'siteIds' | 'regioesInteiras';
/** A recusa do salvar. Com `naoResolvidas`, o /api/users disse QUAIS marcas não casam com o catálogo. */
interface Falha {
  texto: string;
  campo?: CampoDoTerritorio;
  naoResolvidas?: string[];
}

const emailEntregavel = (valor: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(valor.trim());

function formularioDe(user: Usuario, regioes: CatalogRegion[], sedes: CatalogSite[]): Formulario {
  // ⚠️ Papel desconhecido NÃO vira 'Usuario' calado (R7 do seguranca, 04/12/2026).
  const conhecido = PAPEIS.some(p => p.value === user.role);
  // As marcas entram resolvidas como o servidor as lê (id, código ou nome; `resolverMarcas`):
  // a região gravada pelo código aparece marcada, e não como "não existe mais" (auditor,
  // F3.8). O que não casa com nada fica como está, para o Admin ver e tirar.
  const reg = resolverMarcas(user.regionIds, regioes);
  // Fechadas por código (a BN de duas metades é um lugar só): é o que o servidor grava.
  const sit = resolverMarcas(user.siteIds, sedes);
  sit.ids = fecharPorCodigo(sit.ids, sedes);
  // Sede marcada cuja região não está no cadastro: a região entra, só por aquela sede
  // (era o que o "marcar sede" antigo fazia). Não muda o que a pessoa vê.
  const regionIds = [...reg.ids];
  for (const s of sedes) if (sit.ids.includes(s.id) && !regionIds.includes(s.regionId)) regionIds.push(s.regionId);
  regionIds.push(...reg.naoResolvidas);
  const siteIds = [...sit.ids, ...sit.naoResolvidas];
  return {
    id: user.id,
    name: user.name,
    role: conhecido ? (user.role as Papel) : '',
    papelDesconhecido: conhecido ? null : String(user.role ?? ''),
    email: user.email,
    status: user.status === 'Inativo' ? 'Inativo' : 'Ativo',
    regionIds,
    siteIds,
    regioesInteiras: regioesInteirasDe(user, regioes, sedes),
    avisoDeChuva: user.avisoDeChuva === true,
  };
}

export function AbaAcessos() {
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [regioes, setRegioes] = useState<CatalogRegion[]>([]);
  const [sedes, setSedes] = useState<CatalogSite[]>([]);
  const [carga, setCarga] = useState<'carregando' | 'ok' | 'falha'>('carregando');
  const [modal, setModal] = useState<Formulario | null>(null);
  const [excluir, setExcluir] = useState<Usuario | null>(null);
  const [recado, setRecado] = useState<{ tom: TomDoRecado; texto: string } | null>(null);

  const carregar = async () => {
    setCarga('carregando');
    try {
      const [remotos, catalogo] = await Promise.all([fetchUsers(), fetchCatalog({ incluirInativos: true })]);
      setUsuarios(remotos as Usuario[]);
      setRegioes(catalogo.regions);
      setSedes(catalogo.sites);
      setCarga('ok');
    } catch {
      setCarga('falha');
    }
  };

  useEffect(() => {
    void carregar();
  }, []);

  const regiaoPorId = useMemo(() => new Map(regioes.map(r => [r.id, r])), [regioes]);
  const sedePorId = useMemo(() => new Map(sedes.map(s => [s.id, s])), [sedes]);

  const resumoDoTerritorio = (u: Usuario) => {
    if (u.role === 'Admin') return 'Todas as sedes (Admin)';
    // Resolvido como o servidor resolve (id, código ou nome).
    const e = escopoDe(u, regioes, sedes);
    const partes = e.regioes.map(rid => {
      const r = regiaoPorId.get(rid);
      const cod = r?.code || r?.name || rid;
      if (e.inteiras.includes(rid)) return `${cod} inteira`;
      const so = e.sedesMarcadas.map(id => sedePorId.get(id)).filter(s => s?.regionId === rid).map(s => s!.code || s!.name);
      return `${cod}: ${so.length ? so.join(', ') : 'nenhuma sede'}`;
    });
    // Sedes marcadas fora das regiões do cadastro.
    const soltas = e.sedesMarcadas.filter(id => !e.regioes.includes(sedePorId.get(id)?.regionId || '')).map(id => sedePorId.get(id)?.code || id);
    if (soltas.length) partes.push(soltas.join(', '));
    const fantasmas = [...resolverMarcas(u.regionIds, regioes).naoResolvidas, ...resolverMarcas(u.siteIds, sedes).naoResolvidas];
    if (fantasmas.length) partes.push(`${fantasmas.join(', ')} (não existe no catálogo)`);
    return partes.length ? partes.join(' · ') : 'Nenhum território: não vê OS de sede nenhuma';
  };

  const ativos = usuarios.filter(u => u.status === 'Ativo').length;
  const multissede = usuarios.filter(u => (u.siteIds || []).length > 1).length;

  const salvar = async (f: Formulario): Promise<Falha | void> => {
    if (!emailEntregavel(f.email)) {
      return { texto: 'Informe um e-mail completo, com domínio válido. Exemplo: nome@empresa.com.br. E-mails como usuario@px não recebem convite de senha.' };
    }
    const payload: Usuario = {
      // Cadastro novo vai sem id: quem gera é o servidor (03/12/2026).
      id: f.id || '',
      name: f.name.trim(),
      role: f.role,
      email: f.email.trim().toLowerCase(),
      status: f.status,
      regionIds: f.regionIds,
      siteIds: f.siteIds,
      regioesInteiras: f.regioesInteiras.filter(id => f.regionIds.includes(id)),
      active: f.status === 'Ativo',
      avisoDeChuva: f.avisoDeChuva,
    };
    setRecado(null);
    try {
      if (f.id) {
        const anterior = usuarios.find(u => u.id === f.id);
        const emailMudou = !!anterior && anterior.email.trim().toLowerCase() !== payload.email;
        const result = await updateUser(f.id, payload);
        if (result?.authUid) payload.authUid = result.authUid as string;
        setUsuarios(lista => lista.map(u => (u.id === f.id ? { ...u, ...payload } : u)));
        // Trocar o e-mail invalida a senha antiga e manda um código novo (12/2026).
        if (result?.passwordEmailSent === true) {
          setRecado({ tom: 'ok', texto: 'Usuário atualizado. Como o e-mail mudou, a senha antiga deixou de valer e um código novo foi enviado (vale 48 horas).' });
        } else if (result?.passwordEmailSent === false) {
          setRecado({ tom: 'aviso', texto: `Usuário atualizado, mas o código novo não foi enviado: ${result?.passwordEmailError || 'falha desconhecida'}. A pessoa pode pedir outro no "Esqueci minha senha" do login.` });
        } else if (emailMudou) {
          setRecado({ tom: 'aviso', texto: 'Usuário atualizado. Como o e-mail mudou, a senha antiga deixou de valer. O cadastro está inativo, então nenhum código foi enviado: ao reativar, a pessoa pede um no "Esqueci minha senha" do login.' });
        } else {
          setRecado({ tom: 'ok', texto: 'Usuário atualizado com sucesso.' });
        }
      } else {
        const result = await createUser(payload);
        if (result?.id) payload.id = result.id;
        if (result?.authUid) payload.authUid = result.authUid as string;
        setUsuarios(lista => [...lista, payload].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')));
        if (result?.passwordEmailSent) {
          setRecado({ tom: 'ok', texto: 'Usuário criado. O código de acesso foi enviado para o e-mail dele e vale 48 horas.' });
        } else if (payload.status === 'Ativo') {
          setRecado({ tom: 'aviso', texto: `Usuário criado, mas o código de acesso não foi enviado: ${result?.passwordEmailError || 'falha desconhecida'}. A pessoa pode pedir outro no "Esqueci minha senha" do login.` });
        } else {
          setRecado({ tom: 'aviso', texto: 'Usuário criado como inativo. O código de acesso não foi enviado.' });
        }
      }
      setModal(null);
    } catch (error) {
      const dados = error instanceof ApiError ? (error.dados as { campo?: CampoDoTerritorio; naoResolvidas?: unknown } | null) : null;
      return {
        texto: mensagemDeErro(error, 'Não foi possível salvar o usuário.'),
        campo: dados?.campo,
        naoResolvidas: Array.isArray(dados?.naoResolvidas) ? dados!.naoResolvidas.map(String) : undefined,
      };
    }
  };

  const corpo = () => {
    if (carga === 'carregando') {
      return (
        <div role="status" className="inline-flex items-center gap-2 px-[18px] py-11 text-[15px] text-sv-tinta-2 max-md:px-3">
          <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />
          Carregando usuários…
        </div>
      );
    }
    if (carga === 'falha') {
      return (
        <div role="alert" className={vazio}>
          <b className="inline-flex items-center gap-2 text-[18px] text-sv-vermelho">
            <AlertaCirculoIcon size={20} />
            Os cadastros não carregaram.
          </b>
          <span>Nada foi alterado. Enquanto a lista não carrega, criar e editar ficam travados.</span>
          <button type="button" className={`${acao} mt-2`} onClick={() => void carregar()}>
            <AtualizarIcon size={16} />
            Tentar de novo
          </button>
        </div>
      );
    }
    if (usuarios.length === 0) {
      return (
        <div className={vazio}>
          <b className="text-[18px] text-sv-tinta">Nenhum usuário cadastrado até o momento.</b>
          <span>Cada pessoa entra com papel e território. O sistema manda por e-mail o código para ela criar a própria senha.</span>
        </div>
      );
    }
    return (
      <table className="w-full max-w-[1200px] border-collapse">
        <thead className="max-md:hidden">
          <tr>
            <th scope="col" className={`${cabecaDaTabela} pl-[18px]`}>
              Usuário
            </th>
            <th scope="col" className={cabecaDaTabela}>
              Papel
            </th>
            <th scope="col" className={cabecaDaTabela}>
              Território
            </th>
            <th scope="col" className={cabecaDaTabela}>
              <span className="sr-only">Ações</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {usuarios.map(u => (
            <tr
              key={u.id}
              data-usuario={u.id}
              className="group bg-sv-placa max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:border-b max-md:border-sv-regua"
            >
              <td className="border-b border-sv-regua py-2 pl-[18px] pr-2 align-top max-md:border-0 max-md:pl-3">
                <div className="flex flex-wrap items-center gap-2 font-semibold [overflow-wrap:anywhere]">
                  {u.name}
                  {u.status === 'Inativo' && <span className={etiqueta}>inativo</span>}
                </div>
                <div className="text-[13px] text-sv-tinta-2 [overflow-wrap:anywhere]">{u.email}</div>
              </td>
              <td className="whitespace-nowrap border-b border-sv-regua px-2 py-2 align-top max-md:col-span-2 max-md:row-start-2 max-md:border-0 max-md:px-3 max-md:py-0">
                {PAPEIS.find(p => p.value === u.role)?.label || u.role || '—'}
              </td>
              <td className="border-b border-sv-regua px-2 py-2 align-top text-[13.5px] text-sv-tinta-2 max-md:col-span-2 max-md:row-start-3 max-md:border-0 max-md:px-3 max-md:pb-2">
                {resumoDoTerritorio(u)}
              </td>
              <td className="w-[1%] whitespace-nowrap border-b border-sv-regua py-1.5 pr-3.5 text-right align-top max-md:col-start-2 max-md:row-start-1 max-md:border-0 max-md:pr-2">
                <button type="button" className={linhaBtn} aria-label={`Editar ${u.name}`} onClick={() => setModal(formularioDe(u, regioes, sedes))}>
                  Editar
                </button>
                <button type="button" className={linhaBtnPerigo} aria-label={`Excluir ${u.name}`} onClick={() => setExcluir(u)}>
                  Excluir
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <div role="toolbar" aria-label="Usuários" className={barraDaAba}>
        {carga === 'ok' && (
          <span className="mr-2 font-semibold tabular-nums">
            {plural(usuarios.length, 'cadastro', 'cadastros')} · {plural(ativos, 'ativo', 'ativos')} ·{' '}
            {plural(usuarios.length - ativos, 'inativo', 'inativos')} · {plural(multissede, 'com mais de uma sede', 'com mais de uma sede')}
          </span>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-1.5 max-md:ml-0">
          <button type="button" className={acaoPrincipal} disabled={carga !== 'ok'} onClick={() => setModal({ ...VAZIO })}>
            <AdicionarIcon size={16} />
            Novo usuário
          </button>
        </div>
      </div>
      <div aria-live="polite">
        {recado && (
          <div className="border-b border-sv-regua px-[18px] py-2 max-md:px-3">
            <Recado tom={recado.tom} onFechar={() => setRecado(null)}>
              {recado.texto}
            </Recado>
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto pb-6">{corpo()}</div>

      {modal && (
        <ModalDoUsuario
          key={modal.id || 'novo'}
          inicial={modal}
          regioes={regioes}
          sedes={sedes}
          onSalvar={salvar}
          onFechar={() => setModal(null)}
        />
      )}
      {excluir && (
        <ModalConfirmar
          titulo={`Excluir ${excluir.name}?`}
          rotulo={
            <>
              <LixeiraIcon size={16} />
              Excluir usuário
            </>
          }
          verboDoErro="Não excluiu."
          onConfirmar={async () => {
            try {
              await deleteUser(excluir.id);
            } catch (error) {
              return mensagemDeErro(error, 'Não foi possível excluir o usuário.');
            }
            setUsuarios(lista => lista.filter(u => u.id !== excluir.id));
            setExcluir(null);
            setRecado({ tom: 'ok', texto: `${excluir.name} foi excluído.` });
          }}
          onFechar={() => setExcluir(null)}
        >
          <p>Essa ação remove o cadastro e também tenta remover o acesso no Firebase Auth.</p>
          <p>
            <b>{excluir.name}</b> · {excluir.email}
          </p>
        </ModalConfirmar>
      )}
    </div>
  );
}

/**
 * O CADASTRO DA PESSOA, em modal. O território é por região: marcar a região, e dizer se
 * ela vale inteira ou só por algumas sedes (adendo A12).
 */
function ModalDoUsuario({
  inicial,
  regioes,
  sedes,
  onSalvar,
  onFechar,
}: {
  inicial: Formulario;
  regioes: CatalogRegion[];
  sedes: CatalogSite[];
  onSalvar: (f: Formulario) => Promise<Falha | void>;
  onFechar: () => void;
}) {
  const [f, setF] = useState<Formulario>(inicial);
  const [erro, setErro] = useState<Falha | null>(null);
  const [ocupado, setOcupado] = useState(false);
  /** A última sede de uma região "só por sedes", esperando confirmação para sair. */
  const [ultima, setUltima] = useState<CatalogSite | null>(null);
  const emCurso = useRef(false);
  const id = useId();
  const editando = Boolean(inicial.id);
  const podeSalvar = Boolean(f.name.trim() && f.email.trim() && f.role);

  // Desativada some da lista, a não ser que já esteja no cadastro.
  const regioesDaLista = regioes.filter(r => ativo(r) || f.regionIds.includes(r.id));
  const sedesDaRegiao = (rid: string) => sedesDe(rid, sedes).filter(s => ativo(s) || f.siteIds.includes(s.id));

  const alternarRegiao = (rid: string) =>
    setF(atual => {
      if (atual.regionIds.includes(rid)) {
        const daRegiao = new Set(sedes.filter(s => s.regionId === rid).map(s => s.id));
        return {
          ...atual,
          regionIds: atual.regionIds.filter(x => x !== rid),
          regioesInteiras: atual.regioesInteiras.filter(x => x !== rid),
          siteIds: atual.siteIds.filter(x => !daRegiao.has(x)),
        };
      }
      // Região marcada nasce inteira: é o que "marcar a região" sempre quis dizer.
      return { ...atual, regionIds: [...atual.regionIds, rid], regioesInteiras: [...atual.regioesInteiras, rid] };
    });

  const escolherModo = (rid: string, inteira: boolean) =>
    setF(atual => {
      if (inteira) {
        // Inteira já inclui todas: as sedes marcadas dela sairiam redundantes do cadastro.
        const daRegiao = new Set(sedes.filter(s => s.regionId === rid).map(s => s.id));
        return {
          ...atual,
          regioesInteiras: atual.regioesInteiras.includes(rid) ? atual.regioesInteiras : [...atual.regioesInteiras, rid],
          siteIds: atual.siteIds.filter(x => !daRegiao.has(x)),
        };
      }
      return { ...atual, regioesInteiras: atual.regioesInteiras.filter(x => x !== rid) };
    });

  /**
   * ⚠️ SEDES COM O MESMO CÓDIGO ANDAM JUNTAS (a BN: `bn` no Colégio e `bn-uni` na
   * Universidade, decisão do dono de 15/12). O servidor fecha o cadastro por código ao
   * gravar; se a tela marcasse só uma, o cadastro voltaria com as duas, e desmarcar só uma
   * não tiraria nada. A região da outra metade entra no cadastro "só por sedes".
   */
  const doMesmoLugar = (s: CatalogSite) => fecharPorCodigo([s.id], sedes) as string[];
  const tirarSede = (sid: string) => {
    const grupo = doMesmoLugar(sedes.find(x => x.id === sid) || { id: sid, code: '', name: '', regionId: '' });
    setF(atual => ({ ...atual, siteIds: atual.siteIds.filter(x => !grupo.includes(x)) }));
  };

  /**
   * ⚠️ MARCA QUE NÃO EXISTE MAIS NO CATÁLOGO APARECE, E SÓ SAI PELA MÃO DO ADMIN (F3.8). O
   * servidor recusa salvar enquanto ela estiver no cadastro (400 com `naoResolvidas`), e
   * a lista de regiões e sedes acima não a mostra, porque ela não está no catálogo.
   * Descartá-la calada mudaria o que a pessoa vê: sem a sede fantasma, um cadastro antigo
   * passaria a ter a região inteira. Tirar daqui não abre região nenhuma: o cadastro sai
   * com `regioesInteiras` explícito.
   */
  const idsDeRegiao = new Set(regioes.map(r => r.id));
  const idsDeSede = new Set(sedes.map(s => s.id));
  const soltas: Array<{ campo: CampoDoTerritorio; valor: string }> = [
    ...f.regionIds.filter(id => !idsDeRegiao.has(id)).map(valor => ({ campo: 'regionIds' as const, valor })),
    ...f.siteIds.filter(id => !idsDeSede.has(id)).map(valor => ({ campo: 'siteIds' as const, valor })),
  ];
  if (erro?.campo && erro.naoResolvidas) {
    const lista = erro.campo === 'regionIds' ? f.regionIds : erro.campo === 'siteIds' ? f.siteIds : f.regioesInteiras;
    for (const valor of erro.naoResolvidas) {
      if (lista.includes(valor) && !soltas.some(x => x.campo === erro.campo && x.valor === valor)) soltas.push({ campo: erro.campo, valor });
    }
  }
  const tirarMarca = ({ campo, valor }: { campo: CampoDoTerritorio; valor: string }) =>
    setF(atual => ({
      ...atual,
      regionIds: campo === 'regionIds' ? atual.regionIds.filter(x => x !== valor) : atual.regionIds,
      siteIds: campo === 'siteIds' ? atual.siteIds.filter(x => x !== valor) : atual.siteIds,
      regioesInteiras: campo !== 'siteIds' ? atual.regioesInteiras.filter(x => x !== valor) : atual.regioesInteiras,
    }));
  const nomeDoCampo: Record<CampoDoTerritorio, string> = { regionIds: 'região', siteIds: 'sede', regioesInteiras: 'região inteira' };

  const alternarSede = (s: CatalogSite) => {
    const grupo = doMesmoLugar(s);
    if (!f.siteIds.includes(s.id)) {
      const regioesDoGrupo = grupo.map(id => sedes.find(x => x.id === id)?.regionId).filter((r): r is string => Boolean(r));
      setF(atual => ({
        ...atual,
        siteIds: [...new Set([...atual.siteIds, ...grupo])],
        regionIds: [...new Set([...atual.regionIds, ...regioesDoGrupo])],
      }));
      return;
    }
    const restantes = f.siteIds.filter(x => !grupo.includes(x) && sedes.find(y => y.id === x)?.regionId === s.regionId);
    // ⚠️ A ÚLTIMA SEDE PEDE CONFIRMAÇÃO (A12): sem nenhuma, a região "só por sedes" não
    // mostra OS nenhuma. Quase sempre quem desmarca queria a região inteira.
    if (restantes.length === 0) setUltima(s);
    else tirarSede(s.id);
  };

  const salvar = async () => {
    if (emCurso.current || !podeSalvar) return;
    emCurso.current = true;
    setOcupado(true);
    setErro(null);
    try {
      const falha = await onSalvar(f);
      if (falha) setErro(falha);
    } finally {
      emCurso.current = false;
      setOcupado(false);
    }
  };

  const regiaoDaUltima = ultima ? regioes.find(r => r.id === ultima.regionId) : undefined;

  return (
    <>
    <Dialogo
      titulo={editando ? 'Editar usuário' : 'Novo usuário'}
      subtitulo={
        editando
          ? 'Atualize papel e território. A senha é só da pessoa: se ela esqueceu, pede um código no login.'
          : 'Cadastre a pessoa com papel e território. O sistema envia por e-mail um código para ela criar a própria senha.'
      }
      onFechar={onFechar}
      ocupado={ocupado}
      largura="w-[min(720px,calc(100vw-32px))]"
    >
      <div className="grid gap-3.5">
        <div role="alert">
          {erro && (
            <div className="flex items-start gap-2.5 rounded-[3px] border-2 border-sv-vermelho px-3 py-2.5 text-[13.5px]">
              <AlertaCirculoIcon size={20} className="shrink-0 text-sv-vermelho" />
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <b className="block text-sv-vermelho">Não salvou.</b>
                {erro.texto}
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 max-md:grid-cols-1">
          <div className="grid content-start gap-1.5">
            <label htmlFor={`${id}-nome`} className={rotuloDoCampo}>
              Nome
            </label>
            <input id={`${id}-nome`} data-foco-inicial value={f.name} onChange={e => setF(a => ({ ...a, name: e.target.value }))} className={campo} />
          </div>
          <div className="grid content-start gap-1.5">
            <label htmlFor={`${id}-email`} className={rotuloDoCampo}>
              E-mail
            </label>
            <input id={`${id}-email`} type="email" value={f.email} onChange={e => setF(a => ({ ...a, email: e.target.value }))} className={campo} />
          </div>
          <div className="grid content-start gap-1.5">
            <label htmlFor={`${id}-papel`} className={rotuloDoCampo}>
              Papel
            </label>
            <select
              id={`${id}-papel`}
              value={f.role}
              aria-invalid={f.role === '' || undefined}
              aria-describedby={`${id}-papel-dica`}
              onChange={e => setF(a => ({ ...a, role: e.target.value as Papel }))}
              className={`${campo} aria-invalid:border-sv-vermelho`}
            >
              {f.role === '' && (
                <option value="" disabled>
                  Escolha um papel
                </option>
              )}
              {PAPEIS.map(p => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
            <span id={`${id}-papel-dica`} className="text-[12.5px] text-sv-tinta-2">
              {f.role === ''
                ? `O papel “${f.papelDesconhecido || '(vazio)'}” não existe mais: escolha um papel para salvar.`
                : PAPEIS.find(p => p.value === f.role)?.description}
            </span>
          </div>
          <div className="grid content-start gap-1.5">
            <label htmlFor={`${id}-status`} className={rotuloDoCampo}>
              Status
            </label>
            <select
              id={`${id}-status`}
              value={f.status}
              onChange={e => setF(a => ({ ...a, status: e.target.value as Formulario['status'] }))}
              className={campo}
            >
              <option value="Ativo">Ativo</option>
              <option value="Inativo">Inativo</option>
            </select>
          </div>
        </div>

        {/* O AVISO DE CHUVA SAIU DA VARIÁVEL DE AMBIENTE (`RAIN_ALERT_TO`): quem administra
            decide quem recebe, sem deploy. */}
        <label className="flex cursor-pointer items-start gap-2.5 rounded-[3px] border-[1.5px] border-sv-tinta-3 px-3 py-2.5 hover:bg-sv-chao">
          <input
            type="checkbox"
            checked={f.avisoDeChuva}
            onChange={e => setF(a => ({ ...a, avisoDeChuva: e.target.checked }))}
            className="mt-0.5 h-4 w-4 shrink-0"
          />
          <span className="min-w-0">
            <span className="block font-semibold">Recebe o aviso de chuva</span>
            <span className="block text-[13px] text-sv-tinta-2">
              Um e-mail quando começa a chover em Fortaleza, para conferir goteiras. Chega a qualquer hora, inclusive de madrugada: só marque
              para quem quer ser avisado assim.
            </span>
          </span>
        </label>

        <fieldset className="grid gap-2 border-0 p-0">
          <legend className={`${rotuloDoCampo} mb-1`}>Território</legend>
          <p className="text-[12.5px] text-sv-tinta-2">
            {f.role === 'Admin'
              ? 'O Admin vê todas as sedes: o território não muda nada para ele.'
              : 'Marque a região. Inteira, a pessoa vê também as sedes criadas depois; só por sedes, vê apenas as marcadas.'}
          </p>
          {soltas.length > 0 && (
            <div className="grid gap-1.5 rounded-[3px] border-2 border-sv-vermelho px-2.5 py-2" aria-label="Marcas que não existem no catálogo" role="group">
              <p className="flex items-start gap-1.5 text-[13.5px] font-semibold">
                <AvisoIcon size={16} className="mt-0.5 shrink-0 text-sv-vermelho" />
                <span>
                  {soltas.length === 1 ? 'Uma marca deste cadastro não existe mais' : `${soltas.length} marcas deste cadastro não existem mais`} no
                  catálogo. Enquanto ela{soltas.length === 1 ? '' : 's'} estiver{soltas.length === 1 ? '' : 'em'} aqui, o cadastro não salva.
                </span>
              </p>
              <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                {soltas.map(m => (
                  <li
                    key={`${m.campo}:${m.valor}`}
                    className="inline-flex min-h-7 items-center gap-1.5 rounded-[3px] border-[1.5px] border-sv-regua-forte pl-2 text-[13.5px] [overflow-wrap:anywhere]"
                  >
                    <span>
                      <b className="font-semibold">{m.valor}</b> <span className="text-sv-tinta-2">({nomeDoCampo[m.campo]} que não existe mais no catálogo)</span>
                    </span>
                    <button type="button" className={linhaBtn} aria-label={`Tirar ${m.valor} do cadastro`} onClick={() => tirarMarca(m)}>
                      Tirar
                    </button>
                  </li>
                ))}
              </ul>
              <p className="text-[12.5px] text-sv-tinta-2">Tirar a marca não abre região inteira: as regiões continuam como estão escolhidas abaixo.</p>
            </div>
          )}
          {regioesDaLista.length === 0 && <span className="text-[13px] text-sv-tinta-2">Nenhuma região cadastrada (Território).</span>}
          <ul className="m-0 grid list-none gap-1.5 p-0">
            {regioesDaLista.map(r => {
              const marcada = f.regionIds.includes(r.id);
              const inteira = f.regioesInteiras.includes(r.id);
              const lista = sedesDaRegiao(r.id);
              const marcadasAqui = lista.filter(s => f.siteIds.includes(s.id));
              const nome = `${id}-modo-${r.id}`;
              return (
                <li key={r.id} className={`rounded-[3px] border-[1.5px] ${marcada ? 'border-sv-regua-forte' : 'border-sv-regua'} px-2.5 py-1.5`}>
                  <label className="flex min-h-7 cursor-pointer items-center gap-2">
                    <input type="checkbox" className="h-4 w-4 shrink-0" checked={marcada} onChange={() => alternarRegiao(r.id)} />
                    <span className="font-semibold">{r.name}</span>
                    <span className="text-[13px] text-sv-tinta-2">{r.code}</span>
                    {!ativo(r) && <span className={etiqueta}>desativada</span>}
                  </label>
                  {marcada && (
                    <div role="radiogroup" aria-label={`Como vale ${r.name}`} className="ml-6 mt-1 grid gap-1">
                      <label className="flex min-h-7 cursor-pointer items-center gap-2 text-[14px]">
                        <input type="radio" name={nome} className="h-4 w-4 shrink-0" checked={inteira} onChange={() => escolherModo(r.id, true)} />
                        Região inteira <span className="text-sv-tinta-2">(inclui sedes futuras)</span>
                      </label>
                      <label className="flex min-h-7 cursor-pointer items-center gap-2 text-[14px]">
                        <input type="radio" name={nome} className="h-4 w-4 shrink-0" checked={!inteira} onChange={() => escolherModo(r.id, false)} />
                        <span className="[overflow-wrap:anywhere]">
                          Só: {marcadasAqui.length ? marcadasAqui.map(s => s.code || s.name).join(', ') : <i className="not-italic text-sv-tinta-2">nenhuma sede marcada</i>}
                        </span>
                      </label>
                      {!inteira && (
                        <div className="flex flex-wrap gap-1 pb-1 pl-6">
                          {lista.length === 0 && <span className="text-[13px] text-sv-tinta-2">Esta região ainda não tem sedes.</span>}
                          {lista.map(s => (
                            <button
                              key={s.id}
                              type="button"
                              aria-pressed={f.siteIds.includes(s.id)}
                              className={escolha}
                              title={s.name}
                              onClick={() => alternarSede(s)}
                            >
                              {f.siteIds.includes(s.id) && <OkIcon size={14} />}
                              {s.code || s.name}
                            </button>
                          ))}
                          {marcadasAqui.length === 0 && lista.length > 0 && (
                            <span className="flex basis-full items-start gap-1.5 pt-1 text-[13px] font-semibold text-sv-tinta">
                              <AvisoIcon size={14} className="mt-0.5 shrink-0" />
                              Sem sede marcada, a pessoa não vê nenhuma OS desta região.
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </fieldset>
      </div>

      <div className="-mx-[18px] -mb-4 mt-4 flex flex-wrap items-center justify-end gap-1.5 border-t border-sv-regua px-[18px] py-3">
        <button
          type="button"
          className={`${acao} aria-disabled:cursor-wait aria-disabled:opacity-60`}
          aria-disabled={ocupado || undefined}
          onClick={() => {
            if (!ocupado) onFechar();
          }}
        >
          Cancelar
        </button>
        <button
          type="button"
          className={`${acaoPrincipal} aria-disabled:cursor-wait aria-disabled:opacity-80`}
          aria-disabled={ocupado || undefined}
          disabled={!podeSalvar}
          onClick={() => void salvar()}
        >
          {ocupado ? <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" /> : <OkIcon size={16} />}
          {ocupado ? 'Salvando…' : editando ? 'Salvar alterações' : 'Criar usuário'}
        </button>
      </div>
    </Dialogo>

      {ultima && regiaoDaUltima && (
        <Dialogo titulo={`Desmarcar ${ultima.code || ultima.name}?`} onFechar={() => setUltima(null)} largura="w-[min(460px,calc(100vw-32px))]">
          <div className="grid gap-2 text-[14px] text-sv-tinta-2">
            <p>
              É a última sede marcada de <b className="text-sv-tinta">{regiaoDaUltima.name}</b>. Sem nenhuma, a pessoa deixa de ver as OS desta
              região.
            </p>
            <p>Se ela deve ver a região toda, inclusive sedes criadas depois, escolha “Região inteira”.</p>
          </div>
          <div className="-mx-[18px] -mb-4 mt-4 flex flex-wrap justify-end gap-1.5 border-t border-sv-regua px-[18px] py-3">
            <button type="button" data-foco-inicial className={acao} onClick={() => setUltima(null)}>
              Cancelar
            </button>
            <button
              type="button"
              className={acao}
              onClick={() => {
                escolherModo(regiaoDaUltima.id, true);
                setUltima(null);
              }}
            >
              Região inteira
            </button>
            <button
              type="button"
              className={acaoPerigo}
              onClick={() => {
                tirarSede(ultima.id);
                setUltima(null);
              }}
            >
              Desmarcar mesmo assim
            </button>
          </div>
        </Dialogo>
      )}
    </>
  );
}
