// Vite resolves these uploaded assets to the correct URLs in development and builds.
const uploads = import.meta.glob("../assets/home/*.png", {
  eager: true,
  query: "?url",
  import: "default",
});

const asset = (filename) => uploads[`../assets/home/${filename}`];

export const siteImages = {
  aboutHero: asset("Image Container.png"),
  facilities: ["Image 1.png", "Image 2.png", "Image 3.png"].map(asset),
  coaches: [
    "Rectangle.png",
    "Rectangle-1.png",
    "Rectangle-2.png",
    "Rectangle-3.png",
    "Rectangle-4.png",
    "Rectangle-5.png",
  ].map(asset),
  equipment: [
    "Rectangle-6.png",
    "Rectangle-7.png",
    "Rectangle-8.png",
    "Rectangle-9.png",
    "Rectangle-10.png",
    "Rectangle-11.png",
  ].map(asset),
  branch: asset("Rectangle-12.png"),
  signIn: asset("bodybuilders.png"),
};

export function coachImage(coach, index = 0) {
  const image = coach?.image_url || coach?.photo_url;
  if (image) return image;

  const id = Number(coach?.id);
  const assetIndex = Number.isSafeInteger(id) && id > 0
    ? id - 1
    : index;
  return siteImages.coaches[assetIndex] || "";
}

// Match fallback photos to equipment identity, never catalog order.
const equipmentImages = {
  "chest press machine": "/images/equipment/chest-press.png",
  "cable machine": "/images/equipment/cable-machine.png",
  "smith machine": asset("Rectangle-6.png"),
  "squat rack": asset("Rectangle-7.png"),
  "rowing machine": asset("Rectangle-8.png"),
  kettlebells: asset("Rectangle-9.png"),
  treadmill: asset("Rectangle-10.png"),
  "plyometric box": asset("Rectangle-11.png"),
  dumbbells: "/images/locations/apex-gym.png",
};

export function equipmentImage(equipment) {
  if (equipment?.image_url) return equipment.image_url;
  return equipmentImages[equipment?.name?.trim().toLowerCase()] || "";
}

export const productImages = {
  "apex whey protein": asset("Rectangle-13.png"),
  "apex shaker": asset("Rectangle-14.png"),
  "protein oats": asset("ChatGPT Image Nov 7, 2026, 01_05_45 PM-7.png"),
  "electrolyte drink": asset("Rectangle-16.png"),
  "protein bar": asset("Rectangle-17.png"),
  "starter bundle": asset("Rectangle-18.png"),
  "sting energy drink": asset("ChatGPT Image Nov 7, 2026, 01_05_22 PM-1.png"),
  "monster energy drink": asset("ChatGPT Image Nov 7, 2026, 01_05_27 PM-2.png"),
  "monster ultra strawberry dreams": asset(
    "ChatGPT Image Nov 7, 2026, 01_05_31 PM-3.png",
  ),
  "monster zero sugar": asset("ChatGPT Image Nov 7, 2026, 01_05_35 PM-4.png"),
  "monster ultra": asset("ChatGPT Image Nov 7, 2026, 01_05_38 PM-5.png"),
  "monster ultra watermelon": asset(
    "ChatGPT Image Nov 7, 2026, 01_05_42 PM-6.png",
  ),
};

const legacyPaths = {
  "/images/about/about-hero.jpg": siteImages.aboutHero,
  "/images/auth/sign-in-art.png": siteImages.signIn,
  "/images/products/whey-protein.png": productImages["apex whey protein"],
  "/images/products/shaker.png": productImages["apex shaker"],
  ...Object.fromEntries(
    Object.entries(productImages).map(([name, url]) => [
      `/images/products/${name.replaceAll(" ", "-")}.png`,
      url,
    ]),
  ),
  ...Object.fromEntries(
    siteImages.facilities.map((url, i) => [
      `/images/about/facility-${i + 1}.jpg`,
      url,
    ]),
  ),
  ...Object.fromEntries(
    siteImages.coaches.map((url, i) => [
      `/images/coaches/coach-${i + 1}.jpg`,
      url,
    ]),
  ),
  ...Object.fromEntries(
    siteImages.equipment.map((url, i) => [
      `/images/equipment/equipment-${i + 1}.jpg`,
      url,
    ]),
  ),
  ...Object.fromEntries(
    [1, 2, 3, 4].map((i) => [
      `/images/locations/branch-${i}.jpg`,
      siteImages.branch,
    ]),
  ),
};

export function resolveSiteImage(src) {
  return legacyPaths[src] || src;
}
