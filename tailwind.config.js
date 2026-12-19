/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          50: '#F4F6FA',
          100: '#E6EAF2',
          200: '#C7D0E0',
          300: '#9FAEC6',
          400: '#6B7FA0',
          500: '#405577',
          600: '#27395A',
          700: '#1A2942',
          800: '#111C30',
          900: '#0B1220',
          950: '#070D18',
        },
        teal: {
          50: '#EAFBF7',
          100: '#CFF7EE',
          200: '#A0EFE0',
          300: '#6CE2D0',
          400: '#2FCDBA',
          500: '#12B3A0',
          600: '#0E9184',
          700: '#0E7269',
          800: '#105C56',
          900: '#114C48',
        },
      },
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(15,23,42,0.04), 0 8px 24px -16px rgba(15,23,42,0.18)',
        pop: '0 24px 60px -20px rgba(7,13,24,0.35)',
      },
      keyframes: {
        'fade-in': {
          from: { opacity: '0', transform: 'translateY(4px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        'toast-in': {
          from: { opacity: '0', transform: 'translateY(12px) scale(0.98)' },
          to: { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
      },
      animation: {
        'fade-in': 'fade-in 0.22s ease-out both',
        'toast-in': 'toast-in 0.2s ease-out both',
      },
    },
  },
  plugins: [],
};
