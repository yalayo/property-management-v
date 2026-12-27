import type { Config } from "tailwindcss";

export default {
  darkMode: ["class"],
  // Every glob after the first two is a *-ui Polylith component that owns
  // its own TSX source outside this project (see scripts/babel-all.cjs) —
  // without it, Tailwind silently purges any class used only in a moved file.
  content: [
    "./resources/public/index.html",
    "./ui/**/*.{js,jsx,ts,tsx}",
    "../../components/apartment-ui/tsx/**/*.{js,jsx,ts,tsx}",
    "../../components/cost-ui/tsx/**/*.{js,jsx,ts,tsx}",
    "../../components/tenant-ui/tsx/**/*.{js,jsx,ts,tsx}",
    "../../components/weg-ui/tsx/**/*.{js,jsx,ts,tsx}",
    "../../components/tax-ui/tsx/**/*.{js,jsx,ts,tsx}",
    "../../components/payment-ui/tsx/**/*.{js,jsx,ts,tsx}",
    "../../components/rent-ui/tsx/**/*.{js,jsx,ts,tsx}",
    "../../components/survey-ui/tsx/**/*.{js,jsx,ts,tsx}",
    "../../components/landing-ui/tsx/**/*.{js,jsx,ts,tsx}",
    "../../components/property-ui/tsx/**/*.{js,jsx,ts,tsx}",
    "../../components/accounting-ui/tsx/**/*.{js,jsx,ts,tsx}",
    "../../components/main-ui/tsx/**/*.{js,jsx,ts,tsx}",
  ],
  theme: {
    extend: {
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      colors: {
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        chart: {
          "1": "hsl(var(--chart-1))",
          "2": "hsl(var(--chart-2))",
          "3": "hsl(var(--chart-3))",
          "4": "hsl(var(--chart-4))",
          "5": "hsl(var(--chart-5))",
        },
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          "primary-foreground": "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))",
        },
      },
      keyframes: {
        "accordion-down": {
          from: {
            height: "0",
          },
          to: {
            height: "var(--radix-accordion-content-height)",
          },
        },
        "accordion-up": {
          from: {
            height: "var(--radix-accordion-content-height)",
          },
          to: {
            height: "0",
          },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
    },
  },
  plugins: [require("tailwindcss-animate"), require("@tailwindcss/typography")],
} satisfies Config;
