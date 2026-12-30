import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Boguś – asystent e-commerce",
    short_name: "Boguś",
    lang: "pl",
    start_url: "/",
    display: "browser",
    background_color: "#fcf9f6",
    theme_color: "#ae4024",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
