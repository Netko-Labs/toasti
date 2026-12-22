/** What the sidebar's glass is painted with: its flat tint, or a gradient and grain as pictures (`colour-images.ts`). */
import { Image, View } from "@mirinjs/metal";
import type { GlassLook } from "../glass.ts";
import { GRAIN_TILE, gradientImage, grainImage } from "./colour-images.ts";
import { GlassTint } from "./parts.tsx";

export interface PaintBox {
  width: number;
  height: number;
  /** Where the sidebar is in it: the gradient runs over the sidebar, and holds its last colours past it. */
  sidebar: { x: number; width: number };
}

export function GlassPaint({ look, box, radius = 0 }: { look: GlassLook; box: PaintBox; radius?: number }): React.ReactElement | null {
  const paint = look.paint;
  if (!paint || box.width <= 0 || box.height <= 0) return <GlassTint color={look.tint} radius={radius} />;
  const picture = paint.stops.length > 1 ? gradientImage({ stops: paint.stops, angle: paint.angle, width: box.width, height: box.height, box: box.sidebar }) : null;
  return (
    <>
      {picture ? (
        <View style={{ position: "absolute", top: 0, left: 0, width: box.width, height: box.height, overflow: "hidden" }}>
          <Image source={picture} resizeMode="cover" style={{ width: box.width, height: box.height, opacity: paint.opacity, borderRadius: radius }} />
        </View>
      ) : (
        <GlassTint color={look.tint} radius={radius} />
      )}
      {paint.grain > 0 ? <Grain strength={paint.grain / 100} box={box} inset={radius} /> : null}
    </>
  );
}

/** Tiles over the sidebar alone: past it only the gutter shows. `inset` keeps the square tiles inside round corners. */
function Grain({ strength, box, inset }: { strength: number; box: PaintBox; inset: number }): React.ReactElement | null {
  const tile = grainImage();
  if (tile === null) return null;
  const { x, width } = box.sidebar;
  const across = Math.ceil(width / GRAIN_TILE);
  const down = Math.ceil((box.height - 2 * inset) / GRAIN_TILE);
  return (
    <View style={{ position: "absolute", left: x, top: inset, width, height: Math.max(0, box.height - 2 * inset), overflow: "hidden" }}>
      {Array.from({ length: Math.max(0, across * down) }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a grid of the same tile
        <View key={i} style={{ position: "absolute", left: (i % across) * GRAIN_TILE, top: Math.floor(i / across) * GRAIN_TILE }}>
          <Image source={tile} style={{ width: GRAIN_TILE, height: GRAIN_TILE, opacity: strength }} />
        </View>
      ))}
    </View>
  );
}
