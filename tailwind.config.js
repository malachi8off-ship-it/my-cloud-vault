/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        vault: {
          950: '#07090e',
          900: '#0c1017',
          850: '#111722',
          800: '#17202f',
          700: '#233046',
          600: '#344563',
          500: '#4c638d',
          accent: '#3b82f6',
          accentHover: '#2563eb'
        }
      }
    },
  },
  plugins: [],
}
