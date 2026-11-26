// Mario-style 20x4 stage level definitions & persistence via Herdr `shared()`
// (so different roles/props like `stage` and `level_editor` share the same data).
// Tile legend:
//   '.' = air, '#' = brick, '?' = question block, 'P' = warp pipe,
//   'C' = coin, 'G' = goal flag, 'S' = cloud/torch

import { shared, setShared } from "herdr";

export const COLS = 20;
export const ROWS = 4;
const STORAGE_KEY = "nintendo8bit.levels.v1";

export const BIOMES = {
  overworld: {
    name: "草原 (1-1)",
    sky: "#224488",
    floor: "#703008",
    floorTop: "#30c848",
    accent: "#ffde59",
  },
  underground: {
    name: "地下 (1-2)",
    sky: "#0b0b1a",
    floor: "#1c2a50",
    floorTop: "#3cbcfc",
    accent: "#ffde59",
  },
  castle: {
    name: "城堡 (1-4)",
    sky: "#1c0b12",
    floor: "#3a3a4a",
    floorTop: "#e62429",
    accent: "#ff9020",
  },
  night: {
    name: "星空 (★)",
    sky: "#101024",
    floor: "#282048",
    floorTop: "#b84dff",
    accent: "#ffde59",
  },
};

export const TILES = [
  { ch: ".", name: "清空", short: "空" },
  { ch: "#", name: "紅磚塊", short: "磚", icon: "mods/nintendo-8bit/icons/tile-brick.svg" },
  { ch: "?", name: "問號磚", short: "?", icon: "mods/nintendo-8bit/icons/mario-question.svg" },
  { ch: "P", name: "綠水管", short: "管", icon: "mods/nintendo-8bit/icons/tile-pipe.svg" },
  { ch: "C", name: "金幣", short: "幣", icon: "mods/nintendo-8bit/icons/coin.svg" },
  { ch: "G", name: "終點旗", short: "旗", icon: "mods/nintendo-8bit/icons/tile-flag.svg" },
  { ch: "S", name: "雲朵", short: "雲", icon: "mods/nintendo-8bit/icons/tile-cloud.svg" },
];

export const PRESETS = {
  overworld: {
    name: "1-1 蘑菇王國",
    biome: "overworld",
    grid: [
      "..S.......S.....S...",
      "....#?#.....C.C.....",
      "....................",
      "..P....##.......P..G",
    ],
  },
  underground: {
    name: "1-2 地下水道",
    biome: "underground",
    grid: [
      "####################",
      "....C.C.C...#?#.....",
      "....................",
      "..P.......P.....#..G",
    ],
  },
  castle: {
    name: "1-4 庫巴城堡",
    biome: "castle",
    grid: [
      "....S..........S....",
      "......#?#..###......",
      "....................",
      ".#...#.....#...P...G",
    ],
  },
};

function normalizeGrid(grid) {
  const out = [];
  for (let r = 0; r < ROWS; r++) {
    const row = String(grid?.[r] ?? "").padEnd(COLS, ".").slice(0, COLS);
    out.push(row);
  }
  return out;
}

export function loadLevelsState() {
  try {
    const fromShared = shared(STORAGE_KEY);
    if (fromShared && typeof fromShared === "object") {
      return {
        defaultLevel: fromShared.defaultLevel ?? PRESETS.overworld,
        bySpace: fromShared.bySpace && typeof fromShared.bySpace === "object" ? fromShared.bySpace : {},
      };
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === "object") {
      return {
        defaultLevel: parsed.defaultLevel ?? PRESETS.overworld,
        bySpace: parsed.bySpace && typeof parsed.bySpace === "object" ? parsed.bySpace : {},
      };
    }
  } catch {
    // Ignore corrupt state data.
  }
  return { defaultLevel: PRESETS.overworld, bySpace: {} };
}

export function saveLevelsState(state) {
  setShared(STORAGE_KEY, state);
}

export function levelForSpace(space) {
  const st = loadLevelsState();
  const specific = space?.id ? st.bySpace[space.id] : null;
  const pick = specific ?? st.defaultLevel ?? PRESETS.overworld;
  return {
    name: pick.name || space?.name || "1-1 STAGE",
    biome: BIOMES[pick.biome] ? pick.biome : "overworld",
    grid: normalizeGrid(pick.grid),
    isCustomForSpace: Boolean(specific),
  };
}

export function setCell(grid, r, c, ch) {
  const norm = normalizeGrid(grid);
  const row = norm[r];
  norm[r] = row.slice(0, c) + ch + row.slice(c + 1);
  return norm;
}
