

interface ThemeMetadata {
  id: string;
  name: string;
  description: string;
  author?: string;
  version: string;
  variant: 'light' | 'dark';
  tags: string[];
}

export type ThemeMode = 'system' | 'light' | 'dark';

interface ThemeColor {
  base: string;
  hover?: string;
  active?: string;
  foreground?: string;
  muted?: string;
}

interface SurfaceColors {
  background: string;
  foreground: string;
  muted: string;
  mutedForeground: string;
  elevated: string;
  elevatedForeground: string;
  overlay: string;
  subtle: string;
  edge?: string;
}

interface InteractiveColors {
  border: string;
  borderHover: string;
  borderFocus: string;
  selection: string;
  selectionForeground: string;
  focus: string;
  focusRing: string;
  cursor: string;
  hover: string;
  active: string;
}

interface StatusColors {
  error: string;
  errorForeground: string;
  errorBackground: string;
  errorBorder: string;

  warning: string;
  warningForeground: string;
  warningBackground: string;
  warningBorder: string;

  success: string;
  successForeground: string;
  successBackground: string;
  successBorder: string;

  info: string;
  infoForeground: string;
  infoBackground: string;
  infoBorder: string;
}

interface PullRequestColors {
  open: string;
  draft: string;
  blocked: string;
  merged: string;
  closed: string;
}

interface SyntaxBaseColors {
  background: string;
  foreground: string;
  comment: string;
  keyword: string;
  string: string;
  number: string;
  function: string;
  variable: string;
  type: string;
  operator: string;
}

interface SyntaxColors {
  base: SyntaxBaseColors;
  tokens?: Record<string, string>;
  highlights?: Record<string, string>;
}

export interface Theme {
  metadata: ThemeMetadata;

  colors: {

    primary: ThemeColor;
    surface: SurfaceColors;
    interactive: InteractiveColors;
    status: StatusColors;
    pr?: PullRequestColors;

    syntax: SyntaxColors;

    chat?: Record<string, string>;
    markdown?: Record<string, string>;
    tools?: {
      border?: string;
      icon?: string;
      title?: string;
      description?: string;
      edit?: Record<string, string>;
    };
  };

  config?: {
    fonts?: {
      sans?: string;
      mono?: string;
      heading?: string;
    };
    transitions?: {
      fast?: string;
      normal?: string;
      slow?: string;
    };
  };

  corners?: number;
  windowTint?: string;
  background?: ThemeBackground;
  parts?: ThemeParts;
  states?: ThemeStates;
  backgroundImageRevision?: string;
  fontFiles?: { ui?: string; code?: string };
  fontFileRevisions?: { ui?: string; code?: string };
}

export interface ThemeEdge {
  color: string;
  width?: number;
}

export interface ThemeShadow {
  color: string;
  x?: number;
  y?: number;
  blur?: number;
  spread?: number;
}

export interface ThemePattern {
  kind: 'grid' | 'dots';
  color: string;
  size?: number;
}

type ThemePosition = 'center' | 'top' | 'bottom' | 'left' | 'right' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export interface ThemeBackground {
  image?: string;
  fit?: 'cover' | 'contain' | 'tile';
  position?: ThemePosition;
  dim?: number;
  dimColor?: string;
  pattern?: ThemePattern;
}

export interface ThemeGradientStop {
  color: string;
  position?: number;
}

export type ThemeGradient =
  | { kind: 'linear'; angle?: number; stops: ThemeGradientStop[] }
  | { kind: 'radial'; geometry?: 'circle' | 'ellipse'; position?: ThemePosition; stops: ThemeGradientStop[] };

export interface ThemeRowLook {
  background?: string;
  foreground?: string;
}

export interface ThemeParts {
  chat?: { background?: string };
  contextPanel?: { background?: string };
  workStatus?: { background?: string };
  sidebar?: { gradient?: ThemeGradient };
  header?: { gradient?: ThemeGradient };
  userMessage?: {
    background?: string;
    foreground?: string;
    border?: ThemeEdge;
    accentEdge?: ThemeEdge;
    corners?: 'round' | 'square';
  };
  composer?: {
    background?: string;
    border?: ThemeEdge;
    shadow?: ThemeShadow;
    focusBorderColor?: string;
    focusShadow?: ThemeShadow;
  };
  sessionRow?: {
    selectedBackground?: string;
    selectedForeground?: string;
    selectedEdge?: ThemeEdge;
    busy?: ThemeRowLook;
    waiting?: ThemeRowLook;
    failed?: ThemeRowLook;
  };
}

export interface ThemeStateVariant {
  windowTint?: string;
  colors?: Theme['colors'];
  background?: Pick<ThemeBackground, 'dim' | 'dimColor' | 'pattern'>;
  parts?: ThemeParts;
}

export type ThemeActivity = 'busy' | 'waiting' | 'failed' | 'idle';
export type ThemeDaypart = 'morning' | 'day' | 'evening' | 'night';

export interface ThemeStates {
  daypart?: Partial<Record<ThemeDaypart, ThemeStateVariant>>;
  agent?: Record<string, ThemeStateVariant>;
  activity?: Partial<Record<ThemeActivity, ThemeStateVariant>>;
}
