import type { Config } from "tailwindcss";

export default {
  darkMode: ["class"],
  content: ["./pages/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}"],
  prefix: "",
  // hover: styles only on devices that can hover, so taps never leave them stuck
  future: { hoverOnlyWhenSupported: true },
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      // "transition-ui": the properties UI states actually change. Used instead
      // of transition-all so layout and focus outlines never animate.
      transitionProperty: {
        ui: "color, background-color, border-color, text-decoration-color, fill, stroke, box-shadow, transform, opacity",
      },
      fontFamily: {
        'display': ['Outfit', 'sans-serif'],
        'lux': ['"Cormorant Garamond"', 'Georgia', 'serif'],
      },
      colors: {
        // Dark luxury palette: warm black, ivory, one brass accent
        ink: { DEFAULT: "#0E0D0C", 2: "#161412", 3: "#1F1C19" },
        ivory: "#F2ECE2",
        stone: "#A39C91",
        brass: { DEFAULT: "#C6A15B", deep: "#A8843F" },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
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
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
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
        "fade-in": {
          "0%": {
            opacity: "0",
            transform: "translateY(10px)"
          },
          "100%": {
            opacity: "1",
            transform: "translateY(0)"
          }
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        "fade-in": "fade-in 0.3s ease-out",
      },
    },
  },
  /* eslint-disable @typescript-eslint/no-require-imports */
  plugins: [
    require("tailwindcss-animate"),
    require("@tailwindcss/typography"),
    // Two pages side by side: computers, and any phone held sideways. On an open iPhone Duo the split sits on the fold.
    ({ addVariant }) => {
      addVariant("two", "@media (min-width: 1024px), (min-width: 560px) and (orientation: landscape)");
      addVariant("one", "@media (max-width: 559.98px), (max-width: 1023.98px) and (orientation: portrait)");
      addVariant("book", "@media (min-width: 560px) and (max-width: 1023.98px) and (orientation: landscape)");
    },
  ],
  /* eslint-enable @typescript-eslint/no-require-imports */
} satisfies Config;
