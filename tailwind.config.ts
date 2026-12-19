import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eefaf3',
          100: '#d6f2e2',
          200: '#b0e5c8',
          300: '#7dd0a6',
          400: '#47b480',
          500: '#1f9661',
          600: '#0e6b47',
          700: '#0c563a',
          800: '#0b4530',
          900: '#093928',
        },
        accent: {
          50: '#fff5ed',
          100: '#ffe7d4',
          200: '#ffcba8',
          500: '#e8722c',
          600: '#d15a18',
          700: '#ae4414',
        },
        surface: {
          DEFAULT: '#faf9f6',
          card: '#ffffff',
          muted: '#f2efe9',
          border: '#e5e0d8',
        },
        ink: {
          DEFAULT: '#181d1a',
          muted: '#59635d',
          subtle: '#7c8680',
        },
      },
      fontFamily: {
        sans: ['var(--font-plus-jakarta)', 'system-ui', 'sans-serif'],
        display: ['var(--font-fraunces)', 'Georgia', 'serif'],
      },
      boxShadow: {
        card: '0 1px 3px rgba(24, 29, 26, 0.06), 0 1px 2px rgba(24, 29, 26, 0.04)',
        elevated: '0 8px 24px rgba(24, 29, 26, 0.08)',
      },
    },
  },
  plugins: [],
};

export default config;
