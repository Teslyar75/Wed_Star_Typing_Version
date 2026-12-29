/** Фотографии пустого вида «Опытного пилота» — из мира выбранного скина (experienced._core_wallpapers).
 *  Звездолёт — только космос и корабль, без растений и людей. Источники — public/xp_photos/ATTRIBUTION.md. */
const WORLDS = ["steampunk", "bathyscaphe", "scriptorium", "neon_city", "zen_garden", "old_england"];
export const PHOTOS = 6;

export function slidesFor(skin: string): string[] {
  if (!WORLDS.includes(skin)) return ["bridge", "bridge_2", "bridge_3", "bridge_4"].map((n) => `/alt_wallpapers/starship/${n}.jpg`);
  return Array.from({ length: PHOTOS }, (_, i) => `/xp_photos/${skin}/idle_${String(i + 1).padStart(2, "0")}.jpg`);
}
