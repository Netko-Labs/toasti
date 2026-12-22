/**
 * The themes: a gradient for the sidebar by day and after dark, and the accent that goes with it.
 * A glass's `tint` names one by its id, so it follows light and dark as the ten colours do. Like
 * them, no yellow and no brown.
 */
export interface SidebarTheme {
  id: string;
  name: string;
  /** A palette accent's id (`palette.ts`). */
  accent: string;
  light: readonly string[];
  dark: readonly string[];
  angle: number;
  /** Percent. */
  grain: number;
}

export const THEMES: readonly SidebarTheme[] = [
  { id: "ink", name: "Ink", accent: "pepper", light: ["#FFFFFF", "#DFE0E4"], dark: ["#26272B", "#050506"], angle: 180, grain: 0 },
  { id: "mist", name: "Mist", accent: "crust", light: ["#EEF1FA", "#C3CCE6"], dark: ["#3A4260", "#12141F"], angle: 180, grain: 0 },
  { id: "lagoon", name: "Lagoon", accent: "sky", light: ["#C4F1FF", "#9CC7FF"], dark: ["#0064B8", "#05204F"], angle: 180, grain: 0 },
  { id: "aurora", name: "Aurora", accent: "peppermint", light: ["#B6F5DF", "#B9DCFF", "#DCC8FF"], dark: ["#00655C", "#1B3C94", "#47127F"], angle: 170, grain: 20 },
  { id: "meadow", name: "Meadow", accent: "basil", light: ["#D2F9D2", "#9FEBCB"], dark: ["#00703C", "#04302E"], angle: 180, grain: 0 },
  { id: "dusk", name: "Dusk", accent: "fig", light: ["#FFD0E4", "#D9CAFF", "#BFD9FF"], dark: ["#7A1068", "#3D1C8C", "#0D1C52"], angle: 170, grain: 20 },
  { id: "orchid", name: "Orchid", accent: "jam", light: ["#FFC2DC", "#F2BDFF"], dark: ["#C4005F", "#5D0E9C"], angle: 180, grain: 0 },
  { id: "ember", name: "Ember", accent: "marmalade", light: ["#FFD3CB", "#FFB3C4"], dark: ["#CB2600", "#7A0038"], angle: 180, grain: 20 },
  { id: "neon", name: "Neon", accent: "fig", light: ["#0055F0", "#8A14E8", "#D10062"], dark: ["#0049D6", "#7A10D0", "#C2005C"], angle: 165, grain: 0 },
  { id: "midnight", name: "Midnight", accent: "crust", light: ["#262A66", "#0C0D1E"], dark: ["#1B1E4B", "#040409"], angle: 180, grain: 0 },
];

export const themeOf = (tint: string): SidebarTheme | undefined => THEMES.find((theme) => theme.id === tint);
