/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './app/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-bricolage)', 'system-ui', 'sans-serif'],
        display: ['var(--font-fraunces)', 'serif'],
      },
      colors: {
        coffee: {
          50: '#f8f7f1',
          100: '#eeece2',
          200: '#deded1',
          300: '#b6b9a9',
          400: '#899589',
          500: '#617168',
          600: '#456756',
          700: '#345949',
          800: '#224b3c',
          900: '#14382e',
        },
        accent: {
          warm: '#d4a574',
          cream: '#f5e6d3',
          espresso: '#2c1810',
        },
      },
      boxShadow: {
        'glow': '0 0 20px rgba(67, 48, 43, 0.15)',
        'glow-lg': '0 0 40px rgba(67, 48, 43, 0.2)',
      },
      animation: {
        'fade-in': 'fadeIn 0.5s ease-out',
        'slide-up': 'slideUp 0.4s ease-out',
        'scale-in': 'scaleIn 0.3s ease-out',
        'pulse-soft': 'pulseSoft 2s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
