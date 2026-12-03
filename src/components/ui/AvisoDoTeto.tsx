import { useEffect, useState, type RefObject } from 'react';
import { TETO_DO_TEXTO } from '../../hooks/useEscrever';

/** A Caixa dispara este evento no campo quando troca o texto por código (limpar, @menção, foto). */
export const EVENTO_TEXTO_TROCADO = 'texto-trocado';

const AVISAR_A_PARTIR_DE = Math.floor(TETO_DO_TEXTO * 0.9);

/**
 * O TETO DO TEXTO, perto dele. Some longe do limite; perto, conta; acima, diz o que fazer.
 * Nunca corta: `maxLength` truncaria uma colagem em silêncio.
 */
export function AvisoDoTeto({ tamanho, className = '' }: { tamanho: number; className?: string }) {
  if (tamanho < AVISAR_A_PARTIR_DE) return null;
  const passou = tamanho > TETO_DO_TEXTO;
  return (
    <p className={`text-xs tabular-nums ${passou ? 'text-roman-danger' : 'text-roman-text-sub'} ${className}`}>
      {tamanho.toLocaleString('pt-BR')} de {TETO_DO_TEXTO.toLocaleString('pt-BR')} caracteres
      {passou && <span role="alert"> — passou do limite. Encurte o texto para enviar.</span>}
    </p>
  );
}

/**
 * O mesmo aviso para o campo NÃO-controlado da Caixa: escuta o próprio campo, e só este
 * pedaço redesenha ao digitar (o campo saiu do estado justamente para a Caixa inteira
 * não redesenhar a cada tecla). Longe do limite o estado fica parado em 0.
 */
export function AvisoDoTetoDoCampo({ campo, className }: { campo: RefObject<HTMLTextAreaElement | null>; className?: string }) {
  const [tamanho, setTamanho] = useState(0);
  useEffect(() => {
    const el = campo.current;
    if (!el) return undefined;
    const medir = () => {
      const n = el.value.trim().length;
      setTamanho(n >= AVISAR_A_PARTIR_DE ? n : 0);
    };
    medir();
    el.addEventListener('input', medir);
    el.addEventListener(EVENTO_TEXTO_TROCADO, medir);
    return () => {
      el.removeEventListener('input', medir);
      el.removeEventListener(EVENTO_TEXTO_TROCADO, medir);
    };
  }, [campo]);
  return <AvisoDoTeto tamanho={tamanho} className={className} />;
}
