const studioColors = names => Object.fromEntries(names.map(name => [
  name,
  `color-mix(in oklch, var(--studio-${name}) calc(<alpha-value> * 100%), transparent)`,
]));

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
        // Built through color-mix so opacity modifiers such as `bg-studio-success/60`
        // work: a bare var() color gives Tailwind 3 no channels to apply them to.
        studio: studioColors([
          'background',
          'foreground',
          'card',
          'card-foreground',
          'popover',
          'popover-foreground',
          'primary',
          'primary-foreground',
          'secondary',
          'secondary-foreground',
          'muted',
          'muted-foreground',
          'accent',
          'accent-foreground',
          'destructive',
          'border',
          'input',
          'ring',
          'highlight',
          'highlight-foreground',
          'success',
          'success-foreground',
          'sidebar',
          'sidebar-foreground',
          'sidebar-primary',
          'sidebar-primary-foreground',
          'sidebar-accent',
          'sidebar-accent-foreground',
          'sidebar-border',
          'sidebar-ring',
        ]),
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
