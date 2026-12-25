import { Geist, Inter } from "next/font/google";
import localFont from "next/font/local";

export const thmanyahSans = localFont({
  src: [
    { path: "./thmanyah/thmanyahsans-Light.woff2", weight: "300", style: "normal" },
    { path: "./thmanyah/thmanyahsans-Regular.woff2", weight: "400", style: "normal" },
    { path: "./thmanyah/thmanyahsans-Medium.woff2", weight: "500", style: "normal" },
    { path: "./thmanyah/thmanyahsans-Bold.woff2", weight: "700", style: "normal" },
    { path: "./thmanyah/thmanyahsans-Black.woff2", weight: "900", style: "normal" },
  ],
  variable: "--font-thmanyah",
  display: "swap",
});

export const thmanyahSerifText = localFont({
  src: [
    { path: "./thmanyah/serif-text/thmanyahseriftext-Light.woff2", weight: "300", style: "normal" },
    { path: "./thmanyah/serif-text/thmanyahseriftext-Regular.woff2", weight: "400", style: "normal" },
    { path: "./thmanyah/serif-text/thmanyahseriftext-Medium.woff2", weight: "500", style: "normal" },
    { path: "./thmanyah/serif-text/thmanyahseriftext-Bold.woff2", weight: "700", style: "normal" },
    { path: "./thmanyah/serif-text/thmanyahseriftext-Black.woff2", weight: "900", style: "normal" },
  ],
  variable: "--font-thmanyah-serif",
  display: "swap",
});

export const thmanyahSerifDisplay = localFont({
  src: [
    { path: "./thmanyah/serif-display/thmanyahserifdisplay-Light.woff2", weight: "300", style: "normal" },
    { path: "./thmanyah/serif-display/thmanyahserifdisplay-Regular.woff2", weight: "400", style: "normal" },
    { path: "./thmanyah/serif-display/thmanyahserifdisplay-Medium.woff2", weight: "500", style: "normal" },
    { path: "./thmanyah/serif-display/thmanyahserifdisplay-Bold.woff2", weight: "700", style: "normal" },
    { path: "./thmanyah/serif-display/thmanyahserifdisplay-Black.woff2", weight: "900", style: "normal" },
  ],
  variable: "--font-thmanyah-display",
  display: "swap",
});

export const tajawal = localFont({
  src: [
    { path: "./tajawal/Tajawal-ExtraLight.ttf", weight: "200", style: "normal" },
    { path: "./tajawal/Tajawal-Light.ttf", weight: "300", style: "normal" },
    { path: "./tajawal/Tajawal-Regular.ttf", weight: "400", style: "normal" },
    { path: "./tajawal/Tajawal-Medium.ttf", weight: "500", style: "normal" },
    { path: "./tajawal/Tajawal-Bold.ttf", weight: "700", style: "normal" },
    { path: "./tajawal/Tajawal-ExtraBold.ttf", weight: "800", style: "normal" },
    { path: "./tajawal/Tajawal-Black.ttf", weight: "900", style: "normal" },
  ],
  variable: "--font-tajawal",
  display: "swap",
});

export const geist = Geist({
  subsets: ["latin"],
  variable: "--font-geist",
  display: "swap",
});

export const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const fontRegistry = {
  thmanyah: {
    label: "Thmanyah Sans (الافتراضي)",
    font: thmanyahSans,
  },
  thmanyahSerif: {
    label: "Thmanyah Serif Text",
    font: thmanyahSerifText,
  },
  thmanyahDisplay: {
    label: "Thmanyah Serif Display",
    font: thmanyahSerifDisplay,
  },
  geist: {
    label: "Geist (Latin)",
    font: geist,
  },
  tajawal: {
    label: "Tajawal (عربي)",
    font: tajawal,
  },
} as const;

export type FontKey = keyof typeof fontRegistry;

export const fontKeys = Object.keys(fontRegistry) as FontKey[];

export const fontVars = [...Object.values(fontRegistry).map(({ font }) => font.variable), inter.variable].join(" ");

export const fontOptions = fontKeys.map((key) => ({
  key,
  label: fontRegistry[key].label,
}));
