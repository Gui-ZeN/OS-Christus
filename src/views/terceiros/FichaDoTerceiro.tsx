import { useState, type ReactNode } from 'react';
import { suspensaVigente } from '../../../api/_lib/estadoDaOs.js';
import { ETAPA, etapaDe } from '../../../api/_lib/etapas.js';
import {
  AbrirForaIcon,
  AdicionarIcon,
  AvisoIcon,
  CarregandoIcon,
  CopiarIcon,
  EmailIcon,
  FecharIcon,
  MaletaIcon,
  MensagemIcon,
  SetaDireitaIcon,
  TelefoneIcon,
} from '../../components/icons/src';
import { foco } from '../../components/sv/estilos';
import { isTicketOpen } from '../../constants/ticketLifecycle';
import type { CatalogSite } from '../../services/catalogApi';
import type { DirectoryVendor } from '../../services/directoryApi';
import type { Ticket } from '../../types';
import { coerceDate } from '../../utils/date';
import { bloqueioParaAvancar } from '../../utils/statusChangeGuard';
import { getTicketSiteLabel } from '../../utils/ticketTerritory';
import { linkDoWhatsApp, tipoDoNumero } from './contato';
import {
  acao,
  acaoPerigo,
  acaoPrincipal,
  botaoIcone,
  linkBotao,
  sinal,
  sinalTracejado,
} from './estilos';
import { FormularioDoTerceiro, type CampoDoTerceiro, type RascunhoDoTerceiro } from './FormularioDoTerceiro';

/**
 * A rampa "sem andamento" da Gestão: o mesmo `IDLE_WITH_OWNER_DAYS` de
 * `api/_lib/operationalAttention.js`. Copiado, e não importado, porque aquele módulo
 * puxa `firebase-admin` (via `dates.js`) para dentro do pacote do navegador.
 */
const SEM_ANDAMENTO_DIAS = 7;
const FUSO = 'America/Fortaleza';

const diaMes = (data: Date) => data.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: FUSO });
export const hojeNoFuso = () => new Date().toLocaleDateString('pt-BR', { timeZone: FUSO });
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** "qui 03/12 · 07:30", no fuso de Fortaleza. */
export function quandoDaVisita(data: Date) {
  const partes = new Intl.DateTimeFormat('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: FUSO,
  }).formatToParts(data);
  const p = (tipo: Intl.DateTimeFormatPartTypes) => partes.find(parte => parte.type === tipo)?.value || '';
  return `${p('weekday').replace('.', '')} ${p('day')}/${p('month')} · ${p('hour')}:${p('minute')}`;
}

export interface LinhaDeOs {
  ticket: Ticket;
  sede: string;
  local: string;
  etapa: string;
  dias: number;
  travada: boolean;
  semAndamento: boolean;
  proxima: string | null;
}

export function linhaDaOs(ticket: Ticket, sites: CatalogSite[], agora: Date): LinhaDeOs {
  const etapa = etapaDe(ticket.status) as string;
  const desde = coerceDate(ticket.stageEnteredAt, ticket.time);
  const dias = Math.max(0, Math.floor((agora.getTime() - desde.getTime()) / 86_400_000));
  const proxima = ticket.nextAction?.what
    ? `${ticket.nextAction.what}${ticket.nextAction.dueAt ? ` · ${diaMes(coerceDate(ticket.nextAction.dueAt))}` : ''}`
    : null;
  return {
    ticket,
    sede: getTicketSiteLabel(ticket, sites),
    local: [ticket.sector, ticket.location].map(parte => String(parte || '').trim()).filter(Boolean).join(', '),
    etapa,
    dias,
    travada: isTicketOpen(ticket.status) && Boolean(bloqueioParaAvancar(ticket)),
    semAndamento:
      isTicketOpen(ticket.status) && etapa !== ETAPA.NOVA && !suspensaVigente(ticket, agora) && dias >= SEM_ANDAMENTO_DIAS,
    proxima,
  };
}

/** Travadas primeiro, depois as paradas há mais tempo: é a ordem de quem vai cobrar. */
export const ordenarLinhas = (linhas: LinhaDeOs[]) =>
  [...linhas].sort((a, b) => Number(b.travada) - Number(a.travada) || b.dias - a.dias);

/** O texto que vai para a conversa com o terceiro: uma OS por linha. */
export function textoParaWhatsApp(nome: string, linhas: LinhaDeOs[]) {
  return (
    `*OS abertas com ${nome}* (${linhas.length}) · ${hojeNoFuso()}\n` +
    linhas.map(l => [l.ticket.id, [l.sede, l.local].filter(Boolean).join(', '), l.etapa].filter(Boolean).join(' · ')).join('\n')
  );
}

export interface VisitaDaFicha {
  id: string;
  quando: string;
  os: string;
  onde: string;
}

function LinhaDaOs({ linha, encerrada, onAbrir }: { linha: LinhaDeOs; encerrada?: boolean; onAbrir: (id: string) => void }) {
  const { ticket } = linha;
  const fechada = encerrada && ticket.closedAt ? diaMes(coerceDate(ticket.closedAt)) : null;
  const rotulo = [
    ticket.id,
    linha.sede,
    linha.local,
    linha.etapa,
    linha.travada ? 'travada: falta classificação' : '',
    encerrada ? (fechada ? `encerrada em ${fechada}` : '') : `${plural(linha.dias, 'dia', 'dias')} nesta etapa`,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <button
      type="button"
      onClick={() => onAbrir(ticket.id)}
      aria-label={`Abrir a ${rotulo}`}
      title={ticket.subject}
      className="grid w-full grid-cols-[86px_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-0.5 border-0 border-b border-sv-regua bg-transparent py-[5px] pl-0 pr-1 text-left hover:bg-sv-chao"
    >
      <span className="row-span-2 inline-flex items-center gap-[5px] self-start pt-px font-placa text-[15px] font-bold tracking-[0.02em] tabular-nums">
        <span className="inline-flex w-3.5 shrink-0" aria-hidden="true">
          {linha.travada && (
            <span
              title="Travada: falta classificação"
              className="inline-block h-3.5 w-3.5 rounded-[2px] bg-[repeating-linear-gradient(-45deg,var(--sv-amarelo)_0_4px,var(--sv-zebra-escura)_4px_8px)]"
            />
          )}
        </span>
        {ticket.id}
      </span>
      <span className="truncate text-[13.5px]">
        <b className="font-semibold">{linha.sede}</b>
        {linha.local ? ` · ${linha.local}` : ''}
      </span>
      <span className="row-span-2 inline-flex items-center gap-1.5 justify-self-end">
        <span className="inline-flex h-[22px] items-center whitespace-nowrap rounded-[3px] border-[1.5px] border-sv-regua-forte px-1.5 font-placa text-[12px] font-bold uppercase tracking-[0.05em]">
          {linha.etapa}
        </span>
        {encerrada ? (
          <span className="min-w-9 text-center font-placa text-[14px] font-bold text-sv-tinta-2 tabular-nums">{fechada || '—'}</span>
        ) : (
          <span
            title={linha.semAndamento ? `Sem andamento há ${linha.dias} dias` : `${linha.dias} dias nesta etapa`}
            className={`inline-block min-w-9 rounded-[2px] px-1.5 py-px text-center font-placa text-[14px] font-bold tabular-nums ${
              linha.semAndamento ? 'bg-sv-amarelo text-sv-sobre-amarelo' : 'text-sv-tinta-2'
            }`}
          >
            {linha.dias}d
          </span>
        )}
      </span>
      <span className="col-start-2 truncate text-[12.5px] text-sv-tinta-2">
        {encerrada ? ticket.subject : linha.proxima || <span className="text-sv-tinta-3">sem próxima ação</span>}
      </span>
    </button>
  );
}

function Secao({ titulo, conta, extra, children, className = '' }: { titulo: string; conta?: ReactNode; extra?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`grid gap-2 border-b border-sv-regua px-4 pb-3.5 pt-3 ${className}`} aria-label={titulo}>
      <div className="flex items-baseline gap-2">
        <h3 className="text-[15px] font-semibold">{titulo}</h3>
        {conta !== undefined && <span className="text-[15px] font-semibold text-sv-tinta-2 tabular-nums">{conta}</span>}
        {extra && <span className="ml-auto">{extra}</span>}
      </div>
      {children}
    </section>
  );
}

export function FichaDoTerceiro({
  terceiro,
  os,
  visitas,
  recortado,
  especialidades,
  especialidadesCarregando,
  especialidadesFalharam,
  erroNoNome,
  erroGeral,
  salvando,
  onFechar,
  onSalvar,
  onLimparErro,
  onDesativar,
  onReativar,
  onAbrirOs,
  onVerGestao,
  onCopiar,
}: {
  terceiro: DirectoryVendor;
  /** `null` enquanto as OS carregam. */
  os: { abertas: LinhaDeOs[]; encerradas: LinhaDeOs[]; completo: boolean } | null;
  visitas: { estado: 'carregando' | 'ok' | 'falha'; lista: VisitaDaFicha[]; truncado: boolean };
  /** Quem olha não é Admin: as OS são só as do território dele. */
  recortado: boolean;
  especialidades: string[];
  especialidadesCarregando: boolean;
  especialidadesFalharam: boolean;
  erroNoNome: ReactNode;
  erroGeral: ReactNode;
  salvando: boolean;
  onFechar: () => void;
  onSalvar: (rascunho: RascunhoDoTerceiro) => Promise<boolean>;
  onLimparErro: () => void;
  onDesativar: () => void;
  onReativar: () => void;
  onAbrirOs: (id: string) => void;
  onVerGestao: () => void;
  onCopiar: (texto: string, aviso: string) => void;
}) {
  const [editando, setEditando] = useState<CampoDoTerceiro | false>(false);
  const ativo = terceiro.active !== false;
  const email = (terceiro.email || '').trim();
  const contato = (terceiro.contact || '').trim();
  const numero = tipoDoNumero(contato);
  const whatsapp = linkDoWhatsApp(contato);
  const tags = (terceiro.tags || []).filter(Boolean);

  const editar = (campo: CampoDoTerceiro) => {
    onLimparErro();
    setEditando(campo);
  };

  const abertas = os ? ordenarLinhas(os.abertas) : [];
  const texto = textoParaWhatsApp(terceiro.name, abertas);
  const recorte = recortado ? ' Só as OS do seu território.' : '';
  const fonte = (
    <p className="text-[12.5px] text-sv-tinta-2">
      Ligadas pela escolha na triagem
      {email ? (
        <>
          {' '}e, nas OS antigas, pelo e-mail <b className="font-semibold text-sv-tinta">{email}</b>.
        </>
      ) : (
        '.'
      )}
      {recorte}
    </p>
  );
  const adicionarEmail = (
    <button type="button" className={linkBotao} onClick={() => editar('email')}>
      adicionar e-mail
    </button>
  );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="grid gap-2 border-b border-sv-regua px-4 pb-3 pt-3.5">
        <div className="flex items-center gap-2">
          <MaletaIcon size={20} className="shrink-0 text-sv-tinta-2" />
          <h2 className="min-w-0 font-placa text-[28px] font-extrabold leading-[1.05] tracking-[0.01em] [overflow-wrap:anywhere]">
            {terceiro.name}
          </h2>
          <button type="button" onClick={onFechar} aria-label="Fechar a ficha (Esc)" title="Fechar (Esc)" className={`${botaoIcone} ml-auto`}>
            <FecharIcon size={16} />
          </button>
        </div>
        <p className="text-[14px] text-sv-tinta-2">{tags.length ? tags.join(' · ') : 'Sem especialidade'}</p>
        <div className="grid gap-0.5">
          <div className="flex min-h-7 items-center gap-2 text-[14px]">
            <TelefoneIcon size={16} className="shrink-0 text-sv-tinta-2" />
            {contato ? (
              <>
                <span className="tabular-nums [overflow-wrap:anywhere]">{contato}</span>
                {numero.tipo === 'fixo' && <span className="text-[12.5px] text-sv-tinta-2">fixo, sem WhatsApp</span>}
                {numero.tipo === 'sem-numero' && <span className="text-[12.5px] text-sv-tinta-2">sem número com DDD</span>}
                <button
                  type="button"
                  className={`${botaoIcone} p-1`}
                  aria-label={`Copiar o contato ${contato}`}
                  title="Copiar contato"
                  onClick={() => onCopiar(contato, `Contato copiado: ${contato}`)}
                >
                  <CopiarIcon size={16} />
                </button>
              </>
            ) : (
              <>
                <span className="text-sv-tinta-2">Sem telefone</span>
                <button type="button" className={linkBotao} onClick={() => editar('contact')}>
                  adicionar
                </button>
              </>
            )}
          </div>
          <div className="flex min-h-7 items-center gap-2 text-[14px]">
            <EmailIcon size={16} className="shrink-0 text-sv-tinta-2" />
            {email ? (
              <>
                <span className="[overflow-wrap:anywhere]">{email}</span>
                <button
                  type="button"
                  className={`${botaoIcone} p-1`}
                  aria-label={`Copiar o e-mail ${email}`}
                  title="Copiar e-mail"
                  onClick={() => onCopiar(email, `E-mail copiado: ${email}`)}
                >
                  <CopiarIcon size={16} />
                </button>
              </>
            ) : (
              <>
                <span className="text-sv-tinta-2">Sem e-mail</span>
                <button type="button" className={linkBotao} onClick={() => editar('email')}>
                  adicionar
                </button>
              </>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {whatsapp && (
            <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={acao}>
              <MensagemIcon size={16} />
              WhatsApp
            </a>
          )}
          <button
            type="button"
            className={acao}
            aria-pressed={Boolean(editando)}
            onClick={() => (editando ? setEditando(false) : editar('name'))}
          >
            {editando ? 'Editando' : 'Editar'}
          </button>
          <span className={`ml-auto ${ativo ? sinal : `${sinalTracejado} h-7 text-[14px]`}`}>{ativo ? 'Ativo' : 'Inativo'}</span>
        </div>
      </div>

      <Secao titulo="OS abertas com ele" conta={os && (os.completo || abertas.length > 0) ? abertas.length : undefined}>
        {!os ? (
          <p role="status" className="inline-flex items-center gap-2 text-[13.5px] text-sv-tinta-2">
            <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />
            Carregando as OS…
          </p>
        ) : !os.completo && abertas.length === 0 ? (
          <div className="grid gap-1.5 rounded-[3px] border-[1.5px] border-dashed border-sv-tinta-3 px-3 py-2.5 text-[14px]">
            <p className="flex items-start gap-2">
              <AvisoIcon size={16} className="mt-0.5 shrink-0 text-sv-tinta-2" />
              <span>
                Sem e-mail no cadastro: as OS antigas não se ligam a ele, e não dá para saber quais estão com ele. Só
                aparecem aqui as OS em que ele for escolhido na triagem.{recorte}
              </span>
            </p>
            <div>
              <button type="button" className={acaoPrincipal} onClick={() => editar('email')}>
                <AdicionarIcon size={16} />
                Adicionar e-mail
              </button>
            </div>
          </div>
        ) : (
          <>
            {fonte}
            {!os.completo && (
              <p className="flex items-start gap-2 text-[12.5px] text-sv-tinta-2">
                <AvisoIcon size={14} className="mt-0.5 shrink-0" />
                <span>
                  Sem e-mail no cadastro: OS antigas, de antes da escolha na triagem, podem faltar. {adicionarEmail}
                </span>
              </p>
            )}
            {abertas.length > 0 ? (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    className={acaoPrincipal}
                    onClick={() =>
                      onCopiar(texto, `Lista de ${plural(abertas.length, 'OS', 'OS')} copiada · cole na conversa com ${terceiro.name}`)
                    }
                  >
                    <CopiarIcon size={16} />
                    Copiar lista para o WhatsApp
                  </button>
                  <button
                    type="button"
                    className={acao}
                    onClick={onVerGestao}
                    title="Abre a Gestão. Ela ainda não filtra por terceiro."
                  >
                    <AbrirForaIcon size={16} />
                    Ver na Gestão
                  </button>
                </div>
                <details className="text-[12.5px]">
                  <summary className={`inline-flex min-h-6 cursor-pointer items-center text-sv-tinta-2 ${foco}`}>
                    Ver o texto que vai ser copiado
                  </summary>
                  <pre className="mt-1.5 max-h-[180px] overflow-auto whitespace-pre-wrap rounded-[3px] border border-sv-regua bg-sv-chao px-2.5 py-2 font-sv text-[12.5px] leading-normal">
                    {texto}
                  </pre>
                </details>
                <div className="grid border-t border-sv-regua">
                  {abertas.map(linha => (
                    <LinhaDaOs key={linha.ticket.id} linha={linha} onAbrir={onAbrirOs} />
                  ))}
                </div>
              </>
            ) : (
              <p className="text-[13.5px] text-sv-tinta-2">Nenhuma OS aberta com ele.</p>
            )}
          </>
        )}
      </Secao>

      <Secao titulo="Próximas visitas marcadas" conta={visitas.estado === 'ok' && visitas.lista.length ? visitas.lista.length : undefined}>
        {visitas.estado === 'carregando' ? (
          <p role="status" className="inline-flex items-center gap-2 text-[13.5px] text-sv-tinta-2">
            <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />
            Carregando as visitas…
          </p>
        ) : visitas.estado === 'falha' ? (
          <p className="text-[13.5px] text-sv-tinta-2">As visitas marcadas não carregaram. Atualize a tela para tentar de novo.</p>
        ) : (
          <>
            <p className="text-[12.5px] text-sv-tinta-2">
              Pelo nome registrado na visita: <b className="font-semibold text-sv-tinta">“{terceiro.name}”</b>. Grafia diferente
              não entra.
              {visitas.truncado ? ' A agenda veio cortada no limite do servidor; pode haver visitas além destas.' : ''}
            </p>
            {visitas.lista.length ? (
              <div className="grid border-t border-sv-regua">
                {visitas.lista.map(v => (
                  <div key={v.id} className="grid grid-cols-[118px_78px_minmax(0,1fr)] gap-2 border-b border-sv-regua py-[5px] text-[13.5px] max-md:grid-cols-[104px_70px_minmax(0,1fr)]">
                    <span className="font-semibold tabular-nums">{v.quando}</span>
                    <span className="font-placa text-[14px] font-bold tracking-[0.02em] tabular-nums">{v.os}</span>
                    <span className="truncate text-sv-tinta-2">{v.onde}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[13.5px] text-sv-tinta-2">Nenhuma visita marcada com ele.</p>
            )}
          </>
        )}
      </Secao>

      <Secao
        titulo="Visitas registradas"
        extra={
          <span className={`${sinalTracejado} h-6 text-[12px]`} title="Só entra depois da medição">
            Fase seguinte
          </span>
        }
      >
        <p className="text-[12.5px] text-sv-tinta-2">
          Quantas vezes ele compareceu ou faltou. Entra depois da medição: o registro de visita guarda o nome do terceiro como
          texto livre, e a contagem só vale quando soubermos quanto dela casa com o cadastro.
        </p>
      </Secao>

      {os && (os.encerradas.length > 0 || os.completo) && (
        <details className="group border-b border-sv-regua">
          <summary
            className={`flex min-h-10 cursor-pointer list-none items-center gap-2 px-4 py-2.5 text-[14px] font-semibold text-sv-tinta-2 [&::-webkit-details-marker]:hidden ${foco}`}
          >
            <SetaDireitaIcon size={16} className="group-open:rotate-90 motion-safe:transition-transform" />
            Encerradas com ele <span className="tabular-nums">{os.encerradas.length}</span>
          </summary>
          <div className="px-4 pb-3">
            {os.encerradas.length ? (
              <div className="grid border-t border-sv-regua">
                {os.encerradas.map(linha => (
                  <LinhaDaOs key={linha.ticket.id} linha={linha} encerrada onAbrir={onAbrirOs} />
                ))}
              </div>
            ) : (
              <p className="pl-6 text-[13.5px] text-sv-tinta-2">Nenhuma OS encerrada com ele.</p>
            )}
          </div>
        </details>
      )}

      <Secao titulo="Cadastro">
        {editando ? (
          <FormularioDoTerceiro
            inicial={{ name: terceiro.name, email, contact: contato, tags }}
            especialidades={especialidades}
            especialidadesCarregando={especialidadesCarregando}
            especialidadesFalharam={especialidadesFalharam}
            erroNoNome={erroNoNome}
            erroGeral={erroGeral}
            salvando={salvando}
            rotuloSalvar="Salvar"
            rotuloSalvando="Salvando…"
            focoInicial={editando}
            onNomeMudou={onLimparErro}
            onCancelar={() => {
              onLimparErro();
              setEditando(false);
            }}
            onSalvar={async rascunho => {
              if (await onSalvar(rascunho)) setEditando(false);
            }}
          />
        ) : (
          <>
            <dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-x-2.5 gap-y-1 text-[13.5px]">
              <dt className="text-sv-tinta-2">Nome</dt>
              <dd className="[overflow-wrap:anywhere]">{terceiro.name}</dd>
              <dt className="text-sv-tinta-2">E-mail</dt>
              <dd className="[overflow-wrap:anywhere]">{email || <span className="text-sv-tinta-2">não informado</span>}</dd>
              <dt className="text-sv-tinta-2">Contato</dt>
              <dd className="tabular-nums [overflow-wrap:anywhere]">{contato || <span className="text-sv-tinta-2">não informado</span>}</dd>
              <dt className="text-sv-tinta-2">Especialidades</dt>
              <dd>{tags.join(', ') || <span className="text-sv-tinta-2">nenhuma</span>}</dd>
            </dl>
            <div className="flex flex-wrap items-center gap-2.5 border-t border-sv-regua pt-2.5">
              {ativo ? (
                <>
                  <button type="button" className={acaoPerigo} onClick={onDesativar}>
                    Desativar
                  </button>
                  <span className="text-[13px] text-sv-tinta-2">Sai da escolha de responsável técnico. As OS não mudam.</span>
                </>
              ) : (
                <>
                  <button type="button" className={acao} onClick={onReativar} disabled={salvando}>
                    Reativar
                  </button>
                  <span className="text-[13px] text-sv-tinta-2">Volta para a lista e para a escolha de responsável técnico.</span>
                </>
              )}
            </div>
          </>
        )}
      </Secao>
    </div>
  );
}
