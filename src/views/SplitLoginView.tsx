import React, { useState } from 'react';
import { CarregandoIcon, SetaLongaDireitaIcon, SetaLongaEsquerdaIcon } from '../components/icons/src';
import { mensagemDeErro } from '../utils/errorMessage';
import { Marca } from '../components/sv/Marca';
import { conferirCodigoDeAcesso, definirSenhaComCodigo, pareceCodigoDeAcesso } from '../services/passwordResetApi';
import { ErroDeCredencial } from '../services/authClient';
import { ApiError } from '../services/apiClient';
/**
 * A PORTA DO SISTEMA — login e abertura de chamado na MESMA tela.
 *
 * Havia uma landing antes desta, e ela repetia o painel da esquerda daqui: mesmo
 * logo, mesmo "Gestão de Manutenção" em serifa com o dourado no itálico, mesma
 * promessa. O único conteúdo próprio dela eram dois cartões — um para entrar, outro
 * para abrir chamado. Ou seja: as 28 pessoas com acesso pagavam um clique por dia
 * para atravessar uma tela que repetia a seguinte.
 *
 * O caminho do chamado NÃO foi enterrado, e isso é decisão de produto e não de
 * espaço: 98% das OS nascem por e-mail e só 2% pelo formulário (4 de 181 medidas em
 * 13/08), mas a diretoria quer justamente puxar as pessoas para o formulário. Reduzir
 * a presença dele aqui brigaria com a direção — então ele fica visível, ao lado do
 * login, em vez de escondido atrás de mais um clique.
 */
interface SplitLoginViewProps {
  onLogin: (email: string, password: string) => Promise<void>;
  onGoogleLogin?: () => Promise<void>;
  onForgotPassword: (email: string) => Promise<void>;
  /** Ausente quando ESTA é a primeira tela: um "Voltar" sem destino é um laço. */
  onBack?: () => void;
  onOpenForm?: () => void;
  authEnabled?: boolean;
  /** A recusa do servidor ao conferir o acesso; vem do contexto porque esta tela é desmontada durante a conferência. */
  acessoRecusado?: string | null;
}

export function SplitLoginView({ onLogin, onGoogleLogin, onForgotPassword, onBack, onOpenForm, authEnabled = false, acessoRecusado = null }: SplitLoginViewProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [isPasswordResetLoading, setIsPasswordResetLoading] = useState(false);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [passwordResetFeedback, setPasswordResetFeedback] = useState<string | null>(null);
  // Primeiro acesso: o código conferiu e a pessoa cria a senha dela. O código fica só em
  // memória até o `definir`, que o revalida no servidor (12/2026).
  const [primeiroAcesso, setPrimeiroAcesso] = useState<{ codigo: string; nome: string } | null>(null);
  const [novaSenha, setNovaSenha] = useState('');
  const [repeticao, setRepeticao] = useState('');

  const handleLogin = async () => {
    setIsLoading(true);
    setError(null);
    const email = loginEmail.trim().toLowerCase();
    try {
      await onLogin(email, loginPassword);
    } catch (err) {
      // A senha vem primeiro. O servidor só é consultado quando o Firebase recusou a
      // credencial E o que foi digitado tem cara de código (9 letras/números). Uma senha
      // ERRADA nesse formato chega à API: ela não é gravada nem logada, mas pode gastar
      // uma tentativa de um código pendente. Por isso, se o código também não confere,
      // a tela mostra o erro da senha, que é o mais provável.
      if (authEnabled && err instanceof ErroDeCredencial && pareceCodigoDeAcesso(loginPassword)) {
        try {
          const { nome } = await conferirCodigoDeAcesso(email, loginPassword);
          setPrimeiroAcesso({ codigo: loginPassword, nome });
          setLoginPassword('');
        } catch (erroDoCodigo) {
          // 429 (muitas tentativas) é informação útil; o resto vira o erro da senha.
          setError(erroDoCodigo instanceof ApiError && erroDoCodigo.status === 429 ? mensagemDeErro(erroDoCodigo, 'Falha no login.') : mensagemDeErro(err, 'Falha no login.'));
        }
      } else {
        setError(mensagemDeErro(err, 'Falha no login.'));
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleCriarSenha = async () => {
    if (!primeiroAcesso) return;
    if (novaSenha !== repeticao) {
      setError('As duas senhas não são iguais.');
      return;
    }
    setIsLoading(true);
    setError(null);
    const email = loginEmail.trim().toLowerCase();
    try {
      await definirSenhaComCodigo(email, primeiroAcesso.codigo, novaSenha);
    } catch (err) {
      setError(mensagemDeErro(err, 'Não foi possível criar a senha.'));
      setIsLoading(false);
      return;
    }
    // O código já foi consumido: daqui em diante a etapa 2 não serve mais. Se o login
    // falhar (rede, diretório), a pessoa volta ao login com a senha que acabou de criar,
    // em vez de reenviar um código morto e ler "código inválido".
    setPrimeiroAcesso(null);
    setNovaSenha('');
    setRepeticao('');
    try {
      await onLogin(email, novaSenha);
    } catch (err) {
      setError(`Sua senha foi criada. Entre com ela. (${mensagemDeErro(err, 'O login falhou agora.')})`);
    } finally {
      setIsLoading(false);
    }
  };

  const sairDoPrimeiroAcesso = () => {
    setPrimeiroAcesso(null);
    setNovaSenha('');
    setRepeticao('');
    setError(null);
  };

  const handleGoogleLogin = async () => {
    if (!onGoogleLogin) return;
    setIsGoogleLoading(true);
    setError(null);
    try {
      await onGoogleLogin();
    } catch (err) {
      setError(mensagemDeErro(err, 'Falha no login com Google.'));
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    const normalizedEmail = loginEmail.trim().toLowerCase();
    if (!normalizedEmail) {
      setError('Informe seu e-mail institucional para recuperar a senha.');
      return;
    }
    setIsPasswordResetLoading(true);
    setError(null);
    setPasswordResetFeedback(null);
    try {
      await onForgotPassword(normalizedEmail);
      setPasswordResetFeedback('Se o e-mail estiver cadastrado, chega nele um código que vale 1 hora. Digite o código no campo Senha.');
    } catch (err) {
      setError(mensagemDeErro(err, 'Falha ao solicitar recuperação de senha.'));
    } finally {
      setIsPasswordResetLoading(false);
    }
  };

  const ocupado = isLoading || isGoogleLoading || isPasswordResetLoading;
  const campo =
    'h-11 w-full rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa px-3 text-[15px] text-sv-tinta placeholder:text-sv-tinta-3 focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-sv-azul';
  const rotulo = 'mb-1.5 block text-[13px] font-semibold text-sv-tinta-2';

  // A legenda do painel ensina a linguagem antes do primeiro clique: na Gestão, a cor
  // da placa é o estado da OS (Sinalização de Obra, 12/2026).
  const legenda: Array<[string, string]> = [
    ['bg-sv-amarelo text-sv-sobre-amarelo border-sv-amarelo', 'Sem andamento'],
    ['bg-sv-vermelho text-sv-sobre-vermelho border-sv-vermelho', 'Travada'],
    ['bg-sv-verde text-sv-sobre-verde border-sv-verde', 'Concluída'],
    ['bg-sv-azul text-sv-sobre-azul border-sv-azul', 'Ação'],
  ];

  return (
    <div className="h-screen w-full overflow-hidden bg-sv-chao font-sv text-sv-tinta">
      <div className="grid h-full w-full lg:grid-cols-[1.05fr_1fr]">
        <section className="hidden h-full flex-col justify-between bg-sv-topo p-14 text-sv-topo-tinta lg:flex">
          <div>
            <Marca tamanho={56} tom="escuro" />
            <h1 className="mt-12 max-w-lg text-[40px] font-semibold leading-[1.15]">
              Ordens de serviço da manutenção predial.
            </h1>
            <p className="mt-5 max-w-md text-lg leading-relaxed text-sv-topo-tinta/70">
              Triagem, conversa e acompanhamento de cada OS, do e-mail de quem pediu até o encerramento.
            </p>
          </div>
          <div>
            <p className="text-sm font-semibold text-sv-topo-tinta/70">Na Gestão, a cor é o estado da OS</p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {legenda.map(([cor, nome]) => (
                <li
                  key={nome}
                  className={`inline-flex h-8 items-center rounded-[3px] border-2 px-3 font-placa text-[14px] font-extrabold uppercase tracking-[0.05em] ${cor}`}
                >
                  {nome}
                </li>
              ))}
            </ul>
            <p className="mt-8 text-sm text-sv-topo-tinta/60">Ambiente interno da manutenção do Grupo Christus.</p>
          </div>
        </section>

        <section className="h-full overflow-y-auto overflow-x-hidden px-5 py-8 sm:px-8 lg:px-12 lg:py-14">
          <div className="mx-auto w-full max-w-md">
            <div className="mb-8 lg:hidden">
              <Marca tamanho={30} />
            </div>
            {onBack && (
              <button
                onClick={onBack}
                className="mb-8 inline-flex items-center gap-2 text-sm font-semibold text-sv-tinta-2 hover:text-sv-tinta"
              >
                <SetaLongaEsquerdaIcon size={16} /> Voltar
              </button>
            )}

            {primeiroAcesso ? (
              <>
                <h2 className="text-[30px] font-semibold leading-tight">Crie sua senha</h2>
                <p className="mt-1 text-[15px] text-sv-tinta-2">
                  {primeiroAcesso.nome ? `${primeiroAcesso.nome}, o código conferiu.` : 'O código conferiu.'} A senha é sua e o código deixa de valer.
                </p>
              </>
            ) : (
              <>
                <h2 className="text-[30px] font-semibold leading-tight">Entrar no Serv3</h2>
                <p className="mt-1 text-[15px] text-sv-tinta-2">Apenas colaboradores autorizados.</p>
              </>
            )}

            <div className="mt-8 space-y-4">
              {(error || acessoRecusado) && (
                <div role="alert" className="rounded-[3px] border-2 border-sv-vermelho bg-sv-placa px-4 py-3 text-sm">
                  <div className="font-semibold text-sv-vermelho">Não foi possível entrar</div>
                  <div className="mt-1 text-sv-tinta">{error || acessoRecusado}</div>
                </div>
              )}
              {passwordResetFeedback && (
                <div role="status" className="rounded-[3px] border-2 border-sv-verde bg-sv-placa px-4 py-3 text-sm">
                  <div className="font-semibold text-sv-tinta">Recuperação enviada</div>
                  <div className="mt-1 text-sv-tinta">{passwordResetFeedback}</div>
                </div>
              )}

              {primeiroAcesso && (
                <form
                  onSubmit={event => {
                    event.preventDefault();
                    void handleCriarSenha();
                  }}
                  noValidate
                  className="space-y-5"
                >
                  <div>
                    <label htmlFor="nova-senha" className={rotulo}>Nova senha</label>
                    <input
                      id="nova-senha"
                      type="password"
                      value={novaSenha}
                      onChange={event => setNovaSenha(event.target.value)}
                      autoComplete="new-password"
                      autoFocus
                      className={campo}
                    />
                    <p className="mt-1.5 text-[13px] text-sv-tinta-2">Pelo menos 8 caracteres.</p>
                  </div>
                  <div>
                    <label htmlFor="repita-senha" className={rotulo}>Repita a nova senha</label>
                    <input
                      id="repita-senha"
                      type="password"
                      value={repeticao}
                      onChange={event => setRepeticao(event.target.value)}
                      autoComplete="new-password"
                      className={campo}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isLoading || novaSenha.length < 8 || !repeticao}
                    className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-[3px] border-2 border-sv-azul bg-sv-azul font-placa text-[15px] font-bold uppercase tracking-[0.05em] text-sv-sobre-azul hover:brightness-110 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {isLoading ? <CarregandoIcon size={20} className="animate-spin" /> : <>Criar senha e entrar <SetaLongaDireitaIcon size={18} /></>}
                  </button>
                  <button
                    type="button"
                    onClick={sairDoPrimeiroAcesso}
                    className="inline-flex items-center gap-2 text-sm font-semibold text-sv-tinta-2 hover:text-sv-tinta"
                  >
                    <SetaLongaEsquerdaIcon size={16} /> Voltar ao login
                  </button>
                </form>
              )}

              {!primeiroAcesso && (<>
              <form
                onSubmit={event => {
                  event.preventDefault();
                  void handleLogin();
                }}
                noValidate
                className="space-y-5"
              >
                <div>
                  <label htmlFor="login-email" className={rotulo}>E-mail institucional</label>
                  <input
                    id="login-email"
                    type="email"
                    value={loginEmail}
                    onChange={event => setLoginEmail(event.target.value)}
                    placeholder="seu@email.com"
                    autoComplete="email"
                    className={campo}
                  />
                </div>

                <div>
                  <label htmlFor="login-password" className={rotulo}>Senha ou código de acesso</label>
                  <input
                    id="login-password"
                    type="password"
                    value={loginPassword}
                    onChange={event => setLoginPassword(event.target.value)}
                    placeholder="••••••••"
                    autoComplete="current-password"
                    className={campo}
                  />
                  <div className="mt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => void handleForgotPassword()}
                      disabled={ocupado || !authEnabled}
                      className="text-sm font-semibold text-sv-azul underline underline-offset-4 disabled:cursor-not-allowed disabled:opacity-45 disabled:no-underline"
                    >
                      {isPasswordResetLoading ? 'Enviando…' : 'Esqueci minha senha'}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={ocupado || !loginEmail.trim() || !loginPassword.trim()}
                  className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-[3px] border-2 border-sv-azul bg-sv-azul font-placa text-[15px] font-bold uppercase tracking-[0.05em] text-sv-sobre-azul hover:brightness-110 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {isLoading ? (
                    <CarregandoIcon size={20} className="animate-spin" />
                  ) : (
                    <>Acessar o sistema <SetaLongaDireitaIcon size={18} /></>
                  )}
                </button>
              </form>

              {authEnabled && onGoogleLogin && (
                <>
                  <div className="flex items-center gap-3 text-sm text-sv-tinta-2">
                    <div className="h-px flex-1 bg-sv-regua" />
                    <span>ou</span>
                    <div className="h-px flex-1 bg-sv-regua" />
                  </div>
                  <button
                    onClick={() => void handleGoogleLogin()}
                    disabled={isLoading || isGoogleLoading}
                    className="inline-flex h-12 w-full items-center justify-center gap-3 rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa font-placa text-[15px] font-bold uppercase tracking-[0.05em] text-sv-tinta hover:bg-sv-chao active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {isGoogleLoading ? (
                      <CarregandoIcon size={20} className="animate-spin" />
                    ) : (
                      <>
                        <span aria-hidden="true" className="font-sv text-lg font-semibold normal-case text-[#4285F4]">G</span>
                        Entrar com Google
                      </>
                    )}
                  </button>
                </>
              )}
              </>)}
            </div>

            {/* NÃO É DA EQUIPE? — o outro caminho, visível sem mais um clique. Fica depois
                do login porque é o menos frequente aqui (28 pessoas entram no painel; o
                formulário abriu 4 OS na história), mas com peso próprio. Enterrá-lo
                brigaria com a decisão de produto de puxar as pessoas para o formulário. */}
            {onOpenForm && (
              <div className="mt-10 border-t border-sv-regua pt-6">
                <h3 className="text-sm font-semibold text-sv-tinta-2">Não é da equipe?</h3>
                <button
                  onClick={onOpenForm}
                  className="group mt-2 flex w-full items-center justify-between gap-3 rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa px-4 py-3 text-left hover:bg-sv-chao active:translate-y-px"
                >
                  <span>
                    <span className="block text-[17px] font-semibold text-sv-tinta">Abrir chamado</span>
                    <span className="mt-0.5 block text-sm text-sv-tinta-2">Sem login. O acompanhamento vai por e-mail.</span>
                  </span>
                  <SetaLongaDireitaIcon size={20} className="shrink-0 text-sv-azul transition-transform group-hover:translate-x-1" />
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
