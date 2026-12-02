/**
 * O QUE CADA PAPEL RECEBE DA OS NA LISTAGEM.
 *
 * ⚠️ NASCEU DE UMA REGRESSÃO (02/12/2026). O dado financeiro era protegido pela rota
 * `/api/procurement`, com teste negativo para o Usuario. Em 10/09 a rota foi apagada,
 * o orçado/realizado passou a morar na própria OS (`orcamento`), e a listagem entrega
 * a OS com `...ticket` — então o Usuario passou a receber o custo de todas as OS da
 * sede dele, e o teste que provava o contrário foi apagado junto com a rota.
 *
 * Lista de campos CORTADOS, não de permitidos: o Usuario usa os Indicadores, que leem
 * dezenas de campos da OS, e uma lista de permitidos errada esvaziaria a tela dele em
 * silêncio. O preço é este: campo financeiro novo na OS ENTRA AQUI, ou vaza.
 *
 * O Diretor vê (decisão de 02/12/2026): custo é o que a diretoria quer do sistema.
 */
const CAMPOS_FINANCEIROS = ['orcamento'];
const PAPEIS_QUE_VEEM_FINANCEIRO = new Set(['Admin', 'Gestor', 'Diretor']);

export function projetarOsParaPapel(ticket, role) {
  if (PAPEIS_QUE_VEEM_FINANCEIRO.has(role)) return ticket;
  const projetada = { ...ticket };
  for (const campo of CAMPOS_FINANCEIROS) delete projetada[campo];
  return projetada;
}
