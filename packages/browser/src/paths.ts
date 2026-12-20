import { resolve } from "node:path";

/** The launcher defines this constant when compiling the app bundle. */
export const packaged = process.env.MIRIN_METAL_PACKAGED === "1";
export const resources = resolve(process.execPath, "../../Resources");
export const assets = packaged ? resolve(resources, "assets") : resolve(import.meta.dir, "../assets");
