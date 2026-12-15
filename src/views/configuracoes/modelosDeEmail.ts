import type { EmailTemplateSettings } from '../../services/settingsApi';

/**
 * OS MODELOS DE E-MAIL DE FÁBRICA (vieram do `SettingsView` na F3.8): a tela os mostra
 * quando o servidor ainda não tem nenhum gravado. Gravar é por gatilho, em Comunicação.
 */
export const MODELO_PADRAO: EmailTemplateSettings = {
  trigger: 'EMAIL-NOVA-OS',
  subject: '{{ticket.id}} - {{ticket.subject}}',
  body: `Olá {{requester.name}},

Recebemos sua solicitação e ela já entrou na fila de triagem.

Sede: {{ticket.sede}}`,
  recipients: '',
};

export const ehModeloDaDiretoria = (item: EmailTemplateSettings) =>
  String(item?.trigger || '').trim().toUpperCase().startsWith('EMAIL-DIRETORIA');

export const MODELOS_PADRAO: EmailTemplateSettings[] = [
  MODELO_PADRAO,
  {
    trigger: 'EMAIL-TRIAGEM-EM-ANDAMENTO',
    subject: '{{ticket.id}} - {{ticket.subject}}',
    body: `Olá {{requester.name}},

Sua solicitação está em triagem com a equipe de manutenção.`,
    recipients: '',
  },
  {
    trigger: 'EMAIL-PARECER-TECNICO',
    subject: '{{ticket.id}} - {{ticket.subject}}',
    body: `Olá {{requester.name}},

O parecer técnico foi concluído e a solicitação seguiu para definição da solução.`,
    recipients: '',
  },
  {
    trigger: 'EMAIL-AGUARDANDO-ORCAMENTO',
    subject: '{{ticket.id}} - {{ticket.subject}}',
    body: `Olá {{requester.name}},

Sua solicitação entrou na etapa de orçamento e comparação com fornecedores.`,
    recipients: '',
  },
  {
    trigger: 'EMAIL-EM-APROVACAO',
    subject: '{{ticket.id}} - {{ticket.subject}}',
    body: `Olá {{requester.name}},

Sua solicitação avançou para a etapa de aprovação.`,
    recipients: '',
  },
  {
    trigger: 'EMAIL-ACOES-PRELIMINARES',
    subject: '{{ticket.id}} - {{ticket.subject}}',
    body: `Olá {{requester.name}},

Sua solicitação entrou em ações preliminares.`,
    recipients: '',
  },
  {
    trigger: 'EMAIL-EXECUCAO-INICIADA',
    subject: '{{ticket.id}} - {{ticket.subject}}',
    body: `Olá {{requester.name}},

A execução do serviço foi iniciada.`,
    recipients: '',
  },
  {
    trigger: 'EMAIL-VALIDACAO-SOLICITANTE',
    subject: '{{ticket.id}} - {{ticket.subject}}',
    body: `Olá {{requester.name}},

A execução foi concluída e agora depende da sua validação para seguir com o encerramento.`,
    recipients: '',
  },
  {
    trigger: 'EMAIL-AGUARDANDO-PAGAMENTO',
    subject: '{{ticket.id}} - {{ticket.subject}}',
    body: `Olá {{requester.name}},

Sua validação foi registrada. A OS seguiu para pagamento e encerramento.`,
    recipients: '',
  },
  {
    trigger: 'EMAIL-FINANCEIRO-PAGAMENTO',
    subject: '{{ticket.id}} - Pagamento pendente',
    body: `A OS {{ticket.id}} entrou em etapa de pagamento e precisa de tratativa.

Status atual: {{ticket.status}}`,
    recipients: '',
  },
  {
    trigger: 'EMAIL-OS-ENCERRADA',
    subject: '{{ticket.id}} - {{ticket.subject}}',
    body: `Olá {{requester.name}},

A {{ticket.id}} foi encerrada com sucesso.

Garantia: {{guarantee.summary}}`,
    recipients: '',
  },
  {
    trigger: 'EMAIL-OS-CANCELADA',
    subject: '{{ticket.id}} - {{ticket.subject}}',
    body: `Olá {{requester.name}},

A {{ticket.id}} foi cancelada.

Motivo:
{{message.body}}`,
    recipients: '',
  },
  {
    trigger: 'EMAIL-NOVA-MENSAGEM',
    subject: '{{ticket.id}} - {{ticket.subject}}',
    body: `Olá {{requester.name}},

{{message.sender}} enviou uma nova mensagem.

{{message.body}}`,
    recipients: '',
  },
];
