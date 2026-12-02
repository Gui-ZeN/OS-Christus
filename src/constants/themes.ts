export type AppThemeId = 'official' | 'dark';

export interface AppThemeOption {
  id: AppThemeId;
  label: string;
}

/**
 * Dois temas desde o remodelamento (12/2026): claro, a cena real (escritório de dia),
 * e escuro. Horizonte Solar e Rubronegro saíram; quem estava neles volta ao claro,
 * porque `getInitialTheme` cai no padrão quando o valor guardado não está aqui.
 * Os ids não mudam para não perder a escolha guardada de quem já usa claro ou escuro.
 */
export const APP_THEMES: AppThemeOption[] = [
  { id: 'official', label: 'Claro' },
  { id: 'dark', label: 'Escuro' },
];

export const DEFAULT_APP_THEME: AppThemeId = 'official';
