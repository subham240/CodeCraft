import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { settingsService } from '@/services';
import { useAuth } from '@/context/AuthContext';

export const ThemeToggle: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { theme, toggleTheme } = useTheme();
  const { isAuthenticated } = useAuth();

  const handleToggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    toggleTheme();
    if (isAuthenticated) {
      void settingsService.updateSettings({ theme: next }).catch(() => {});
    }
  };

  return (
    <button
      type="button"
      onClick={handleToggle}
      className="cc-glass-panel-secondary cc-glass-hover inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-cc-text"
      title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
      aria-label="Toggle theme"
    >
      {theme === 'dark' ? (
        <Sun className="w-4 h-4 text-amber-300" />
      ) : (
        <Moon className="w-4 h-4 text-cc-blue" />
      )}
      {!compact && <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>}
    </button>
  );
};
