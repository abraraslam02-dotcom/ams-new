export type AppThemeCategory = 'light' | 'split';

export type AppThemeId =
  | 'emerald-porcelain'
  | 'royal-sapphire'
  | 'ocean-teal'
  | 'indigo-clinical'
  | 'warm-terracotta'
  | 'rose-quartz'
  | 'amber-apothecary'
  | 'mint-crisp'
  | 'sky-breeze'
  | 'lavender-studio'
  | 'sage-botanical'
  | 'pearl-monochrome'
  | 'midnight-emerald'
  | 'navy-executive'
  | 'charcoal-pro'
  | 'obsidian-blue'
  | 'deep-plum'
  | 'espresso-gold'
  | 'steel-petrol'
  | 'crimson-care';

export interface AppThemeTokens {
  '--app-canvas': string;
  '--app-surface': string;
  '--app-surface-alt': string;
  '--app-surface-hover': string;
  '--app-border': string;
  '--app-border-strong': string;
  '--app-text': string;
  '--app-text-muted': string;
  '--app-text-subtle': string;
  '--app-primary': string;
  '--app-primary-hover': string;
  '--app-primary-2': string;
  '--app-primary-soft': string;
  '--app-primary-soft-strong': string;
  '--app-primary-border': string;
  '--app-primary-text': string;
  '--app-secondary': string;
  '--app-secondary-soft': string;
  '--app-sidebar-bg': string;
  '--app-sidebar-border': string;
  '--app-sidebar-text': string;
  '--app-sidebar-muted': string;
  '--app-sidebar-subtle': string;
  '--app-sidebar-hover': string;
  '--app-sidebar-active-bg': string;
  '--app-sidebar-active-text': string;
  '--app-sidebar-tile-bg': string;
  '--app-sidebar-tile-text': string;
  '--app-sidebar-tile-active-bg': string;
  '--app-sidebar-tile-active-text': string;
  '--app-sidebar-footer-bg': string;
  '--app-sidebar-input-bg': string;
  '--app-sidebar-input-border': string;
  '--app-sidebar-cta-bg': string;
  '--app-sidebar-cta-text': string;
  '--app-sidebar-is-dark': string;
  '--app-tabbar-bg': string;
  '--app-tabbar-border': string;
  '--app-tab-inactive-bg': string;
  '--app-tab-inactive-text': string;
  '--app-tab-inactive-hover': string;
  '--app-header-bg': string;
  '--app-header-border': string;
  '--app-hero-from': string;
  '--app-hero-via': string;
  '--app-hero-to': string;
  '--app-hero-border': string;
  '--app-preset-track': string;
  '--app-table-head-bg': string;
  '--app-divider': string;
  '--app-scrollbar-thumb': string;
  '--app-scrollbar-hover': string;
  '--app-clock-bg': string;
  '--app-clock-tile': string;
  '--app-clock-border': string;
  '--app-login-glow-1': string;
  '--app-login-glow-2': string;
  '--app-login-grid': string;
}

export interface AppThemeDefinition {
  id: AppThemeId;
  name: string;
  subtitle: string;
  category: AppThemeCategory;
  metaColor: string;
  swatch: {
    sidebar: string;
    canvas: string;
    primary: string;
    secondary: string;
    surface: string;
  };
  tokens: AppThemeTokens;
}

export const DEFAULT_APP_THEME_ID: AppThemeId = 'emerald-porcelain';
export const APP_THEME_STORAGE_KEY = 'ams_app_theme';
export const APP_THEME_VARS_STORAGE_KEY = 'ams_app_theme_vars';
export const APP_THEME_CHANGE_EVENT = 'ams-theme-changed';

interface LightThemeSeed {
  id: AppThemeId;
  name: string;
  subtitle: string;
  canvas: string;
  sidebarBg: string;
  surfaceAlt: string;
  surfaceHover: string;
  border: string;
  borderStrong: string;
  text: string;
  textMuted: string;
  textSubtle: string;
  primary: string;
  primaryHover: string;
  primary2: string;
  primarySoft: string;
  primarySoftStrong: string;
  primaryBorder: string;
  secondary: string;
  secondarySoft: string;
  tabbarBg: string;
  heroFrom: string;
  heroVia: string;
  heroTo: string;
  scrollThumb: string;
  scrollHover: string;
  gridColor: string;
}

function makeLightTheme(s: LightThemeSeed): AppThemeDefinition {
  return {
    id: s.id,
    name: s.name,
    subtitle: s.subtitle,
    category: 'light',
    metaColor: s.primary,
    swatch: {
      sidebar: s.sidebarBg,
      canvas: s.canvas,
      primary: s.primary,
      secondary: s.secondary,
      surface: '#ffffff',
    },
    tokens: {
      '--app-canvas': s.canvas,
      '--app-surface': '#ffffff',
      '--app-surface-alt': s.surfaceAlt,
      '--app-surface-hover': s.surfaceHover,
      '--app-border': s.border,
      '--app-border-strong': s.borderStrong,
      '--app-text': s.text,
      '--app-text-muted': s.textMuted,
      '--app-text-subtle': s.textSubtle,
      '--app-primary': s.primary,
      '--app-primary-hover': s.primaryHover,
      '--app-primary-2': s.primary2,
      '--app-primary-soft': s.primarySoft,
      '--app-primary-soft-strong': s.primarySoftStrong,
      '--app-primary-border': s.primaryBorder,
      '--app-primary-text': '#ffffff',
      '--app-secondary': s.secondary,
      '--app-secondary-soft': s.secondarySoft,
      '--app-sidebar-bg': s.sidebarBg,
      '--app-sidebar-border': s.border,
      '--app-sidebar-text': s.text,
      '--app-sidebar-muted': s.textMuted,
      '--app-sidebar-subtle': s.textSubtle,
      '--app-sidebar-hover': s.surfaceHover,
      '--app-sidebar-active-bg': s.primarySoft,
      '--app-sidebar-active-text': s.primary,
      '--app-sidebar-tile-bg': s.surfaceAlt,
      '--app-sidebar-tile-text': s.textMuted,
      '--app-sidebar-tile-active-bg': s.primarySoftStrong,
      '--app-sidebar-tile-active-text': s.primary,
      '--app-sidebar-footer-bg': s.surfaceAlt,
      '--app-sidebar-input-bg': '#ffffff',
      '--app-sidebar-input-border': s.borderStrong,
      '--app-sidebar-cta-bg': s.primary,
      '--app-sidebar-cta-text': '#ffffff',
      '--app-sidebar-is-dark': '0',
      '--app-tabbar-bg': s.tabbarBg,
      '--app-tabbar-border': s.border,
      '--app-tab-inactive-bg': 'transparent',
      '--app-tab-inactive-text': s.textMuted,
      '--app-tab-inactive-hover': s.surfaceHover,
      '--app-header-bg': '#ffffff',
      '--app-header-border': s.border,
      '--app-hero-from': s.heroFrom,
      '--app-hero-via': s.heroVia,
      '--app-hero-to': s.heroTo,
      '--app-hero-border': s.border,
      '--app-preset-track': s.tabbarBg,
      '--app-table-head-bg': s.surfaceAlt,
      '--app-divider': s.border,
      '--app-scrollbar-thumb': s.scrollThumb,
      '--app-scrollbar-hover': s.scrollHover,
      '--app-clock-bg': s.surfaceAlt,
      '--app-clock-tile': '#ffffff',
      '--app-clock-border': s.border,
      '--app-login-glow-1': s.primarySoftStrong,
      '--app-login-glow-2': s.secondarySoft,
      '--app-login-grid': s.gridColor,
    },
  };
}

interface SplitThemeSeed {
  id: AppThemeId;
  name: string;
  subtitle: string;
  canvas: string;
  surfaceAlt: string;
  surfaceHover: string;
  border: string;
  borderStrong: string;
  text: string;
  textMuted: string;
  textSubtle: string;
  primary: string;
  primaryHover: string;
  primary2: string;
  primarySoft: string;
  primarySoftStrong: string;
  primaryBorder: string;
  secondary: string;
  secondarySoft: string;
  sidebarBg: string;
  sidebarFooterBg: string;
  sidebarBorder: string;
  sidebarText: string;
  sidebarMuted: string;
  sidebarSubtle: string;
  sidebarHover: string;
  sidebarActiveBg: string;
  sidebarActiveText: string;
  sidebarTileBg: string;
  sidebarTileText: string;
  sidebarTileActiveBg: string;
  sidebarTileActiveText: string;
  sidebarInputBg: string;
  sidebarInputBorder: string;
  sidebarCtaBg: string;
  sidebarCtaText: string;
  tabbarBg: string;
  tabInactiveBg: string;
  tabInactiveHover: string;
  heroFrom: string;
  heroVia: string;
  heroTo: string;
  scrollThumb: string;
  scrollHover: string;
  gridColor: string;
}

function makeSplitTheme(s: SplitThemeSeed): AppThemeDefinition {
  return {
    id: s.id,
    name: s.name,
    subtitle: s.subtitle,
    category: 'split',
    metaColor: s.sidebarBg,
    swatch: {
      sidebar: s.sidebarBg,
      canvas: s.canvas,
      primary: s.primary,
      secondary: s.secondary,
      surface: '#ffffff',
    },
    tokens: {
      '--app-canvas': s.canvas,
      '--app-surface': '#ffffff',
      '--app-surface-alt': s.surfaceAlt,
      '--app-surface-hover': s.surfaceHover,
      '--app-border': s.border,
      '--app-border-strong': s.borderStrong,
      '--app-text': s.text,
      '--app-text-muted': s.textMuted,
      '--app-text-subtle': s.textSubtle,
      '--app-primary': s.primary,
      '--app-primary-hover': s.primaryHover,
      '--app-primary-2': s.primary2,
      '--app-primary-soft': s.primarySoft,
      '--app-primary-soft-strong': s.primarySoftStrong,
      '--app-primary-border': s.primaryBorder,
      '--app-primary-text': '#ffffff',
      '--app-secondary': s.secondary,
      '--app-secondary-soft': s.secondarySoft,
      '--app-sidebar-bg': s.sidebarBg,
      '--app-sidebar-border': s.sidebarBorder,
      '--app-sidebar-text': s.sidebarText,
      '--app-sidebar-muted': s.sidebarMuted,
      '--app-sidebar-subtle': s.sidebarSubtle,
      '--app-sidebar-hover': s.sidebarHover,
      '--app-sidebar-active-bg': s.sidebarActiveBg,
      '--app-sidebar-active-text': s.sidebarActiveText,
      '--app-sidebar-tile-bg': s.sidebarTileBg,
      '--app-sidebar-tile-text': s.sidebarTileText,
      '--app-sidebar-tile-active-bg': s.sidebarTileActiveBg,
      '--app-sidebar-tile-active-text': s.sidebarTileActiveText,
      '--app-sidebar-footer-bg': s.sidebarFooterBg,
      '--app-sidebar-input-bg': s.sidebarInputBg,
      '--app-sidebar-input-border': s.sidebarInputBorder,
      '--app-sidebar-cta-bg': s.sidebarCtaBg,
      '--app-sidebar-cta-text': s.sidebarCtaText,
      '--app-sidebar-is-dark': '1',
      '--app-tabbar-bg': s.tabbarBg,
      '--app-tabbar-border': s.sidebarBorder,
      '--app-tab-inactive-bg': s.tabInactiveBg,
      '--app-tab-inactive-text': s.sidebarMuted,
      '--app-tab-inactive-hover': s.tabInactiveHover,
      '--app-header-bg': '#ffffff',
      '--app-header-border': s.border,
      '--app-hero-from': s.heroFrom,
      '--app-hero-via': s.heroVia,
      '--app-hero-to': s.heroTo,
      '--app-hero-border': s.border,
      '--app-preset-track': s.surfaceAlt,
      '--app-table-head-bg': s.surfaceAlt,
      '--app-divider': s.border,
      '--app-scrollbar-thumb': s.scrollThumb,
      '--app-scrollbar-hover': s.scrollHover,
      '--app-clock-bg': s.surfaceAlt,
      '--app-clock-tile': '#ffffff',
      '--app-clock-border': s.border,
      '--app-login-glow-1': s.primarySoftStrong,
      '--app-login-glow-2': s.secondarySoft,
      '--app-login-grid': s.gridColor,
    },
  };
}

export const APP_THEMES: AppThemeDefinition[] = [
  // ===================== 12 LIGHT THEMES =====================
  makeLightTheme({
    id: 'emerald-porcelain',
    name: 'Emerald Porcelain',
    subtitle: 'Signature pharmacy green & crisp porcelain',
    canvas: '#f2f6f5',
    sidebarBg: '#f8fbfa',
    surfaceAlt: '#f4f8f7',
    surfaceHover: '#ebf3f1',
    border: '#dce5e2',
    borderStrong: '#c5d4cf',
    text: '#0d211b',
    textMuted: '#47615a',
    textSubtle: '#6c857e',
    primary: '#0b6b4f',
    primaryHover: '#085740',
    primary2: '#0f766e',
    primarySoft: '#eaf5f1',
    primarySoftStrong: '#d2ebe2',
    primaryBorder: '#a7d7c5',
    secondary: '#0369a1',
    secondarySoft: '#e6f2fa',
    tabbarBg: '#e8efed',
    heroFrom: '#ffffff',
    heroVia: '#f5fbf8',
    heroTo: '#edf6f4',
    scrollThumb: '#bfd1cb',
    scrollHover: '#96b0a7',
    gridColor: 'rgba(11,107,79,0.06)',
  }),
  makeLightTheme({
    id: 'royal-sapphire',
    name: 'Royal Sapphire',
    subtitle: 'Executive sapphire blue & clean ice canvas',
    canvas: '#f1f5fb',
    sidebarBg: '#f7faff',
    surfaceAlt: '#f3f7fc',
    surfaceHover: '#e8f0fa',
    border: '#d8e2f0',
    borderStrong: '#bfd0e6',
    text: '#0f1f3d',
    textMuted: '#455a7c',
    textSubtle: '#6b7fa1',
    primary: '#1d4ed8',
    primaryHover: '#1e40af',
    primary2: '#2563eb',
    primarySoft: '#ebf1ff',
    primarySoftStrong: '#d6e3ff',
    primaryBorder: '#b2c8fb',
    secondary: '#0e7490',
    secondarySoft: '#e6f5f8',
    tabbarBg: '#e5ecf6',
    heroFrom: '#ffffff',
    heroVia: '#f4f8ff',
    heroTo: '#ebf2fc',
    scrollThumb: '#b9cae3',
    scrollHover: '#91a9cc',
    gridColor: 'rgba(29,78,216,0.055)',
  }),
  makeLightTheme({
    id: 'ocean-teal',
    name: 'Ocean Teal',
    subtitle: 'Calm clinical teal & airy aqua mist',
    canvas: '#f0f7f7',
    sidebarBg: '#f6fbfb',
    surfaceAlt: '#f1f8f8',
    surfaceHover: '#e5f2f2',
    border: '#d4e6e6',
    borderStrong: '#b8d4d4',
    text: '#0c2629',
    textMuted: '#42666a',
    textSubtle: '#66898d',
    primary: '#0f766e',
    primaryHover: '#115e59',
    primary2: '#0891b2',
    primarySoft: '#e6f6f5',
    primarySoftStrong: '#ccebe8',
    primaryBorder: '#9dd6d1',
    secondary: '#0284c7',
    secondarySoft: '#e5f3fb',
    tabbarBg: '#e3efef',
    heroFrom: '#ffffff',
    heroVia: '#f3fbfb',
    heroTo: '#e9f5f6',
    scrollThumb: '#b4d1d1',
    scrollHover: '#8ab3b3',
    gridColor: 'rgba(15,118,110,0.055)',
  }),
  makeLightTheme({
    id: 'indigo-clinical',
    name: 'Indigo Clinical',
    subtitle: 'Refined indigo accent & cool pearl surfaces',
    canvas: '#f3f3fa',
    sidebarBg: '#f9f9fd',
    surfaceAlt: '#f5f4fb',
    surfaceHover: '#ebebf6',
    border: '#dcdcef',
    borderStrong: '#c5c4e2',
    text: '#1a183b',
    textMuted: '#514f78',
    textSubtle: '#76749a',
    primary: '#4338ca',
    primaryHover: '#3730a3',
    primary2: '#4f46e5',
    primarySoft: '#eeedfd',
    primarySoftStrong: '#dcdbfa',
    primaryBorder: '#b9b6f2',
    secondary: '#0891b2',
    secondarySoft: '#e6f6f9',
    tabbarBg: '#e7e7f4',
    heroFrom: '#ffffff',
    heroVia: '#f6f6fd',
    heroTo: '#efeffa',
    scrollThumb: '#c2c1df',
    scrollHover: '#9b9ac6',
    gridColor: 'rgba(67,56,202,0.055)',
  }),
  makeLightTheme({
    id: 'warm-terracotta',
    name: 'Warm Terracotta',
    subtitle: 'Sunlit sandstone linen & earthy copper accent',
    canvas: '#f8f3ee',
    sidebarBg: '#fcf9f5',
    surfaceAlt: '#f9f5f0',
    surfaceHover: '#f2eae2',
    border: '#e5d9cc',
    borderStrong: '#d2c1af',
    text: '#2d1c10',
    textMuted: '#6d5342',
    textSubtle: '#917665',
    primary: '#b45309',
    primaryHover: '#92400e',
    primary2: '#c2410c',
    primarySoft: '#fbf0e6',
    primarySoftStrong: '#f5dcc7',
    primaryBorder: '#e8bd96',
    secondary: '#0f766e',
    secondarySoft: '#e8f4f2',
    tabbarBg: '#eee6dc',
    heroFrom: '#ffffff',
    heroVia: '#fcf7f1',
    heroTo: '#f5ece3',
    scrollThumb: '#d1c0ae',
    scrollHover: '#b69f88',
    gridColor: 'rgba(180,83,9,0.055)',
  }),
  makeLightTheme({
    id: 'rose-quartz',
    name: 'Rose Quartz',
    subtitle: 'Crisp blush pearl & distinguished ruby rose',
    canvas: '#f9f3f5',
    sidebarBg: '#fdf9fa',
    surfaceAlt: '#faf5f7',
    surfaceHover: '#f3e8ec',
    border: '#e7d7dc',
    borderStrong: '#d5bcc4',
    text: '#2d121d',
    textMuted: '#6f4857',
    textSubtle: '#946d7c',
    primary: '#be123c',
    primaryHover: '#9f1239',
    primary2: '#e11d48',
    primarySoft: '#fcecef',
    primarySoftStrong: '#f8d3dc',
    primaryBorder: '#edaab9',
    secondary: '#4338ca',
    secondarySoft: '#eeedfc',
    tabbarBg: '#f0e4e8',
    heroFrom: '#ffffff',
    heroVia: '#fdf6f8',
    heroTo: '#f7ecef',
    scrollThumb: '#d4bac2',
    scrollHover: '#ba95a1',
    gridColor: 'rgba(190,18,60,0.05)',
  }),
  makeLightTheme({
    id: 'amber-apothecary',
    name: 'Amber Apothecary',
    subtitle: 'Warm parchment cream & heritage bronze gold',
    canvas: '#f8f5ec',
    sidebarBg: '#fcfaf4',
    surfaceAlt: '#f9f6ee',
    surfaceHover: '#f1ebdc',
    border: '#e4dcc7',
    borderStrong: '#cfc3a7',
    text: '#2a200d',
    textMuted: '#695838',
    textSubtle: '#8d7b5a',
    primary: '#a16207',
    primaryHover: '#854d0e',
    primary2: '#b45309',
    primarySoft: '#fbf3e1',
    primarySoftStrong: '#f5e2ba',
    primaryBorder: '#e5c685',
    secondary: '#15803d',
    secondarySoft: '#e8f5ec',
    tabbarBg: '#ede7d7',
    heroFrom: '#ffffff',
    heroVia: '#fcf9f0',
    heroTo: '#f6efe0',
    scrollThumb: '#cfc3a7',
    scrollHover: '#b3a37e',
    gridColor: 'rgba(161,98,7,0.055)',
  }),
  makeLightTheme({
    id: 'mint-crisp',
    name: 'Mint Crisp',
    subtitle: 'Fresh botanical mint & ultra-bright daylight',
    canvas: '#eef8f4',
    sidebarBg: '#f6fcf9',
    surfaceAlt: '#f0faf5',
    surfaceHover: '#e2f4ec',
    border: '#cfe8dc',
    borderStrong: '#b2d7c6',
    text: '#08271b',
    textMuted: '#3e6a59',
    textSubtle: '#628d7c',
    primary: '#047857',
    primaryHover: '#065f46',
    primary2: '#0d9488',
    primarySoft: '#e4f7ef',
    primarySoftStrong: '#c5eedc',
    primaryBorder: '#93dbbc',
    secondary: '#0369a1',
    secondarySoft: '#e6f3fa',
    tabbarBg: '#dff0e8',
    heroFrom: '#ffffff',
    heroVia: '#f2fcf7',
    heroTo: '#e6f6ef',
    scrollThumb: '#aed3c2',
    scrollHover: '#84b79f',
    gridColor: 'rgba(4,120,87,0.055)',
  }),
  makeLightTheme({
    id: 'sky-breeze',
    name: 'Sky Breeze',
    subtitle: 'Clear cerulean blue & breezy cloud backdrop',
    canvas: '#f0f6fa',
    sidebarBg: '#f7fbfe',
    surfaceAlt: '#f2f8fc',
    surfaceHover: '#e5f0f8',
    border: '#d3e3ee',
    borderStrong: '#b6cfdf',
    text: '#0b2234',
    textMuted: '#436278',
    textSubtle: '#68869b',
    primary: '#0369a1',
    primaryHover: '#075985',
    primary2: '#0284c7',
    primarySoft: '#e5f3fb',
    primarySoftStrong: '#c9e5f6',
    primaryBorder: '#97cceb',
    secondary: '#0f766e',
    secondarySoft: '#e6f5f4',
    tabbarBg: '#e2edf5',
    heroFrom: '#ffffff',
    heroVia: '#f3f9fd',
    heroTo: '#e8f3fa',
    scrollThumb: '#b2ccdd',
    scrollHover: '#89adc4',
    gridColor: 'rgba(3,105,161,0.055)',
  }),
  makeLightTheme({
    id: 'lavender-studio',
    name: 'Lavender Studio',
    subtitle: 'Modern violet studio & soft mist surfaces',
    canvas: '#f5f2fa',
    sidebarBg: '#faf8fd',
    surfaceAlt: '#f6f3fb',
    surfaceHover: '#ede7f6',
    border: '#dfd6ec',
    borderStrong: '#cabcdc',
    text: '#221336',
    textMuted: '#5b4875',
    textSubtle: '#806d99',
    primary: '#6d28d9',
    primaryHover: '#5b21b6',
    primary2: '#7c3aed',
    primarySoft: '#f2ebfe',
    primarySoftStrong: '#e3d4fc',
    primaryBorder: '#c6aaf7',
    secondary: '#0891b2',
    secondarySoft: '#e6f5f8',
    tabbarBg: '#eae4f3',
    heroFrom: '#ffffff',
    heroVia: '#f8f5fd',
    heroTo: '#f1ebfa',
    scrollThumb: '#c6b7da',
    scrollHover: '#a490c1',
    gridColor: 'rgba(109,40,217,0.05)',
  }),
  makeLightTheme({
    id: 'sage-botanical',
    name: 'Sage Botanical',
    subtitle: 'Natural olive sage & warm stone calm',
    canvas: '#f3f6ef',
    sidebarBg: '#f9fbf6',
    surfaceAlt: '#f4f7f0',
    surfaceHover: '#e8eee0',
    border: '#d8e0cd',
    borderStrong: '#c0ccb0',
    text: '#1c2612',
    textMuted: '#526142',
    textSubtle: '#768566',
    primary: '#3f6212',
    primaryHover: '#365314',
    primary2: '#4d7c0f',
    primarySoft: '#eef4e4',
    primarySoftStrong: '#dbe8c6',
    primaryBorder: '#b8d194',
    secondary: '#0f766e',
    secondarySoft: '#e7f4f3',
    tabbarBg: '#e6ece0',
    heroFrom: '#ffffff',
    heroVia: '#f6f9f1',
    heroTo: '#edf2e6',
    scrollThumb: '#becab0',
    scrollHover: '#9aaa86',
    gridColor: 'rgba(63,98,18,0.055)',
  }),
  makeLightTheme({
    id: 'pearl-monochrome',
    name: 'Pearl Monochrome',
    subtitle: 'Architectural graphite & gallery neutral white',
    canvas: '#f3f4f6',
    sidebarBg: '#fafafa',
    surfaceAlt: '#f5f6f7',
    surfaceHover: '#eaecef',
    border: '#dcdfe4',
    borderStrong: '#c3c8d0',
    text: '#111827',
    textMuted: '#4b5563',
    textSubtle: '#6b7280',
    primary: '#1f2937',
    primaryHover: '#111827',
    primary2: '#374151',
    primarySoft: '#eef0f3',
    primarySoftStrong: '#dcdfe5',
    primaryBorder: '#bcc2cc',
    secondary: '#0f766e',
    secondarySoft: '#e7f4f3',
    tabbarBg: '#e7e9ed',
    heroFrom: '#ffffff',
    heroVia: '#f7f8f9',
    heroTo: '#eff1f3',
    scrollThumb: '#c0c6cf',
    scrollHover: '#98a1ae',
    gridColor: 'rgba(17,24,39,0.05)',
  }),

  // ===================== 8 EXECUTIVE SPLIT THEMES =====================
  makeSplitTheme({
    id: 'midnight-emerald',
    name: 'Midnight Emerald',
    subtitle: 'Deep pine sidebar & crisp porcelain workspace',
    canvas: '#f2f6f5',
    surfaceAlt: '#f4f8f7',
    surfaceHover: '#eaf2f0',
    border: '#dbe4e1',
    borderStrong: '#c2d1cc',
    text: '#0d211b',
    textMuted: '#47615a',
    textSubtle: '#6c857e',
    primary: '#059669',
    primaryHover: '#047857',
    primary2: '#0f766e',
    primarySoft: '#e7f6f1',
    primarySoftStrong: '#cdece2',
    primaryBorder: '#9cd9c4',
    secondary: '#0284c7',
    secondarySoft: '#e5f3fa',
    sidebarBg: '#0c1f1a',
    sidebarFooterBg: '#091814',
    sidebarBorder: '#1a3830',
    sidebarText: '#edf6f3',
    sidebarMuted: '#99b8af',
    sidebarSubtle: '#6d9187',
    sidebarHover: 'rgba(255,255,255,0.07)',
    sidebarActiveBg: 'rgba(16,185,129,0.18)',
    sidebarActiveText: '#6ee7b7',
    sidebarTileBg: 'rgba(255,255,255,0.06)',
    sidebarTileText: '#a7c8be',
    sidebarTileActiveBg: 'rgba(16,185,129,0.22)',
    sidebarTileActiveText: '#6ee7b7',
    sidebarInputBg: '#122c25',
    sidebarInputBorder: '#21473c',
    sidebarCtaBg: '#10b981',
    sidebarCtaText: '#052e22',
    tabbarBg: '#0e251f',
    tabInactiveBg: 'rgba(255,255,255,0.06)',
    tabInactiveHover: 'rgba(255,255,255,0.12)',
    heroFrom: '#ffffff',
    heroVia: '#f4fbf8',
    heroTo: '#ebf5f2',
    scrollThumb: '#b9cdc6',
    scrollHover: '#90ada3',
    gridColor: 'rgba(5,150,105,0.055)',
  }),
  makeSplitTheme({
    id: 'navy-executive',
    name: 'Navy Executive',
    subtitle: 'Boardroom navy rail & sharp white workspace',
    canvas: '#f1f5f9',
    surfaceAlt: '#f4f7fb',
    surfaceHover: '#e8eef6',
    border: '#d8e1ec',
    borderStrong: '#bcc9da',
    text: '#0f172a',
    textMuted: '#475569',
    textSubtle: '#64748b',
    primary: '#2563eb',
    primaryHover: '#1d4ed8',
    primary2: '#0284c7',
    primarySoft: '#eaf1ff',
    primarySoftStrong: '#d4e3ff',
    primaryBorder: '#adc8fb',
    secondary: '#0f766e',
    secondarySoft: '#e6f5f3',
    sidebarBg: '#0f1d36',
    sidebarFooterBg: '#0b1629',
    sidebarBorder: '#1d3258',
    sidebarText: '#edf2fa',
    sidebarMuted: '#9ab0d4',
    sidebarSubtle: '#6e86b0',
    sidebarHover: 'rgba(255,255,255,0.07)',
    sidebarActiveBg: 'rgba(59,130,246,0.2)',
    sidebarActiveText: '#93c5fd',
    sidebarTileBg: 'rgba(255,255,255,0.06)',
    sidebarTileText: '#adc1e0',
    sidebarTileActiveBg: 'rgba(59,130,246,0.25)',
    sidebarTileActiveText: '#93c5fd',
    sidebarInputBg: '#16294a',
    sidebarInputBorder: '#26416f',
    sidebarCtaBg: '#3b82f6',
    sidebarCtaText: '#ffffff',
    tabbarBg: '#12223f',
    tabInactiveBg: 'rgba(255,255,255,0.06)',
    tabInactiveHover: 'rgba(255,255,255,0.12)',
    heroFrom: '#ffffff',
    heroVia: '#f5f8fd',
    heroTo: '#ecf2fa',
    scrollThumb: '#b9c6d8',
    scrollHover: '#92a5be',
    gridColor: 'rgba(37,99,235,0.055)',
  }),
  makeSplitTheme({
    id: 'charcoal-pro',
    name: 'Charcoal Pro',
    subtitle: 'Studio charcoal rail & electric teal accents',
    canvas: '#f4f4f5',
    surfaceAlt: '#f6f6f7',
    surfaceHover: '#ebebee',
    border: '#dedee2',
    borderStrong: '#c6c6cd',
    text: '#18181b',
    textMuted: '#52525b',
    textSubtle: '#71717a',
    primary: '#0d9488',
    primaryHover: '#0f766e',
    primary2: '#0891b2',
    primarySoft: '#e6f6f5',
    primarySoftStrong: '#ccebe8',
    primaryBorder: '#98d7d1',
    secondary: '#2563eb',
    secondarySoft: '#ebf1ff',
    sidebarBg: '#18181b',
    sidebarFooterBg: '#111114',
    sidebarBorder: '#2b2b31',
    sidebarText: '#f4f4f5',
    sidebarMuted: '#a1a1aa',
    sidebarSubtle: '#71717a',
    sidebarHover: 'rgba(255,255,255,0.07)',
    sidebarActiveBg: 'rgba(20,184,166,0.18)',
    sidebarActiveText: '#5eead4',
    sidebarTileBg: 'rgba(255,255,255,0.06)',
    sidebarTileText: '#b4b4bd',
    sidebarTileActiveBg: 'rgba(20,184,166,0.22)',
    sidebarTileActiveText: '#5eead4',
    sidebarInputBg: '#232328',
    sidebarInputBorder: '#34343b',
    sidebarCtaBg: '#14b8a6',
    sidebarCtaText: '#042f2c',
    tabbarBg: '#1c1c20',
    tabInactiveBg: 'rgba(255,255,255,0.06)',
    tabInactiveHover: 'rgba(255,255,255,0.12)',
    heroFrom: '#ffffff',
    heroVia: '#f7f8f8',
    heroTo: '#eef3f2',
    scrollThumb: '#c2c2c9',
    scrollHover: '#9a9aa4',
    gridColor: 'rgba(13,148,136,0.055)',
  }),
  makeSplitTheme({
    id: 'obsidian-blue',
    name: 'Obsidian Blue',
    subtitle: 'Midnight obsidian rail & vivid sky workspace',
    canvas: '#f1f6fa',
    surfaceAlt: '#f3f8fc',
    surfaceHover: '#e6f0f8',
    border: '#d6e3ee',
    borderStrong: '#b9cfe0',
    text: '#0c1f33',
    textMuted: '#455f78',
    textSubtle: '#68829a',
    primary: '#0284c7',
    primaryHover: '#0369a1',
    primary2: '#2563eb',
    primarySoft: '#e5f3fb',
    primarySoftStrong: '#c9e5f7',
    primaryBorder: '#93cbed',
    secondary: '#0f766e',
    secondarySoft: '#e6f5f4',
    sidebarBg: '#0b1426',
    sidebarFooterBg: '#070e1c',
    sidebarBorder: '#192a49',
    sidebarText: '#ecf3fc',
    sidebarMuted: '#92aad0',
    sidebarSubtle: '#6580aa',
    sidebarHover: 'rgba(255,255,255,0.07)',
    sidebarActiveBg: 'rgba(14,165,233,0.2)',
    sidebarActiveText: '#7dd3fc',
    sidebarTileBg: 'rgba(255,255,255,0.06)',
    sidebarTileText: '#a5bddf',
    sidebarTileActiveBg: 'rgba(14,165,233,0.25)',
    sidebarTileActiveText: '#7dd3fc',
    sidebarInputBg: '#12203b',
    sidebarInputBorder: '#213862',
    sidebarCtaBg: '#0ea5e9',
    sidebarCtaText: '#041f31',
    tabbarBg: '#0e1a30',
    tabInactiveBg: 'rgba(255,255,255,0.06)',
    tabInactiveHover: 'rgba(255,255,255,0.12)',
    heroFrom: '#ffffff',
    heroVia: '#f4f9fd',
    heroTo: '#e9f3fa',
    scrollThumb: '#b5cada',
    scrollHover: '#8da9c1',
    gridColor: 'rgba(2,132,199,0.055)',
  }),
  makeSplitTheme({
    id: 'deep-plum',
    name: 'Deep Plum',
    subtitle: 'Regal aubergine rail & soft pearl workspace',
    canvas: '#f6f4fa',
    surfaceAlt: '#f7f5fb',
    surfaceHover: '#eee9f6',
    border: '#dfd8ec',
    borderStrong: '#c9bddf',
    text: '#221333',
    textMuted: '#5b4872',
    textSubtle: '#806d97',
    primary: '#7c3aed',
    primaryHover: '#6d28d9',
    primary2: '#9333ea',
    primarySoft: '#f2ebfe',
    primarySoftStrong: '#e3d5fc',
    primaryBorder: '#c6aef7',
    secondary: '#0d9488',
    secondarySoft: '#e6f6f4',
    sidebarBg: '#231333',
    sidebarFooterBg: '#1a0d27',
    sidebarBorder: '#3a2252',
    sidebarText: '#f5effb',
    sidebarMuted: '#bfa8d6',
    sidebarSubtle: '#9178ad',
    sidebarHover: 'rgba(255,255,255,0.07)',
    sidebarActiveBg: 'rgba(167,139,250,0.2)',
    sidebarActiveText: '#ddd6fe',
    sidebarTileBg: 'rgba(255,255,255,0.06)',
    sidebarTileText: '#cdb8e2',
    sidebarTileActiveBg: 'rgba(167,139,250,0.25)',
    sidebarTileActiveText: '#ddd6fe',
    sidebarInputBg: '#301b45',
    sidebarInputBorder: '#492b66',
    sidebarCtaBg: '#8b5cf6',
    sidebarCtaText: '#ffffff',
    tabbarBg: '#28163a',
    tabInactiveBg: 'rgba(255,255,255,0.06)',
    tabInactiveHover: 'rgba(255,255,255,0.12)',
    heroFrom: '#ffffff',
    heroVia: '#f8f5fd',
    heroTo: '#f1ebfa',
    scrollThumb: '#c6b7da',
    scrollHover: '#a290bd',
    gridColor: 'rgba(124,58,237,0.05)',
  }),
  makeSplitTheme({
    id: 'espresso-gold',
    name: 'Espresso Gold',
    subtitle: 'Rich espresso rail & warm ivory ledger',
    canvas: '#f8f5f0',
    surfaceAlt: '#f9f6f1',
    surfaceHover: '#f1eae0',
    border: '#e3d9cc',
    borderStrong: '#cfc0ad',
    text: '#261a12',
    textMuted: '#655040',
    textSubtle: '#8c7462',
    primary: '#b45309',
    primaryHover: '#92400e',
    primary2: '#d97706',
    primarySoft: '#fbf1e4',
    primarySoftStrong: '#f5ddbf',
    primaryBorder: '#e8c18f',
    secondary: '#0f766e',
    secondarySoft: '#e7f4f2',
    sidebarBg: '#231914',
    sidebarFooterBg: '#19110d',
    sidebarBorder: '#3b2b22',
    sidebarText: '#f7f1ea',
    sidebarMuted: '#c8b29f',
    sidebarSubtle: '#998270',
    sidebarHover: 'rgba(255,255,255,0.07)',
    sidebarActiveBg: 'rgba(245,158,11,0.18)',
    sidebarActiveText: '#fcd34d',
    sidebarTileBg: 'rgba(255,255,255,0.06)',
    sidebarTileText: '#d4c1b0',
    sidebarTileActiveBg: 'rgba(245,158,11,0.22)',
    sidebarTileActiveText: '#fcd34d',
    sidebarInputBg: '#30221b',
    sidebarInputBorder: '#4b372c',
    sidebarCtaBg: '#d97706',
    sidebarCtaText: '#1c1108',
    tabbarBg: '#291d17',
    tabInactiveBg: 'rgba(255,255,255,0.06)',
    tabInactiveHover: 'rgba(255,255,255,0.12)',
    heroFrom: '#ffffff',
    heroVia: '#fbf7f1',
    heroTo: '#f4ece1',
    scrollThumb: '#cdbea9',
    scrollHover: '#b09d84',
    gridColor: 'rgba(180,83,9,0.05)',
  }),
  makeSplitTheme({
    id: 'steel-petrol',
    name: 'Steel Petrol',
    subtitle: 'Industrial petrol rail & crisp cyan canvas',
    canvas: '#f1f7f8',
    surfaceAlt: '#f3f8f9',
    surfaceHover: '#e6f1f3',
    border: '#d4e4e7',
    borderStrong: '#b6cfd4',
    text: '#0c242b',
    textMuted: '#42646e',
    textSubtle: '#668791',
    primary: '#0891b2',
    primaryHover: '#0e7490',
    primary2: '#0f766e',
    primarySoft: '#e5f5f8',
    primarySoftStrong: '#c8ebf1',
    primaryBorder: '#91d3df',
    secondary: '#1d4ed8',
    secondarySoft: '#ebf1ff',
    sidebarBg: '#0e252c',
    sidebarFooterBg: '#091b20',
    sidebarBorder: '#1b3e49',
    sidebarText: '#edf6f8',
    sidebarMuted: '#98bcc6',
    sidebarSubtle: '#6a909b',
    sidebarHover: 'rgba(255,255,255,0.07)',
    sidebarActiveBg: 'rgba(34,211,238,0.17)',
    sidebarActiveText: '#67e8f9',
    sidebarTileBg: 'rgba(255,255,255,0.06)',
    sidebarTileText: '#a8cad3',
    sidebarTileActiveBg: 'rgba(34,211,238,0.22)',
    sidebarTileActiveText: '#67e8f9',
    sidebarInputBg: '#15343d',
    sidebarInputBorder: '#24515e',
    sidebarCtaBg: '#06b6d4',
    sidebarCtaText: '#062027',
    tabbarBg: '#112c34',
    tabInactiveBg: 'rgba(255,255,255,0.06)',
    tabInactiveHover: 'rgba(255,255,255,0.12)',
    heroFrom: '#ffffff',
    heroVia: '#f4fafb',
    heroTo: '#e8f4f6',
    scrollThumb: '#b3ccd1',
    scrollHover: '#8aaeb5',
    gridColor: 'rgba(8,145,178,0.055)',
  }),
  makeSplitTheme({
    id: 'crimson-care',
    name: 'Crimson Care',
    subtitle: 'Deep burgundy rail & bright medical white',
    canvas: '#f9f4f5',
    surfaceAlt: '#faf5f6',
    surfaceHover: '#f2e8ea',
    border: '#e5d7da',
    borderStrong: '#d2bbc0',
    text: '#291218',
    textMuted: '#694750',
    textSubtle: '#8e6b74',
    primary: '#be123c',
    primaryHover: '#9f1239',
    primary2: '#e11d48',
    primarySoft: '#fcedf1',
    primarySoftStrong: '#f7d5de',
    primaryBorder: '#ecadb9',
    secondary: '#0f766e',
    secondarySoft: '#e7f4f3',
    sidebarBg: '#2a1118',
    sidebarFooterBg: '#1e0c11',
    sidebarBorder: '#461e29',
    sidebarText: '#f9eff1',
    sidebarMuted: '#cfa7b2',
    sidebarSubtle: '#a17783',
    sidebarHover: 'rgba(255,255,255,0.07)',
    sidebarActiveBg: 'rgba(251,113,133,0.18)',
    sidebarActiveText: '#fda4af',
    sidebarTileBg: 'rgba(255,255,255,0.06)',
    sidebarTileText: '#dcb9c2',
    sidebarTileActiveBg: 'rgba(251,113,133,0.23)',
    sidebarTileActiveText: '#fda4af',
    sidebarInputBg: '#391721',
    sidebarInputBorder: '#572533',
    sidebarCtaBg: '#e11d48',
    sidebarCtaText: '#ffffff',
    tabbarBg: '#31141c',
    tabInactiveBg: 'rgba(255,255,255,0.06)',
    tabInactiveHover: 'rgba(255,255,255,0.12)',
    heroFrom: '#ffffff',
    heroVia: '#fdf6f8',
    heroTo: '#f7ecef',
    scrollThumb: '#d1b9be',
    scrollHover: '#b4949c',
    gridColor: 'rgba(190,18,60,0.05)',
  }),
];

const THEME_MAP = new Map<AppThemeId, AppThemeDefinition>(APP_THEMES.map((t) => [t.id, t]));

export function getThemeById(id: string | null | undefined): AppThemeDefinition {
  if (id && THEME_MAP.has(id as AppThemeId)) {
    return THEME_MAP.get(id as AppThemeId)!;
  }
  return THEME_MAP.get(DEFAULT_APP_THEME_ID)!;
}

export function getStoredThemeId(): AppThemeId {
  try {
    const saved = localStorage.getItem(APP_THEME_STORAGE_KEY);
    if (saved && THEME_MAP.has(saved as AppThemeId)) {
      return saved as AppThemeId;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_APP_THEME_ID;
}

export function applyAppTheme(themeId: AppThemeId, persist = true): AppThemeDefinition {
  const theme = getThemeById(themeId);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.dataset.theme = theme.id;
    root.dataset.themeCategory = theme.category;
    const entries = Object.entries(theme.tokens) as Array<[keyof AppThemeTokens, string]>;
    for (const [k, v] of entries) {
      root.style.setProperty(k, v);
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme.metaColor);
    }
  }
  if (persist) {
    try {
      localStorage.setItem(APP_THEME_STORAGE_KEY, theme.id);
      localStorage.setItem(APP_THEME_VARS_STORAGE_KEY, JSON.stringify(theme.tokens));
    } catch {
      // ignore storage errors
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<AppThemeDefinition>(APP_THEME_CHANGE_EVENT, { detail: theme }));
  }
  return theme;
}

export function resetAppTheme(): AppThemeDefinition {
  return applyAppTheme(DEFAULT_APP_THEME_ID, true);
}

export function initAppTheme(): AppThemeDefinition {
  return applyAppTheme(getStoredThemeId(), false);
}
