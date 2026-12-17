// Base palettes define structural colors (background, surface, text)
export const BasePalettes = {
  light: {
    background: '#FFFFFF',
    surface: '#FFFFFF',
    text: '#101321',
    textSecondary: '#5D6577',
    border: '#E2E8F0',
    inputBackground: '#F1F5F9',
    success: '#087C48',
    error: '#C93835',
  },
  dark: {
    background: '#0D0E14',
    surface: '#1B1C24',
    text: '#F8FAFC',
    textSecondary: '#94A3B8',
    border: '#334155',
    inputBackground: '#334155',
    success: '#81E8B5',
    error: '#FF8179',
  },
};

// Accent palettes define brand/theme colors (primary, secondary, accent)
export const AccentPalettes = {
  teal: { primary: '#007974', secondary: '#14B8A6', accent: '#C93835' },
  classic: {
    primary: '#4030B9',
    secondary: '#0891B2',
    accent: '#E11D48',
  },
  midnight: {
    primary: '#818CF8',
    secondary: '#C084FC',
    accent: '#F472B6',
  },
  sunset: {
    primary: '#F093FB',
    secondary: '#F5576C',
    accent: '#F97316',
  },
  forest: {
    primary: '#4ADE80',
    secondary: '#2DD4BF',
    accent: '#FACC15',
  },
  ruby: {
    primary: '#C93835',
    secondary: '#FF8179',
    accent: '#B91C1C',
  },
  ocean: {
    primary: '#06B6D4',
    secondary: '#22D3EE',
    accent: '#0891B2',
  },
  sunflower: {
    primary: '#EAB308',
    secondary: '#FDE047',
    accent: '#CA8A04',
  },
  emerald: {
    primary: '#087C48',
    secondary: '#81E8B5',
    accent: '#059669',
  },
  amethyst: {
    primary: '#8B5CF6',
    secondary: '#A78BFA',
    accent: '#7C3AED',
  },
  rose: {
    primary: '#F43F5E',
    secondary: '#FB7185',
    accent: '#E11D48',
  },
  amber: {
    primary: '#F59E0B',
    secondary: '#FBBF24',
    accent: '#D97706',
  },
  sapphire: {
    primary: '#3B82F6',
    secondary: '#60A5FA',
    accent: '#2563EB',
  },
  fuchsia: {
    primary: '#D946EF',
    secondary: '#E879F9',
    accent: '#C026D3',
  },
  slate: {
    primary: '#5D6577',
    secondary: '#94A3B8',
    accent: '#475569',
  }
};

export type AppearanceMode = 'light' | 'dark';
export type AccentName = keyof typeof AccentPalettes;

// Combined Theme type
export type ThemeColors = typeof BasePalettes.light & typeof AccentPalettes.classic;

/**
 * Gets the combined color palette for a given appearance and accent theme.
 */
export const getThemeColors = (appearance: AppearanceMode, accent: AccentName, tactile = false): ThemeColors => {
  const base = BasePalettes[appearance] || BasePalettes.light;
  const colors = AccentPalettes[accent] || AccentPalettes.classic;

  const dark = appearance === 'dark';
  const featured = {
    classic: ['#4030B9', '#A29AFF'], teal: ['#007974', '#6AE6D5'],
    sapphire: ['#165CCB', '#80B9FF'], amber: ['#AA490A', '#FFB35F'],
    rose: ['#BD2459', '#FF82A5'], amethyst: ['#7C30C1', '#CB9CFF'],
  };
  const pair = featured[accent as keyof typeof featured];
  const palette = tactile ? Skeuomorphic[appearance] : null;
  return {
    ...base, ...colors,
    background: palette?.background ?? base.background,
    surface: palette?.surface ?? base.surface,
    primary: pair ? pair[dark ? 1 : 0] : colors.primary,
    accent: base.error,
  };
};

// For backward compatibility during migration
export type ThemeName = 'light' | 'dark' | 'midnight' | 'sunset' | 'forest' | 'ruby' | 'ocean' | 'sunflower' | 'emerald' | 'amethyst' | 'rose' | 'amber' | 'sapphire' | 'fuchsia' | 'slate';
export const Themes: Record<ThemeName, ThemeColors> = {
  light: getThemeColors('light', 'classic'),
  dark: getThemeColors('dark', 'classic'),
  midnight: getThemeColors('dark', 'midnight'),
  sunset: getThemeColors('dark', 'sunset'),
  forest: getThemeColors('dark', 'forest'),
  ruby: getThemeColors('light', 'ruby'),
  ocean: getThemeColors('light', 'ocean'),
  sunflower: getThemeColors('light', 'sunflower'),
  emerald: getThemeColors('light', 'emerald'),
  amethyst: getThemeColors('light', 'amethyst'),
  rose: getThemeColors('light', 'rose'),
  amber: getThemeColors('light', 'amber'),
  sapphire: getThemeColors('light', 'sapphire'),
  fuchsia: getThemeColors('light', 'fuchsia'),
  slate: getThemeColors('light', 'slate'),
};

export const Colors = BasePalettes.light; // Base fallback
export const GlassTheme = {
  background: 'rgba(255, 255, 255, 0.1)',
  border: 'rgba(255, 255, 255, 0.1)',
};

/**
 * Skeuomorphic Design Tokens for depth and tactile feel.
 * Uses dual shadows (light and dark) to create a physical protrusion or recession.
 */
export const Skeuomorphic = {
  light: {
    background: '#E3ECF4',
    surface: '#F9F8F6',
    text: '#2E3A4A',
    textSecondary: '#6B7788',
    accent: '#4A6CF7',
    // Protrusion: Light shadow top-left, Dark shadow bottom-right
    outset: {
      light: {
        shadowColor: 'rgba(255, 255, 255, 0.9)',
        shadowOffset: { width: -3, height: -3 },
        shadowOpacity: 1,
        shadowRadius: 8,
        elevation: 5,
      },
      dark: {
        shadowColor: 'rgba(0, 0, 0, 0.15)',
        shadowOffset: { width: 4, height: 6 },
        shadowOpacity: 1,
        shadowRadius: 8,
      }
    },
    // Recession: Dark shadow top-left, Light shadow bottom-right (simulated inner shadow)
    inset: {
      dark: {
        shadowColor: 'rgba(0, 0, 0, 0.08)',
        shadowOffset: { width: -4, height: -4 },
        shadowOpacity: 1,
        shadowRadius: 8,
      },
      light: {
        shadowColor: 'rgba(255, 255, 255, 0.8)',
        shadowOffset: { width: 4, height: 4 },
        shadowOpacity: 1,
        shadowRadius: 8,
      }
    },
    bgGradient: ['#E1E6F0', '#E9EEF5'] as const,
    surfaceGradient: ['#F9F8F6', '#E6E5E5'] as const,
    bezel: '#D1D9E6',
    radii: {
      card: 24,
      button: 18,
      input: 16,
      fab: 28,
    }
  },
  dark: {
    background: '#1B1C20',
    surface: '#34373E',
    text: '#F8FAFC',
    textSecondary: '#94A3B8',
    accent: '#818CF8',
    outset: {
      light: {
        shadowColor: '#2A303C',
        shadowOffset: { width: -3, height: -3 },
        shadowOpacity: 0.7,
        shadowRadius: 8,
        elevation: 5,
      },
      dark: {
        shadowColor: '#0A0C10',
        shadowOffset: { width: 4, height: 6 },
        shadowOpacity: 1,
        shadowRadius: 8,
      }
    },
    inset: {
      dark: {
        shadowColor: '#0A0C10',
        shadowOffset: { width: -4, height: -4 },
        shadowOpacity: 0.8,
        shadowRadius: 6,
      },
      light: {
        shadowColor: '#2A303C',
        shadowOffset: { width: 4, height: 4 },
        shadowOpacity: 0.4,
        shadowRadius: 6,
      }
    },
    bgGradient: ['#202227', '#1B1C20'] as const,
    surfaceGradient: ['#34373E', '#202227'] as const,
    bezel: '#2D343F',
    radii: {
      card: 24,
      button: 18,
      input: 16,
      fab: 28,
    }
  }
};

