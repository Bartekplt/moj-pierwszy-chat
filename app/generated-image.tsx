import type { GeneratedImage } from "../lib/images";
import { useId } from "react";

export default function GeneratedImageView({ image, id }: { image: GeneratedImage; id: string }) {
  const hint = useId();
  const extension = image.mediaType === "image/jpeg" ? "jpg" : image.mediaType === "image/webp" ? "webp" : "png";
  return <div className="image-result">
    <img className="generated-image" src={image.url} alt="Obraz wygenerowany na podstawie opisu" />
    <small className="model-caption" id={hint}>Pobierz grafikę przed opuszczeniem czatu. Historia zachowa tylko tekst.</small>
    <a className="download-image" aria-describedby={hint} href={image.url} download={`grafika-${id}.${extension}`}>Pobierz grafikę</a>
  </div>;
}
