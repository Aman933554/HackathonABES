import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        background: "#080B14",
        surface: "#0E1322",
        "surface-elevated": "#131A2E",
        electric: {
          DEFAULT: "#3B82F6",
          500: "#3B82F6",
          600: "#2563EB",
          400: "#60A5FA",
        },
        violet: {
          DEFAULT: "#8B5CF6",
          500: "#8B5CF6",
          600: "#7C3AED",
          400: "#A78BFA",
        },
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      backgroundImage: {
        "vinxa-radial":
          "radial-gradient(ellipse 80% 50% at 50% -10%, rgba(59, 130, 246, 0.18), rgba(139, 92, 246, 0.08) 45%, transparent 75%)",
      },
    },
  },
  plugins: [],
};

export default config;
