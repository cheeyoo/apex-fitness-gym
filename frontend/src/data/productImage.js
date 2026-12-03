import { productImages, resolveSiteImage } from "./images";

export function productImage(product) {
  const name = String(product?.name || product?.product_name || "")
    .trim()
    .toLowerCase();
  return resolveSiteImage(product?.image_url) || productImages[name] || null;
}
