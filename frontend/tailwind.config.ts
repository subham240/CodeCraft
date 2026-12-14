import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: ['class', '[data-theme="dark"]'],
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"IBM Plex Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['"Space Grotesk"', '"IBM Plex Sans"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        cc: {
          bg: 'var(--cc-bg-primary)',
          secondary: 'var(--cc-bg-secondary)',
          sidebar: 'var(--cc-sidebar-bg)',
          card: 'var(--cc-glass-bg)',
          elevated: 'var(--cc-bg-elevated)',
          glass: 'var(--cc-glass-bg)',
          'glass-secondary': 'var(--cc-glass-bg-secondary)',
          border: 'var(--cc-glass-border)',
          text: 'var(--cc-text-primary)',
          'text-secondary': 'var(--cc-text-secondary)',
          muted: 'var(--cc-text-muted)',
          orange: 'var(--cc-accent-orange)',
          terracotta: 'var(--cc-accent-terracotta)',
          'muted-terracotta': 'var(--cc-accent-terracotta-muted)',
          cyan: 'var(--cc-accent-cyan)',
          teal: 'var(--cc-accent-teal)',
          blue: 'var(--cc-accent-blue)',
          violet: 'var(--cc-accent-terracotta)',
          success: 'var(--cc-status-success)',
          warning: 'var(--cc-status-warning)',
          error: 'var(--cc-status-error)',
        },
      },
      borderRadius: {
        glass: '14px',
        'glass-sm': '10px',
      },
      boxShadow: {
        glass: 'var(--cc-glass-shadow)',
        'glow-orange': '0 0 28px rgba(255, 155, 53, 0.22)',
        'glow-blue': '0 0 20px rgba(213, 141, 112, 0.18)',
        'glow-cyan': '0 0 20px rgba(255, 155, 53, 0.18)',
        'glow-violet': '0 0 20px rgba(185, 135, 114, 0.18)',
      },
    },
  },
  plugins: [],
};

export default config;
