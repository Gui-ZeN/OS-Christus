import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AdicionarIcon,
  AvisoIcon,
  CadeadoIcon,
  CarregandoIcon,
  FecharIcon,
  ImagemIcon,
  OkCirculoIcon,
  SetaBaixoIcon,
  SetaLongaDireitaIcon,
  SetaLongaEsquerdaIcon,
} from '../components/icons/src';
import { ModalConfirmar } from '../components/sv/ModalConfirmar';
import { PaginaPublica, Aviso } from '../components/sv/PaginaPublica';
import { botaoAcao, botaoApoio, botaoTexto, campo, campoComErro, foco, rotulo } from '../components/sv/estilos';
import { useApp } from '../context/AppContext';
import { Ticket, HistoryItem } from '../types';
import { TICKET_STATUS } from '../constants/ticketStatus';
import {
  CatalogMacroService,
  CatalogRegion,
  CatalogServiceItem,
  CatalogSite,
  fetchCatalog,
} from '../services/catalogApi';
import { mensagemDeErro } from '../utils/errorMessage';
import {
  getPublicFormSubmitError,
  parseEmailList,
  selecionarImagens,
  territorioDoFormulario,
} from './publicForm/regras';
/**
 * QUEM ESTÁ LOGADO (F3.11, "Minhas solicitações"): o mesmo formulário, com nome e e-mail
 * do cadastro. O nome pode mudar; o e-mail vem FIXO, porque é ele que liga a OS à pessoa
 * (`minha`, no servidor) — com outro e-mail a OS dela chegaria como "só leitura" para ela.
 * Travar é conforto da tela: o servidor continua aceitando o envio público como antes.
 */
export interface SolicitanteLogado {
  nome: string;
  email: string;
  siteIds?: string[];
  regionIds?: string[];
  /**
   * A "Nova OS" da Gestão (F3.12, Admin e Gestor): o mesmo formulário e o mesmo envio. O
   * voltar diz "Gestão", e registrar volta direto para ela (`onBack(id)`), que abre a OS
   * nova: o painel dela é a confirmação, em vez da tela de sucesso do Usuario.
   */
  daGestao?: boolean;
}

interface PublicFormViewProps {
  /** No modo logado, depois de registrar, recebe o número da OS nova (para destacá-la na lista). */
  onBack: (criada?: string) => void;
  logado?: SolicitanteLogado;
}

const FORM_VAZIO = {
  name: '',
  email: '',
  interestedEmails: '',
  subject: '',
  description: '',
  type: '',
  macroServiceId: '',
  serviceCatalogId: '',
  sector: '',
  location: '',
  region: '',
  sede: '',
};

export function PublicFormView({ onBack, logado }: PublicFormViewProps) {
  const { addTicket, refreshTickets } = useApp();
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // O estado só muda no render seguinte: o segundo clique do duplo clique ainda o veria falso.
  const enviandoRef = useRef(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState('');
  const [createdToken, setCreatedToken] = useState('');
  const [confirmarDescarte, setConfirmarDescarte] = useState(false);

  const formLogado = () => ({ ...FORM_VAZIO, name: logado?.nome || '', email: logado?.email || '' });
  const [formData, setFormData] = useState(() => (logado ? formLogado() : FORM_VAZIO));
  const [files, setFiles] = useState<File[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);
  const tituloDoSucessoRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (isSubmitted) tituloDoSucessoRef.current?.focus();
  }, [isSubmitted]);
  const [catalogRegions, setCatalogRegions] = useState<CatalogRegion[]>([]);
  const [catalogSites, setCatalogSites] = useState<CatalogSite[]>([]);
  const [catalogMacroServices, setCatalogMacroServices] = useState<CatalogMacroService[]>([]);
  const [catalogServiceItems, setCatalogServiceItems] = useState<CatalogServiceItem[]>([]);
  // Sem isto a falha do catálogo era MUDA: os selects de região/sede ficavam vazios,
  // o usuário preenchia tudo e só recebia "Selecione a região" — sem nada para
  // selecionar e sem entender o porquê.
  const [catalogFailed, setCatalogFailed] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogReloadKey, setCatalogReloadKey] = useState(0);
  // Da Gestão: só o território (`territorioDoFormulario`), e o que ele já decide sozinho.
  const soTerritorio = Boolean(logado?.daGestao);
  const [preenchidoDoTerritorio, setPreenchidoDoTerritorio] = useState<{ region: string; sede: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setCatalogLoading(true);
    (async () => {
      try {
        const catalog = await fetchCatalog();
        if (!cancelled) {
          const territorio = soTerritorio ? territorioDoFormulario(catalog.regions, catalog.sites, catalog.sedesDoEscopo) : null;
          setCatalogRegions(territorio ? territorio.regioes : catalog.regions);
          setCatalogSites(territorio ? territorio.sedes : catalog.sites);
          setPreenchidoDoTerritorio(territorio?.preenchido ?? null);
          setCatalogMacroServices(catalog.macroServices);
          setCatalogServiceItems(catalog.serviceCatalog);
          setCatalogFailed(false);
        }
      } catch {
        if (!cancelled) {
          setCatalogRegions([]);
          setCatalogSites([]);
          setCatalogMacroServices([]);
          setCatalogServiceItems([]);
          setCatalogFailed(true);
        }
      } finally {
        if (!cancelled) setCatalogLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [catalogReloadKey, soTerritorio]);

  /**
   * Região e sede do cadastro, quando o escopo tem UMA (logado). Por região sem sede
   * (território "por região", F3.8), todas as sedes dela; com várias, só a região vem.
   * Continuam trocáveis, como no formulário público.
   */
  const escopoDoCadastro = useMemo(() => {
    if (!logado) return null;
    if (logado.daGestao) return preenchidoDoTerritorio;
    const siteIds = logado.siteIds || [];
    const regionIds = logado.regionIds || [];
    const sitesDoEscopo = siteIds.length
      ? catalogSites.filter(site => siteIds.includes(site.id))
      : catalogSites.filter(site => regionIds.includes(site.regionId));
    const regioes = [...new Set(siteIds.length ? sitesDoEscopo.map(site => site.regionId) : regionIds)];
    const regiao = regioes.length === 1 ? catalogRegions.find(region => region.id === regioes[0]) : undefined;
    if (!regiao) return null;
    return { region: regiao.name, sede: sitesDoEscopo.length === 1 ? sitesDoEscopo[0].code : '' };
  }, [logado, catalogRegions, catalogSites, preenchidoDoTerritorio]);

  const preencheuEscopo = useRef(false);
  useEffect(() => {
    if (!escopoDoCadastro || preencheuEscopo.current) return;
    preencheuEscopo.current = true;
    setFormData(atual => (atual.region ? atual : { ...atual, ...escopoDoCadastro }));
  }, [escopoDoCadastro]);

  /** Logado: há algo que se perderia voltando? (Nome trocado conta; região e sede, não.) */
  const temRascunho =
    Boolean(logado) &&
    (formData.name !== (logado?.nome || '') ||
      files.length > 0 ||
      (['interestedEmails', 'subject', 'description', 'sector', 'location', 'type', 'macroServiceId', 'serviceCatalogId'] as const).some(
        chave => formData[chave].trim() !== ''
      ));

  const voltar = () => {
    if (logado && isSubmitting) return;
    if (temRascunho && !isSubmitted) setConfirmarDescarte(true);
    else onBack(isSubmitted ? createdId : undefined);
  };

  const selectedRegion = useMemo(
    () => catalogRegions.find(region => region.name === formData.region),
    [catalogRegions, formData.region]
  );

  const availableSites = useMemo(() => {
    if (!selectedRegion) return [];
    return catalogSites.filter(site => site.regionId === selectedRegion.id);
  }, [catalogSites, selectedRegion]);

  const availableServiceItems = useMemo(() => {
    if (!formData.macroServiceId) return [];
    return catalogServiceItems.filter(item => item.macroServiceId === formData.macroServiceId);
  }, [catalogServiceItems, formData.macroServiceId]);

  const selectedMacroService = useMemo(
    () => catalogMacroServices.find(item => item.id === formData.macroServiceId) || null,
    [catalogMacroServices, formData.macroServiceId]
  );

  const selectedServiceItem = useMemo(
    () => catalogServiceItems.find(item => item.id === formData.serviceCatalogId) || null,
    [catalogServiceItems, formData.serviceCatalogId]
  );

  const validateForm = () => {
    const newErrors: Record<string, string> = {};
    if (!formData.name.trim()) newErrors.name = 'Nome é obrigatório';
    if (!formData.email.trim()) newErrors.email = 'E-mail é obrigatório';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) newErrors.email = 'E-mail inválido';
    // Logado, o e-mail vem do cadastro e não se edita: o erro diz a quem pedir a correção.
    if (logado && newErrors.email) {
      newErrors.email = 'Seu cadastro está sem um e-mail válido, e é por ele que a OS fica ligada a você. Peça a quem administra o Serv3 para corrigir o cadastro.';
    }
    const invalidInterestedEmail = parseEmailList(formData.interestedEmails).invalid[0];
    if (invalidInterestedEmail) newErrors.interestedEmails = `E-mail inválido: ${invalidInterestedEmail}`;
    // O servidor recusa mais de 10 (api/tickets.js, decisão do dono 09/12/2026): avisar
    // aqui evita a pessoa preencher o formulário inteiro e perder no envio.
    else if (parseEmailList(formData.interestedEmails).valid.length > 10) {
      newErrors.interestedEmails = 'Informe no máximo 10 e-mails de interessados.';
    }
    if (!formData.subject.trim()) newErrors.subject = 'Assunto é obrigatório';
    if (!formData.description.trim()) newErrors.description = 'Descrição é obrigatória';
    if (!formData.sector.trim()) newErrors.sector = 'Local é obrigatório';
    if (!formData.location.trim()) newErrors.location = 'Detalhe do local é obrigatório';
    if (!formData.region) newErrors.region = 'Selecione a região';
    if (!formData.sede) newErrors.sede = 'Selecione a sede';
    setErrors(newErrors);
    // ⚠️ Logado, o foco não vai para o e-mail: o campo é só leitura, e o erro dele é anunciado em texto.
    const firstInvalidField = Object.keys(newErrors).find(campo => !(logado && campo === 'email'));
    if (firstInvalidField) {
      const fieldId: Record<string, string> = {
        name: 'pf-name',
        email: 'pf-email',
        interestedEmails: 'pf-interested-emails',
        subject: 'pf-subject',
        description: 'pf-description',
        sector: 'pf-sector',
        location: 'pf-location',
        region: 'pf-region',
        sede: 'pf-sede',
      };
      requestAnimationFrame(() => document.getElementById(fieldId[firstInvalidField])?.focus());
    }
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async () => {
    if (enviandoRef.current) return;
    if (!validateForm()) return;
    enviandoRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const now = new Date();
      const selectedRegion = catalogRegions.find(region => region.name === formData.region) || null;
      const selectedSite = availableSites.find(site => site.code === formData.sede) || null;
      const interestedEmails = parseEmailList(formData.interestedEmails).valid
        .filter(email => email !== formData.email.trim().toLowerCase());
      const draftTicket: Ticket = {
        id: '',
        trackingToken: '',
        subject: formData.subject,
        requester: formData.name,
        requesterEmail: formData.email,
        requesterCcEmails: interestedEmails,
        time: now,
        status: TICKET_STATUS.NEW,
        type: formData.type || 'Não informado',
        macroServiceId: selectedMacroService?.id,
        macroServiceName: selectedMacroService?.name,
        serviceCatalogId: selectedServiceItem?.id,
        serviceCatalogName: selectedServiceItem?.name,
        regionId: selectedRegion?.id,
        region: formData.region,
        siteId: selectedSite?.id,
        sede: formData.sede,
        sector: formData.sector,
        location: formData.location,
        priority: 'Trivial',
        history: [
          { id: crypto.randomUUID(), type: 'customer', sender: formData.name, time: now, text: formData.description },
          { id: crypto.randomUUID(), type: 'system', sender: 'Sistema', time: now, text: 'Solicitação registrada via formulário público. Aguardando triagem.' },
        ] as HistoryItem[],
      };
      // A confirmação ao solicitante e a cópia à triagem saem do servidor, na criação
      // (F2.2b-2): o formulário não pede mais e-mail nenhum.
      const createdTicket = await addTicket(draftTicket, files);
      setCreatedId(createdTicket.id);
      setCreatedToken(createdTicket.trackingToken);
      setIsSubmitting(false);
      setIsSubmitted(true);
      setFormData(logado ? { ...formLogado(), ...(escopoDoCadastro || {}) } : FORM_VAZIO);
      setFiles([]);
      // A resposta da criação é a OS inteira, sem `minha`: a lista do Usuario precisa da
      // versão do servidor (projetada) para mostrar "Você" e o Abrir com a chave.
      if (logado) void refreshTickets({ silent: true });
      if (logado?.daGestao) onBack(createdTicket.id);
    } catch (error) {
      setSubmitError(getPublicFormSubmitError(mensagemDeErro(error, '')));
      setIsSubmitting(false);
    } finally {
      enviandoRef.current = false;
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData(prev => {
      if (name === 'region') {
        return { ...prev, region: value, sede: '' };
      }
      if (name === 'macroServiceId') {
        return { ...prev, macroServiceId: value, serviceCatalogId: '' };
      }
      return { ...prev, [name]: value };
    });
    if (errors[name]) {
      setErrors(prev => {
        const n = { ...prev };
        delete n[name];
        return n;
      });
    }
  };

  const addFiles = (incoming: File[]) => {
    // A regra mora em `publicForm/regras`: dentro daqui ela só era alcançável
    // clicando na tela, e por isso as cinco condições dela não tinham teste.
    const { aceitas, erro: fileError } = selecionarImagens(files, incoming);
    const accepted = aceitas as File[];

    if (accepted.length > 0) setFiles(current => [...current, ...accepted]);
    setErrors(current => {
      const updated = { ...current };
      if (fileError) updated.files = fileError;
      else delete updated.files;
      return updated;
    });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    addFiles(Array.from(e.target.files || []));
    e.target.value = '';
  };

  const removeFile = (index: number) => {
    setFiles(current => current.filter((_, currentIndex) => currentIndex !== index));
    setErrors(current => {
      const updated = { ...current };
      delete updated.files;
      return updated;
    });
  };

  const conteudo = (
    <>
      {logado ? (
        <>
          <button type="button" data-voltar-do-formulario onClick={voltar} disabled={isSubmitting} className={`${botaoTexto} mb-3 disabled:cursor-not-allowed disabled:opacity-45`}>
            <SetaLongaEsquerdaIcon size={18} /> {logado.daGestao ? 'Gestão' : 'Minhas solicitações'}
          </button>
          <h1 className="text-[28px] font-semibold leading-tight sm:text-[32px]">{logado.daGestao ? 'Nova OS' : 'Nova solicitação'}</h1>
          <p className="mt-1.5 max-w-[64ch] text-[16px] text-sv-tinta-2">
            {logado.daGestao
              ? 'Um problema por OS. Ela nasce em Nova OS, aberta em seu nome, e você volta à Gestão com ela aberta.'
              : 'Um problema por solicitação. A manutenção responde no seu e-mail, e a OS aparece na sua lista como aberta por você.'}
          </p>
        </>
      ) : (
        <>
          <button type="button" onClick={() => onBack()} className={`${botaoTexto} mb-3`}>
            <SetaLongaEsquerdaIcon size={18} /> Voltar
          </button>
          <h1 className="text-[28px] font-semibold leading-tight sm:text-[32px]">Nova Ordem de Serviço</h1>
          <p className="mt-1.5 text-[16px] text-sv-tinta-2">
            Preencha os dados abaixo para solicitar uma manutenção.
          </p>
        </>
      )}

      {isSubmitted && logado ? (
        <section aria-labelledby="pf-sucesso" className="mt-8 rounded-[3px] border-2 border-sv-verde bg-sv-placa p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <OkCirculoIcon size={28} className="shrink-0 text-sv-verde" />
            <h2
              id="pf-sucesso"
              ref={tituloDoSucessoRef}
              tabIndex={-1}
              className="text-[22px] font-semibold leading-tight focus:outline-none"
            >
              Solicitação registrada: <span className="tabular-nums">{createdId}</span>
            </h2>
          </div>
          <p className="mt-3 text-[16px] text-sv-tinta-2 [overflow-wrap:anywhere]">
            O link de acompanhamento foi para <b className="text-sv-tinta">{logado.email}</b>. A OS já está na sua lista, aberta por
            você, em “Solicitação registrada”.
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <button type="button" onClick={() => onBack(createdId)} className={`${botaoAcao} sm:flex-1`}>
              <SetaLongaEsquerdaIcon size={20} /> Voltar para Minhas solicitações
            </button>
            <button
              type="button"
              onClick={() => {
                setIsSubmitted(false);
                setCreatedId('');
                setCreatedToken('');
              }}
              className={`${botaoApoio} sm:flex-1`}
            >
              <AdicionarIcon size={20} /> Abrir outra
            </button>
          </div>
        </section>
      ) : isSubmitted ? (
        <section aria-labelledby="pf-sucesso" className="mt-8 rounded-[3px] border-2 border-sv-verde bg-sv-placa p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <OkCirculoIcon size={28} className="shrink-0 text-sv-verde" />
            {/* Recebe o foco: o formulário some ao registrar, e sem isto o foco caía no
                vazio e o leitor de tela não dizia que deu certo. */}
            <h2
              id="pf-sucesso"
              ref={tituloDoSucessoRef}
              tabIndex={-1}
              className="text-[22px] font-semibold leading-tight focus:outline-none"
            >
              OS registrada com sucesso!
            </h2>
          </div>
          <p className="mt-3 text-[16px] text-sv-tinta-2">Sua solicitação foi enviada para a equipe de triagem.</p>
          <div className="mt-4">
            <div className="text-[14px] font-semibold text-sv-tinta-2">Número da OS</div>
            <div className="mt-1 text-[30px] font-semibold leading-none tabular-nums">#{createdId}</div>
          </div>
          <div className="mt-5 border-t border-sv-regua pt-4">
            <p className="text-[15px] text-sv-tinta-2">
              Enviamos um link de acompanhamento para o seu e-mail. Você também pode acessar por aqui:
            </p>
            <p className="mt-2 break-all rounded-[3px] bg-sv-chao px-3 py-2 text-[14px] text-sv-tinta">
              {window.location.origin}/?tracking={createdToken}
            </p>
          </div>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={() => {
                setIsSubmitted(false);
                setCreatedId('');
                setCreatedToken('');
              }}
              className={`${botaoAcao} sm:flex-1`}
            >
              Abrir nova OS
            </button>
            <button type="button" onClick={() => onBack()} className={`${botaoApoio} sm:flex-1`}>
              Página inicial
            </button>
          </div>
        </section>
      ) : (
        <form
          className="mt-8"
          onSubmit={event => {
            event.preventDefault();
            void handleSubmit();
          }}
          noValidate
        >
          {catalogFailed && (
            <Aviso tom="erro" titulo="Não foi possível carregar a lista de unidades." className="mb-8">
              <p>
                Sem ela não dá para escolher região e sede. Verifique sua conexão e tente de novo. O que você já
                preencheu será mantido.
              </p>
              <button
                type="button"
                onClick={() => setCatalogReloadKey(key => key + 1)}
                disabled={catalogLoading}
                className={`${botaoApoio} mt-3`}
              >
                {catalogLoading ? (
                  <>
                    <CarregandoIcon size={18} className="animate-spin" /> Carregando…
                  </>
                ) : (
                  'Tentar novamente'
                )}
              </button>
            </Aviso>
          )}

          <section aria-labelledby="pf-sec-identificacao">
            <h2 id="pf-sec-identificacao" className="text-[19px] font-semibold">Sua identificação</h2>
            <div className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-2">
              <div>
                <label htmlFor="pf-name" className={rotulo}>Seu nome</label>
                <input
                  id="pf-name"
                  type="text"
                  name="name"
                  value={formData.name}
                  onChange={handleInputChange}
                  placeholder="Ex: João Silva"
                  autoComplete="name"
                  aria-invalid={Boolean(errors.name)}
                  aria-describedby={errors.name ? 'pf-name-error' : undefined}
                  className={`${campo} h-11 ${errors.name ? campoComErro : ''}`}
                />
                {errors.name && <ErroDoCampo id="pf-name-error">{errors.name}</ErroDoCampo>}
              </div>
              {logado ? (
                <div>
                  <label htmlFor="pf-email" className={rotulo}>Seu e-mail</label>
                  {/* Só leitura, e não texto solto: o leitor de tela anuncia o rótulo e que não se edita. */}
                  <div className="relative">
                    <CadeadoIcon size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sv-tinta-2" />
                    <input
                      id="pf-email"
                      type="email"
                      readOnly
                      value={logado.email}
                      aria-invalid={Boolean(errors.email)}
                      aria-describedby={errors.email ? 'pf-email-ajuda pf-email-error' : 'pf-email-ajuda'}
                      className="h-11 w-full min-w-0 rounded-[3px] border-2 border-sv-regua bg-sv-chao pl-9 pr-3 text-[16px] text-sv-tinta"
                    />
                  </div>
                  <span id="pf-email-ajuda" className="mt-1.5 block text-[14px] text-sv-tinta-2">
                    Do seu cadastro. É por ele que a OS fica ligada a você e que as respostas chegam.
                  </span>
                  {errors.email && <ErroDoCampo id="pf-email-error">{errors.email}</ErroDoCampo>}
                </div>
              ) : (
              <div>
                <label htmlFor="pf-email" className={rotulo}>Seu e-mail (para receber o link)</label>
                <input
                  id="pf-email"
                  type="email"
                  name="email"
                  value={formData.email}
                  onChange={handleInputChange}
                  placeholder="nome@dominio.com"
                  autoComplete="email"
                  aria-invalid={Boolean(errors.email)}
                  aria-describedby={errors.email ? 'pf-email-error' : undefined}
                  className={`${campo} h-11 ${errors.email ? campoComErro : ''}`}
                />
                {errors.email && <ErroDoCampo id="pf-email-error">{errors.email}</ErroDoCampo>}
              </div>
              )}
              <div className="md:col-span-2">
                <label htmlFor="pf-interested-emails" className={rotulo}>Pessoas interessadas na OS (opcional)</label>
                <textarea
                  id="pf-interested-emails"
                  name="interestedEmails"
                  value={formData.interestedEmails}
                  onChange={handleInputChange}
                  placeholder={`email1@dominio.com, email2@dominio.com\nou um e-mail por linha`}
                  aria-invalid={Boolean(errors.interestedEmails)}
                  aria-describedby="pf-interested-emails-help"
                  className={`${campo} h-24 resize-y py-2.5 ${errors.interestedEmails ? campoComErro : ''}`}
                />
                {errors.interestedEmails ? (
                  <ErroDoCampo id="pf-interested-emails-help">{errors.interestedEmails}</ErroDoCampo>
                ) : (
                  <span id="pf-interested-emails-help" className="mt-1.5 block text-[14px] text-sv-tinta-2">
                    Separe por vírgula ou coloque um e-mail por linha. Essas pessoas receberão as atualizações públicas
                    junto com o solicitante.
                  </span>
                )}
              </div>
            </div>
          </section>

          <section aria-labelledby="pf-sec-problema" className="mt-10 border-t border-sv-regua pt-8">
            <h2 id="pf-sec-problema" className="text-[19px] font-semibold">Dados do problema</h2>
            <div className="mt-4 space-y-5">
              <div>
                <label htmlFor="pf-subject" className={rotulo}>Assunto (apenas 1 problema por formulário)</label>
                <input
                  id="pf-subject"
                  // Logado, nome e e-mail já vêm do cadastro: o foco começa no primeiro em branco.
                  autoFocus={Boolean(logado)}
                  type="text"
                  name="subject"
                  value={formData.subject}
                  onChange={handleInputChange}
                  placeholder="Ex: Lâmpada queimada na recepção"
                  aria-invalid={Boolean(errors.subject)}
                  aria-describedby={errors.subject ? 'pf-subject-error' : undefined}
                  className={`${campo} h-11 ${errors.subject ? campoComErro : ''}`}
                />
                {errors.subject && <ErroDoCampo id="pf-subject-error">{errors.subject}</ErroDoCampo>}
              </div>

              <div>
                <label htmlFor="pf-description" className={rotulo}>Descrição curta</label>
                <textarea
                  id="pf-description"
                  name="description"
                  value={formData.description}
                  onChange={handleInputChange}
                  placeholder="Resuma o problema brevemente..."
                  aria-invalid={Boolean(errors.description)}
                  aria-describedby={errors.description ? 'pf-description-error' : undefined}
                  className={`${campo} h-24 resize-y py-2.5 ${errors.description ? campoComErro : ''}`}
                />
                {errors.description && <ErroDoCampo id="pf-description-error">{errors.description}</ErroDoCampo>}
              </div>

              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <div>
                  <label htmlFor="pf-sector" className={rotulo}>Local</label>
                  <input
                    id="pf-sector"
                    type="text"
                    name="sector"
                    value={formData.sector}
                    onChange={handleInputChange}
                    placeholder="Ex: Recepção, Infantil, Coordenação"
                    aria-invalid={Boolean(errors.sector)}
                    aria-describedby={errors.sector ? 'pf-sector-error' : undefined}
                    className={`${campo} h-11 ${errors.sector ? campoComErro : ''}`}
                  />
                  {errors.sector && <ErroDoCampo id="pf-sector-error">{errors.sector}</ErroDoCampo>}
                </div>
                <div>
                  <label htmlFor="pf-location" className={rotulo}>Detalhe do local</label>
                  <input
                    id="pf-location"
                    type="text"
                    name="location"
                    // O teto do detalhe do local no servidor (F3.5).
                    maxLength={200}
                    value={formData.location}
                    onChange={handleInputChange}
                    placeholder="Ex: Bloco A, sala 12, corredor"
                    aria-invalid={Boolean(errors.location)}
                    aria-describedby={errors.location ? 'pf-location-error' : undefined}
                    className={`${campo} h-11 ${errors.location ? campoComErro : ''}`}
                  />
                  {errors.location && <ErroDoCampo id="pf-location-error">{errors.location}</ErroDoCampo>}
                </div>
                <div>
                  <label htmlFor="pf-region" className={rotulo}>Região</label>
                  <Seletor
                    id="pf-region"
                    name="region"
                    value={formData.region}
                    onChange={handleInputChange}
                    aria-invalid={Boolean(errors.region)}
                    aria-describedby={errors.region ? 'pf-region-error' : undefined}
                    aria-busy={catalogLoading || undefined}
                    className={errors.region ? campoComErro : ''}
                  >
                    <option value="">{catalogLoading ? 'Carregando…' : 'Selecione…'}</option>
                    {catalogRegions.map(region => (
                      <option key={region.id} value={region.name}>{region.name}</option>
                    ))}
                  </Seletor>
                  {errors.region && <ErroDoCampo id="pf-region-error">{errors.region}</ErroDoCampo>}
                </div>
                <div>
                  <label htmlFor="pf-sede" className={rotulo}>Sede</label>
                  <Seletor
                    id="pf-sede"
                    name="sede"
                    value={formData.sede}
                    onChange={handleInputChange}
                    disabled={!formData.region}
                    aria-invalid={Boolean(errors.sede)}
                    aria-describedby={errors.sede ? 'pf-sede-error' : undefined}
                    className={errors.sede ? campoComErro : ''}
                  >
                    <option value="">{formData.region ? 'Selecione…' : 'Escolha a região primeiro'}</option>
                    {availableSites.map(site => (
                      <option key={site.id} value={site.code}>{site.name}</option>
                    ))}
                  </Seletor>
                  {errors.sede && <ErroDoCampo id="pf-sede-error">{errors.sede}</ErroDoCampo>}
                </div>
              </div>

              <details className="group rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa">
                <summary
                  className={`flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 text-[16px] font-semibold hover:bg-sv-chao [&::-webkit-details-marker]:hidden ${foco}`}
                >
                  Classificação opcional
                  <SetaBaixoIcon size={18} className="shrink-0 text-sv-tinta-2 transition-transform group-open:rotate-180" />
                </summary>
                <div className="grid grid-cols-1 gap-5 border-t border-sv-regua px-4 py-4 md:grid-cols-2">
                  <div>
                    <label htmlFor="pf-type" className={rotulo}>Tipo de manutenção</label>
                    <Seletor id="pf-type" name="type" value={formData.type} onChange={handleInputChange}>
                      <option value="">Não sei informar</option>
                      <option value="Corretiva">Corretiva (Conserto)</option>
                      <option value="Preventiva">Preventiva</option>
                      <option value="Melhoria">Melhoria</option>
                    </Seletor>
                  </div>
                  <div>
                    <label htmlFor="pf-macroservice" className={rotulo}>Macroserviço</label>
                    <Seletor
                      id="pf-macroservice"
                      name="macroServiceId"
                      value={formData.macroServiceId}
                      onChange={handleInputChange}
                    >
                      <option value="">Não sei informar</option>
                      {catalogMacroServices.map(item => (
                        <option key={item.id} value={item.id}>{item.name}</option>
                      ))}
                    </Seletor>
                  </div>
                  <div className="md:col-span-2">
                    <label htmlFor="pf-service" className={rotulo}>Serviço</label>
                    <Seletor
                      id="pf-service"
                      name="serviceCatalogId"
                      value={formData.serviceCatalogId}
                      onChange={handleInputChange}
                      disabled={!formData.macroServiceId}
                    >
                      <option value="">Não sei informar</option>
                      {availableServiceItems.map(item => (
                        <option key={item.id} value={item.id}>{item.name}</option>
                      ))}
                    </Seletor>
                  </div>
                </div>
              </details>
            </div>
          </section>

          <section aria-labelledby="pf-sec-fotos" className="mt-10 border-t border-sv-regua pt-8">
            <h2 id="pf-sec-fotos" className="text-[19px] font-semibold">Fotos do problema</h2>
            <p className="mt-1 text-[15px] text-sv-tinta-2">
              Se possível, envie uma foto de perto e outra de longe. Máximo de 10 imagens, 10 MB cada e 25 MB no total.
            </p>
            <input
              type="file"
              multiple
              accept=".jpg,.jpeg,.png,.webp,.heic,.heif"
              className="hidden"
              ref={fileInputRef}
              onChange={handleFileChange}
            />
            <button
              type="button"
              className={`mt-4 flex w-full flex-col items-center justify-center gap-1.5 rounded-[3px] border-2 border-dashed border-sv-regua-forte bg-sv-placa px-4 py-7 text-center hover:bg-sv-chao active:translate-y-px ${foco}`}
              onClick={() => fileInputRef.current?.click()}
              onDragOver={event => event.preventDefault()}
              onDrop={event => {
                event.preventDefault();
                addFiles(Array.from(event.dataTransfer.files || []));
              }}
              onKeyDown={event => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              aria-label="Selecionar ou soltar fotos do problema"
            >
              <ImagemIcon size={28} className="mb-1 text-sv-tinta-2" />
              {files.length > 0 ? (
                <span className="text-[16px] font-semibold tabular-nums">
                  {files.length} {files.length === 1 ? 'foto selecionada' : 'fotos selecionadas'}
                </span>
              ) : (
                <>
                  <span className="text-[16px] font-semibold">Clique para selecionar ou arraste as fotos</span>
                  <span className="text-[14px] text-sv-tinta-2">Apenas arquivos de imagem (JPG, PNG)</span>
                </>
              )}
            </button>
            {files.length > 0 && (
              <ul className="mt-3 space-y-2">
                {files.map((file, index) => (
                  <li
                    key={`${file.name}-${file.lastModified}-${index}`}
                    className="flex min-h-11 items-center gap-2 rounded-[3px] border border-sv-regua bg-sv-placa pl-3 text-[14px]"
                  >
                    <ImagemIcon size={16} className="shrink-0 text-sv-tinta-2" />
                    <span className="min-w-0 flex-1 truncate">{file.name}</span>
                    <button
                      type="button"
                      onClick={() => removeFile(index)}
                      className={`inline-flex h-11 w-11 shrink-0 items-center justify-center text-sv-tinta-2 hover:bg-sv-chao hover:text-sv-tinta ${foco}`}
                      title={`Remover ${file.name}`}
                      aria-label={`Remover ${file.name}`}
                    >
                      <FecharIcon size={18} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {errors.files && <ErroDoCampo>{errors.files}</ErroDoCampo>}
          </section>

          {submitError && <Aviso tom="erro" titulo={submitError} className="mt-8" />}

          {logado ? (
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <button type="submit" disabled={isSubmitting} className={`${botaoAcao} sm:flex-1`}>
                {isSubmitting ? (
                  <>
                    <CarregandoIcon size={20} className="animate-spin motion-reduce:animate-none" /> Enviando…
                  </>
                ) : (
                  <>
                    Enviar solicitação <SetaLongaDireitaIcon size={20} />
                  </>
                )}
              </button>
              <button type="button" onClick={voltar} disabled={isSubmitting} className={botaoApoio}>
                Voltar sem enviar
              </button>
            </div>
          ) : (
          <button type="submit" disabled={isSubmitting} className={`${botaoAcao} mt-8 w-full`}>
            {isSubmitting ? (
              <>
                <CarregandoIcon size={20} className="animate-spin" /> Registrando…
              </>
            ) : (
              <>
                Registrar Ordem de Serviço <SetaLongaDireitaIcon size={20} />
              </>
            )}
          </button>
          )}
        </form>
      )}
    </>
  );

  if (!logado) return <PaginaPublica>{conteudo}</PaginaPublica>;

  // Logado, dentro da moldura do topo: a coluna de leitura do formulário público, sem o topo dele.
  return (
    <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
      <div className="mx-auto w-full max-w-2xl px-4 pb-16 pt-5 sm:px-6">{conteudo}</div>
      {confirmarDescarte && (
        <ModalConfirmar
          titulo="Descartar a solicitação?"
          rotulo="Descartar e voltar"
          verboDoErro="Não voltou."
          onConfirmar={async () => {
            setConfirmarDescarte(false);
            onBack();
          }}
          onFechar={() => setConfirmarDescarte(false)}
        >
          <p>O que você escreveu ainda não foi enviado. Voltando agora, a manutenção não recebe nada.</p>
        </ModalConfirmar>
      )}
    </div>
  );
}

/** Erro de um campo: nomeia o problema ao lado dele, em vermelho e com ícone. */
function ErroDoCampo({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <span id={id} role="alert" className="mt-1.5 flex items-start gap-1.5 text-[14px] font-semibold text-sv-vermelho">
      <AvisoIcon size={16} className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </span>
  );
}

/** Select nativo com a seta da Sinalização (a do navegador não segue o tema). */
function Seletor({ className = '', children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select {...props} className={`${campo} h-11 appearance-none pr-10 ${className}`}>
        {children}
      </select>
      <SetaBaixoIcon size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sv-tinta-2" />
    </div>
  );
}
