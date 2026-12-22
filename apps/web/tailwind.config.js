/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#0B0D12',
        card: '#141821',
        alt: '#10141C',
        line: '#252B38',
        muted: '#8A93A3',
        subtle: '#6B7280',
        magenta: '#D946EF',
        purple: '#8B5CF6'
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'Segoe UI', 'sans-serif']
      }
    }
  },
  plugins: []
};
