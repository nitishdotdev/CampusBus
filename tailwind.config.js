/** @type {import('tailwindcss').Config} */
// Colors read from the campus tokens in src/index.css so the palette has one source.
const token = (name) => `rgb(var(--campus-${name}) / <alpha-value>)`;

export default {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      colors: {
        campus: {
          canvas: token('canvas'),
          surface: token('surface'),
          ink: token('ink'),
          border: token('border'),
          accent: token('accent'),
          'accent-hover': token('accent-hover'),
          focus: token('focus'),
          'on-accent': token('on-accent'),
        },
      },
    },
  },
  plugins: [],
};
