import React, { createContext, useContext, useEffect, useState } from 'react';
import { safeLocalStorage } from '../utils/safeStorage';

type Theme = 'dark' | 'light' | 'system';
export type BackdropMode = 'founders' | 'logo' | 'plain';

interface ThemeContextType {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  resolvedTheme: 'dark' | 'light';
  toggleTheme: () => void;
  backdropMode: BackdropMode;
  setBackdropMode: (mode: BackdropMode) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<Theme>(() => {
    const saved = safeLocalStorage.getItem('theme');
    if (saved === 'dark' || saved === 'light' || saved === 'system') return saved as Theme;
    return 'system';
  });

  const [backdropMode, setBackdropModeState] = useState<BackdropMode>(() => {
    const saved = safeLocalStorage.getItem('caruban_backdrop_mode_v2');
    if (saved === 'founders' || saved === 'logo' || saved === 'plain') return saved as BackdropMode;
    return 'founders';
  });

  const [resolvedTheme, setResolvedTheme] = useState<'dark' | 'light'>('light');

  useEffect(() => {
    const root = window.document.documentElement;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    
    const updateTheme = () => {
      let current: 'dark' | 'light';
      if (theme === 'system') {
        current = mediaQuery.matches ? 'dark' : 'light';
      } else {
        current = theme;
      }
      
      root.classList.remove('dark', 'light');
      root.classList.add(current);
      setResolvedTheme(current);
    };

    updateTheme();
    safeLocalStorage.setItem('theme', theme);

    if (theme === 'system') {
      mediaQuery.addEventListener('change', updateTheme);
      return () => mediaQuery.removeEventListener('change', updateTheme);
    }
  }, [theme]);

  const setBackdropMode = (mode: BackdropMode) => {
    setBackdropModeState(mode);
    safeLocalStorage.setItem('caruban_backdrop_mode_v2', mode);
  };

  const toggleTheme = () => {
    setThemeState(resolvedTheme === 'dark' ? 'light' : 'dark');
  };

  return (
    <ThemeContext.Provider
      value={{
        theme,
        setTheme: setThemeState,
        resolvedTheme,
        toggleTheme,
        backdropMode,
        setBackdropMode,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};
