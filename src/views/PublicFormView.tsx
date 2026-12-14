import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AvisoIcon,
  CarregandoIcon,
  FecharIcon,
  ImagemIcon,
  OkCirculoIcon,
  SetaBaixoIcon,
  SetaLongaDireitaIcon,
  SetaLongaEsquerdaIcon,
} from '../components/icons/src';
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
} from './publicForm/regras';
interface PublicFormViewProps {
  onBack: () => void;
}


export function PublicFormView({ onBack }: PublicFormViewProps) {
  const { addTicket } = useApp();
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState('');
  const [createdToken, setCreatedToken] = useState('');

  const [formData, setFormData] = useState({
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
  });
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

  useEffect(() => {
    let cancelled = false;
    setCatalogLoading(true);
    (async () => {
      try {
        const catalog = await fetchCatalog();
        if (!cancelled) {
          setCatalogRegions(catalog.regions);
          setCatalogSites(catalog.sites);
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
  }, [catalogReloadKey]);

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
    const firstInvalidField = Object.keys(newErrors)[0];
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
    if (isSubmitting) return;
    if (!validateForm()) return;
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
      setFormData({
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
      });
      setFiles([]);
    } catch (error) {
      setSubmitError(getPublicFormSubmitError(mensagemDeErro(error, '')));
      setIsSubmitting(false);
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

  return (
    <PaginaPublica>
      <button type="button" onClick={onBack} className={`${botaoTexto} mb-3`}>
        <SetaLongaEsquerdaIcon size={18} /> Voltar
      </button>
      <h1 className="text-[28px] font-semibold leading-tight sm:text-[32px]">Nova Ordem de Serviço</h1>
      <p className="mt-1.5 text-[16px] text-sv-tinta-2">
        Preencha os dados abaixo para solicitar uma manutenção.
      </p>

      {isSubmitted ? (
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
            <button type="button" onClick={onBack} className={`${botaoApoio} sm:flex-1`}>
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
        </form>
      )}
    </PaginaPublica>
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
