import type { Config } from 'tailwindcss'

const config: Config = {
  content: [
    './pages/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './app/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        // 配色方案
        primary: '#ff9990ff',
        'primary-light': '#FF8A80',
        secondary: '#F1C40F',
        success: '#4DB6AC',
        dark: '#00796B',
        // 蓝色元素
        blue: {
          50: '#EFF6FF',
          100: '#DBEAFE',
          200: '#BFDBFE',
          300: '#93C5FD',
          400: '#60A5FA',
          500: '#3B82F6',
          600: '#2563EB',
          700: '#1D4ED8',
          800: '#1E40AF',
          900: '#1E3A8A',
        },
        // 背景和文本颜色
        background: '#FFFFFF',
        foreground: '#111827',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      // 添加圆角设计
      borderRadius: {
        'xl': '1rem',
        '2xl': '1.5rem',
        '3xl': '2rem',
      },
      // 添加阴影效果
      boxShadow: {
        'lg': '0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05)',
        'xl': '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)',
        '2xl': '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
        'card': '0 4px 20px rgba(0, 0, 0, 0.08)',
      },
      // 添加动画
      animation: {
        'fade-in': 'fadeIn 0.6s ease-out',
        'typewriter': 'typewriter 2s steps(40, end) forwards',
        'blink': 'blink 1s infinite',
        'float': 'float 3s ease-in-out infinite',
        'pulse-glow': 'pulse-glow 2s ease-in-out infinite',
      },
      keyframes: {
        fadeIn: {
          'from': { opacity: '0', transform: 'translateY(10px)' },
          'to': { opacity: '1', transform: 'translateY(0)' },
        },
        typewriter: {
          'from': { width: '0' },
          'to': { width: '100%' },
        },
        blink: {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0' },
        },
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-10px)' },
        },
        'pulse-glow': {
          '0%, 100%': { boxShadow: '0 0 20px rgba(255, 111, 97, 0.3)' },
          '50%': { boxShadow: '0 0 40px rgba(255, 111, 97, 0.6)' },
        },
      },
      // 添加背景渐变
      backgroundImage: {
        'gradient-hero': 'linear-gradient(to bottom right, #EFF6FF, #FFFFFF, #FF6F61/10)',
        'gradient-subtle': 'linear-gradient(to bottom right, #FFFFFF, #DBEAFE/20, #FF6F61/5)',
      },
    },
  },
  plugins: [],
}

export default config