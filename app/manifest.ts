import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "نظام إدارة الدهانات ومواد البناء",
    short_name: "ERP الدهانات",
    description: "نظام محاسبي ومخزني متكامل لشركات الدهانات ومواد البناء مع وحدة تلوين ذكية ودعم العمل دون اتصال",
    start_url: "/",
    display: "standalone",
    orientation: "any",
    dir: "rtl",
    lang: "ar",
    background_color: "#0f172a",
    theme_color: "#0f172a",
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
