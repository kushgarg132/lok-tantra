import type { MetadataRoute } from "next";

/** Gives Android the home-screen icon (iPhones use apple-touch-icon.png). It still opens as a normal browser tab. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "LokTantra",
    short_name: "LokTantra",
    start_url: "/",
    display: "browser",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
