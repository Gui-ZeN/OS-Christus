import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CarregandoIcon, FecharIcon, OkIcon } from '../../components/icons/src';
import { acao, acaoPrincipal, campo, rotuloDoCampo, tag } from '../../components/sv/denso';
import { useApp } from '../../context/AppContext';
import { fetchSettings, saveSettings, type EmailTemplateSettings } from '../../services/settingsApi';
import { buildEmailPreviewHtml, getTemplateTriggerLabel, SAMPLE_EMAIL_VARIABLES } from '../../utils/emailTemplatePreview';
import { mensagemDeErro } from '../../utils/errorMessage';
import { bloco, tituloDeBloco } from './estilos';
import { ehModeloDaDiretoria, MODELO_PADRAO, MODELOS_PADRAO } from './modelosDeEmail';
import { Recado } from './Recado';

const VARIAVEIS = [
  '{{ticket.id}}',
  '{{ticket.subject}}',
  '{{ticket.status}}',
  '{{ticket.region}}',
  '{{ticket.sede}}',
  '{{tracking.url}}',
  '{{requester.name}}',
  '{{message.body}}',
  '{{guarantee.summary}}',
];

/**
 * COMUNICAÇÃO (F3.8, só Admin): os modelos de e-mail por gatilho e, desde esta fatia,
 * "Quem pode autorizar por e-mail", que morava numa sub-aba do Catálogo técnico
 * (decisão do dono, 04/12).
 *
 * ⚠️ LISTA QUE NÃO CARREGOU NÃO SE GRAVA POR CIMA. Os autorizadores são gravados como a
 * lista inteira: se a leitura falhou e a tela começasse vazia, incluir um endereço
 * apagaria todos os outros. Com a leitura falha, a lista fica travada.
 */
export function AbaComunicacao() {
  const { currentUser } = useApp();
  const admin = currentUser?.role === 'Admin';
  const [carga, setCarga] = useState<'carregando' | 'ok' | 'falha'>('carregando');
  const [modelos, setModelos] = useState<EmailTemplateSettings[]>(MODELOS_PADRAO);
  const [modelo, setModelo] = useState<EmailTemplateSettings>(MODELO_PADRAO);
  const [salvando, setSalvando] = useState(false);
  const [salvo, setSalvo] = useState(false);
  const [erroDoModelo, setErroDoModelo] = useState<string | null>(null);
  const [autorizadores, setAutorizadores] = useState<string[]>([]);
  const [rascunho, setRascunho] = useState('');
  const [erroDoAutorizador, setErroDoAutorizador] = useState<string | null>(null);
  const [gravandoAutorizador, setGravandoAutorizador] = useState(false);
  const emCurso = useRef(false);
  const id = useId();

  useEffect(() => {
    let cancelado = false;
    (async () => {
      try {
        const remoto = await fetchSettings();
        if (cancelado) return;
        // ⚠️ Os modelos EMAIL-DIRETORIA-* continuam gravados em produção, mas a mensagem à
        // Diretoria saiu em 04/12/2026 e o servidor recusa esses gatilhos.
        const vigentes = (remoto.emailTemplates || []).filter(item => !ehModeloDaDiretoria(item));
        const lista = vigentes.length ? vigentes : MODELOS_PADRAO;
        setModelos(lista);
        const escolhido = remoto.emailTemplate && !ehModeloDaDiretoria(remoto.emailTemplate) ? remoto.emailTemplate : null;
        setModelo(escolhido || lista[0] || MODELO_PADRAO);
        setAutorizadores(
          Array.isArray(remoto.authorizers?.emails) ? remoto.authorizers!.emails.map(item => String(item || '').trim()).filter(Boolean) : []
        );
        setCarga('ok');
      } catch {
        if (!cancelado) setCarga('falha');
      }
    })();
    return () => {
      cancelado = true;
    };
  }, []);

  // Sandbox sem allow-scripts: a prévia renderiza um modelo editável; sem isso, um
  // <script> no corpo executaria na origem do app (vetor de XSS).
  const previa = useMemo(() => buildEmailPreviewHtml(modelo, SAMPLE_EMAIL_VARIABLES), [modelo]);

  const salvarModelo = async () => {
    if (salvando) return;
    setSalvando(true);
    setErroDoModelo(null);
    try {
      await saveSettings('emailTemplates', modelo);
      setModelos(atual =>
        [...atual.filter(item => item.trigger !== modelo.trigger), modelo].sort((a, b) => a.trigger.localeCompare(b.trigger, 'pt-BR'))
      );
      // Só confirma "salvo" se a API confirmou.
      setSalvo(true);
      window.setTimeout(() => setSalvo(false), 3000);
    } catch (error) {
      setErroDoModelo(mensagemDeErro(error, 'Falha ao salvar o modelo. Tente novamente.'));
    } finally {
      setSalvando(false);
    }
  };

  const gravarAutorizadores = async (lista: string[]) => {
    const limpa = Array.from(new Set(lista.map(item => item.trim().toLowerCase()).filter(Boolean)));
    await saveSettings('authorizers', { emails: limpa });
    setAutorizadores(limpa);
  };

  const incluirAutorizador = async () => {
    if (emCurso.current) return;
    const candidato = rascunho.trim().toLowerCase();
    if (!candidato) return;
    // Valida ANTES de salvar: endereço torto vira autorizador que nunca casa com remetente.
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(candidato)) return setErroDoAutorizador('Endereço inválido.');
    if (autorizadores.includes(candidato)) return setErroDoAutorizador('Esse endereço já está na lista.');
    emCurso.current = true;
    setGravandoAutorizador(true);
    setErroDoAutorizador(null);
    try {
      await gravarAutorizadores([...autorizadores, candidato]);
      setRascunho('');
    } catch {
      setErroDoAutorizador('Não foi possível salvar. Nada mudou na lista.');
    } finally {
      emCurso.current = false;
      setGravandoAutorizador(false);
    }
  };

  const tirarAutorizador = async (email: string) => {
    if (emCurso.current) return;
    emCurso.current = true;
    setGravandoAutorizador(true);
    setErroDoAutorizador(null);
    try {
      await gravarAutorizadores(autorizadores.filter(item => item !== email));
    } catch {
      setErroDoAutorizador('Não foi possível remover. Nada mudou na lista.');
    } finally {
      emCurso.current = false;
      setGravandoAutorizador(false);
    }
  };

  if (carga === 'carregando') {
    return (
      <div role="status" className="inline-flex items-center gap-2 px-[18px] py-11 text-[15px] text-sv-tinta-2 max-md:px-3">
        <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />
        Carregando a comunicação…
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto pb-6">
      {carga === 'falha' && (
        <div className="border-b border-sv-regua px-[18px] py-2 max-md:px-3">
          <Recado tom="erro">
            As configurações não carregaram. Aparecem os modelos de fábrica, e a lista de quem autoriza fica travada até recarregar a tela:
            gravar agora apagaria o que está salvo.
          </Recado>
        </div>
      )}

      <section aria-labelledby={`${id}-modelos`} className={bloco}>
        <div>
          <h2 id={`${id}-modelos`} className={tituloDeBloco}>
            Modelos de e-mail
          </h2>
          <p className="mt-1.5 text-[13.5px] text-sv-tinta-2">
            O texto de cada aviso automático. Confira a prévia antes de salvar: ela usa uma OS de exemplo.
          </p>
        </div>
        <div className="grid grid-cols-[260px_minmax(0,1fr)] items-start gap-4 max-lg:grid-cols-1 xl:grid-cols-[280px_minmax(0,1fr)_minmax(320px,400px)]">
          <ul aria-label="Gatilhos" className="m-0 grid list-none gap-0 overflow-hidden rounded-[3px] border-2 border-sv-regua-forte p-0 max-lg:max-h-[280px] max-lg:overflow-y-auto">
            {modelos.map(item => {
              const atual = item.trigger === modelo.trigger;
              return (
                <li key={item.trigger} className="border-b border-sv-regua last:border-b-0">
                  <button
                    type="button"
                    aria-pressed={atual}
                    onClick={() => {
                      setModelo(item);
                      setErroDoModelo(null);
                      setSalvo(false);
                    }}
                    className="grid w-full gap-0.5 border-0 bg-sv-placa px-3 py-2 text-left hover:bg-sv-chao aria-pressed:bg-sv-tinta aria-pressed:text-sv-chao"
                  >
                    <span className="font-semibold">{getTemplateTriggerLabel(item.trigger)}</span>
                    <span className={`text-[12.5px] [overflow-wrap:anywhere] ${atual ? 'text-sv-chao/80' : 'text-sv-tinta-2'}`}>
                      {item.recipients?.trim() ? `Para: ${item.recipients}` : 'Destinatário definido pelo fluxo'}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="grid content-start gap-3">
            <div className="grid gap-1.5">
              <label htmlFor={`${id}-assunto`} className={rotuloDoCampo}>
                Assunto
              </label>
              <input id={`${id}-assunto`} value={modelo.subject} disabled aria-describedby={`${id}-assunto-dica`} className={campo} />
              <span id={`${id}-assunto-dica`} className="text-[12.5px] text-sv-tinta-2">
                Fixo por OS, para manter toda a conversa no mesmo fio do e-mail.
              </span>
            </div>
            <div className="grid gap-1.5">
              <label htmlFor={`${id}-para`} className={rotuloDoCampo}>
                Destinatários padrão <span className="font-normal">(opcional)</span>
              </label>
              <input
                id={`${id}-para`}
                value={modelo.recipients}
                onChange={event => setModelo(atual => ({ ...atual, recipients: event.target.value }))}
                placeholder="email1@dominio.com, email2@dominio.com"
                aria-describedby={`${id}-para-dica`}
                className={campo}
              />
              <span id={`${id}-para-dica`} className="text-[12.5px] text-sv-tinta-2">
                Preenchido, o sistema usa estes e-mails no gatilho sem depender do destinatário da OS.
              </span>
            </div>
            <div className="grid gap-1.5">
              <label htmlFor={`${id}-corpo`} className={rotuloDoCampo}>
                Corpo do e-mail
              </label>
              <textarea
                id={`${id}-corpo`}
                value={modelo.body}
                onChange={event => setModelo(atual => ({ ...atual, body: event.target.value }))}
                className="h-72 w-full min-w-0 rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa p-2 font-mono text-[13px] leading-[1.5] text-sv-tinta focus-visible:border-sv-azul"
              />
            </div>
            <div className="grid gap-1.5">
              <span className={rotuloDoCampo}>Variáveis úteis</span>
              <div className="flex flex-wrap gap-1">
                {VARIAVEIS.map(v => (
                  <code key={v} className={`${tag} font-mono`}>
                    {v}
                  </code>
                ))}
              </div>
            </div>
            <div role="alert">{erroDoModelo && <Recado tom="erro">{erroDoModelo}</Recado>}</div>
            <div className="flex justify-end">
              <button
                type="button"
                className={`${acaoPrincipal} aria-disabled:cursor-wait aria-disabled:opacity-80`}
                aria-disabled={salvando || undefined}
                onClick={() => void salvarModelo()}
              >
                {salvando ? <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" /> : <OkIcon size={16} />}
                {salvando ? 'Salvando…' : salvo ? 'Modelo salvo' : 'Salvar modelo'}
              </button>
            </div>
            <span role="status" className="sr-only">
              {salvo ? 'Modelo salvo.' : ''}
            </span>
          </div>

          <div className="grid content-start gap-1.5 max-xl:col-span-2 max-lg:col-span-1">
            <span className={rotuloDoCampo}>Prévia</span>
            <div className="overflow-hidden rounded-[3px] border-2 border-sv-regua-forte bg-sv-chao">
              <iframe title="Prévia do e-mail" srcDoc={previa} sandbox="" className="h-[560px] w-full bg-transparent" />
            </div>
          </div>
        </div>
      </section>

      {admin && (
        <section aria-labelledby={`${id}-autoriza`} className={bloco}>
          <div>
            <h2 id={`${id}-autoriza`} className={tituloDeBloco}>
              Quem pode autorizar por e-mail
            </h2>
            <p className="mt-1.5 max-w-[80ch] text-[13.5px] text-sv-tinta-2">
              Quando alguém desta lista responder “autorizado”, “aprovado” ou “pode seguir” na conversa de uma OS, o sistema registra a
              autorização no histórico, com a frase exata e quem escreveu. Só registra: a etapa não anda sozinha, e frases como “ainda não está
              autorizado” são ignoradas de propósito.
            </p>
          </div>
          <p className="text-[13.5px] tabular-nums">
            {autorizadores.length === 0 ? (
              <>
                <b>Desligado.</b> <span className="text-sv-tinta-2">Sem ninguém cadastrado, nenhuma mensagem é lida como autorização.</span>
              </>
            ) : (
              <b>
                {autorizadores.length} {autorizadores.length === 1 ? 'endereço' : 'endereços'}
              </b>
            )}
          </p>
          {autorizadores.length > 0 && (
            <ul aria-label="Endereços que autorizam" className="m-0 flex list-none flex-wrap gap-1.5 p-0">
              {autorizadores.map(email => (
                <li
                  key={email}
                  className="inline-flex min-h-7 items-center gap-0.5 rounded-[3px] border-[1.5px] border-sv-regua-forte pl-2 text-[13.5px] [overflow-wrap:anywhere]"
                >
                  {email}
                  <button
                    type="button"
                    aria-label={`Remover ${email}`}
                    aria-disabled={gravandoAutorizador || carga !== 'ok' || undefined}
                    onClick={() => {
                      if (!gravandoAutorizador && carga === 'ok') void tirarAutorizador(email);
                    }}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-[2px] border-0 bg-transparent text-sv-tinta-2 hover:bg-sv-chao hover:text-sv-vermelho aria-disabled:cursor-not-allowed aria-disabled:opacity-45"
                  >
                    <FecharIcon size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex max-w-[560px] gap-1.5 max-md:flex-col">
            <label htmlFor={`${id}-novo`} className="sr-only">
              E-mail de quem autoriza
            </label>
            <input
              id={`${id}-novo`}
              type="email"
              value={rascunho}
              disabled={carga !== 'ok'}
              onChange={event => {
                setRascunho(event.target.value);
                if (erroDoAutorizador) setErroDoAutorizador(null);
              }}
              onKeyDown={event => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void incluirAutorizador();
                }
              }}
              placeholder="email@dominio.com"
              aria-describedby={`${id}-novo-erro`}
              aria-invalid={erroDoAutorizador ? true : undefined}
              className={`${campo} aria-invalid:border-sv-vermelho`}
            />
            <button
              type="button"
              className={`${acao} aria-disabled:cursor-wait aria-disabled:opacity-60`}
              disabled={carga !== 'ok'}
              aria-disabled={gravandoAutorizador || undefined}
              onClick={() => void incluirAutorizador()}
            >
              {gravandoAutorizador && <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />}
              Adicionar
            </button>
          </div>
          <div id={`${id}-novo-erro`} aria-live="polite" className="text-[13px] font-semibold text-sv-vermelho">
            {erroDoAutorizador}
          </div>
        </section>
      )}
    </div>
  );
}
