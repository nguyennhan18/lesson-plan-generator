/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        primary: '#141414',
        'on-primary': '#ffffff',
        ink: {
          DEFAULT: '#141414',
          soft: '#262626'
        },
        canvas: {
          DEFAULT: '#ffffff',
          soft: '#f3f3f3'
        },
        field: '#f0f0f0',
        hairline: {
          DEFAULT: '#e0e0e0',
          soft: '#f0f0f0'
        },
        accent: {
          DEFAULT: '#0066ff'
        },
        'text-muted': '#707070',
        'text-faint': '#adadad',
        // Preserve cyber mapping for any legacy classes while defaulting to monochrome
        cyber: {
          dark: '#ffffff',
          card: '#ffffff',
          border: '#e0e0e0',
          cyan: '#0066ff',
          indigo: '#141414',
          emerald: '#10b981',
          amber: '#f59e0b',
          rose: '#ef4444'
        },
        // "Studio" design tokens, namespaced so they never collide with the
        // tokens above. Components opt in with `bg-studio-primary`,
        // `rounded-studio-lg` and friends; the values live in styles/index.css.
        studio: {
          background: 'var(--studio-background)',
          foreground: 'var(--studio-foreground)',
          card: 'var(--studio-card)',
          'card-foreground': 'var(--studio-card-foreground)',
          popover: 'var(--studio-popover)',
          'popover-foreground': 'var(--studio-popover-foreground)',
          primary: 'var(--studio-primary)',
          'primary-foreground': 'var(--studio-primary-foreground)',
          secondary: 'var(--studio-secondary)',
          'secondary-foreground': 'var(--studio-secondary-foreground)',
          muted: 'var(--studio-muted)',
          'muted-foreground': 'var(--studio-muted-foreground)',
          accent: 'var(--studio-accent)',
          'accent-foreground': 'var(--studio-accent-foreground)',
          destructive: 'var(--studio-destructive)',
          border: 'var(--studio-border)',
          input: 'var(--studio-input)',
          ring: 'var(--studio-ring)',
          highlight: 'var(--studio-highlight)',
          'highlight-foreground': 'var(--studio-highlight-foreground)',
          success: 'var(--studio-success)',
          'success-foreground': 'var(--studio-success-foreground)',
          sidebar: 'var(--studio-sidebar)',
          'sidebar-foreground': 'var(--studio-sidebar-foreground)',
          'sidebar-primary': 'var(--studio-sidebar-primary)',
          'sidebar-primary-foreground': 'var(--studio-sidebar-primary-foreground)',
          'sidebar-accent': 'var(--studio-sidebar-accent)',
          'sidebar-accent-foreground': 'var(--studio-sidebar-accent-foreground)',
          'sidebar-border': 'var(--studio-sidebar-border)',
          'sidebar-ring': 'var(--studio-sidebar-ring)',
        }
      },
      borderRadius: {
        'sm': '16px',
        'md': '24px',
        'full': '9999px',
        'squircle': '30%',
        'studio-sm': 'var(--studio-radius-sm)',
        'studio-md': 'var(--studio-radius-md)',
        'studio-lg': 'var(--studio-radius-lg)',
        'studio-xl': 'var(--studio-radius-xl)',
        'studio-2xl': 'var(--studio-radius-2xl)',
        'studio-3xl': 'var(--studio-radius-3xl)',
        'studio-4xl': 'var(--studio-radius-4xl)',
      },
      fontFamily: {
        sans: ['Inter', 'Saans', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
        'studio-serif': ['Newsreader', 'ui-serif', 'Georgia', 'serif'],
      }
    },
  },
  plugins: [],
}
