/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,jsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Autonomous Ops orange. 500 is the signature accent; 700+ are for text on white (AA contrast).
        brand: {
          50: '#fff6ef',
          100: '#ffe4d1',
          200: '#ffc9a3',
          300: '#ffa46b',
          400: '#ff8636',
          500: '#ff6900',
          600: '#e85d00',
          700: '#c24e02',
          800: '#9a3e06',
          900: '#7c330a',
        },
        page: '#f0f0f0',
        peach: '#ffe9da',
        success: '#4d8c35',
      },
      fontFamily: {
        sans: ['var(--font-geist-sans)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-geist-mono)', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        // Warm, soft elevation from the Autonomous Ops cards.
        card: '0 1px 3px rgb(44 35 29 / 4%), 0 8px 24px rgb(44 35 29 / 7%)',
        lift: '0 2px 6px rgb(44 35 29 / 6%), 0 18px 40px rgb(44 35 29 / 11%)',
        glow: '0 6px 20px rgb(255 105 0 / 35%), 0 2px 6px rgb(255 105 0 / 25%)',
      },
      transitionTimingFunction: {
        out: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
    },
  },
  plugins: [],
};
