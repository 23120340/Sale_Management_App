/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './src/renderer/index.html',
    './src/renderer/src/**/*.{js,ts,jsx,tsx}'
  ],
  theme: {
    extend: {
      // Cỡ chữ nhỏ nhất vẫn đọc được: xs ≈ 14px, sm ≈ 15–16px khi gốc 17px.
      fontSize: {
        xs: ['0.8125rem', { lineHeight: '1.25rem' }],
        sm: ['0.9rem', { lineHeight: '1.4rem' }]
      },
      fontFamily: {
        heading: ['"Vina Sans"', 'sans-serif'],
        sans: ['Montserrat', 'system-ui', 'sans-serif'],
        mono: ['Montserrat', 'system-ui', 'sans-serif']
      },
      colors: {
        ink: {
          950: '#070a16',
          900: '#0b1020',
          800: '#121a30',
          700: '#1b2540'
        },
        brand: {
          50: '#eef6ff',
          100: '#d9ecff',
          200: '#b0d9ff',
          300: '#7cc0ff',
          400: '#46a3ff',
          500: '#1f86ff',
          600: '#0a67e6',
          700: '#0a52b4'
        },
        accent: {
          300: '#99f6e4',
          400: '#5eead4',
          500: '#2dd4bf'
        }
      },
      boxShadow: {
        glass: '0 8px 32px rgba(8, 15, 40, 0.45)',
        glow: '0 0 24px rgba(31, 134, 255, 0.35)'
      },
      backdropBlur: {
        xs: '2px'
      },
      keyframes: {
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(12px) scale(0.99)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' }
        },
        'fade-in': {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' }
        }
      },
      animation: {
        'fade-up': 'fade-up 0.45s cubic-bezier(0.16, 1, 0.3, 1) both',
        'fade-in': 'fade-in 0.35s ease-in-out both'
      }
    }
  },
  plugins: []
}
