import { cleanNoun, cleanShape, type ShapeParts } from "./companion/shapes/parts";
import { getProvider, type AIProvider } from "./ai/provider";

/**
 * Claude draws the companion a costume for anything that isn't one of his
 * built-in shapes ("turn into a giraffe"). The reply is plain parts as
 * JSON, checked and rebuilt by cleanShape, never used as markup.
 */
export const SHAPE_SYSTEM = `You design tiny costumes for a small app companion: a rounded square with two eyes.
Work in a 52 x 52 box: his body fills x 0..52, y 0..52; his eyes are near (19,24) and (33,24). Parts may reach up to 40 units outside the box.
Add the parts that make him read as the thing at 40 pixels: ears, tails, wings, roofs, wheels, horns, hats and the like. Keep it simple, bold and cute. Never cover the eyes. No text, no stars or sparkles.
Reply with JSON only:
{"back":[parts drawn behind him],"front":[parts drawn over him],"say":"a short sound he makes as one, or empty"}
Each part is one of:
{"t":"circle","cx":0,"cy":0,"r":0} {"t":"ellipse","cx":0,"cy":0,"rx":0,"ry":0,"rot":0} {"t":"rect","x":0,"y":0,"w":0,"h":0,"rx":0} {"t":"path","d":"M L Q C A Z commands with numbers only"} {"t":"poly","pts":[x1,y1,x2,y2,...]}
plus "fill" and optionally "stroke": "body" (his color), "you" (a second accent color), "ink" (near black), "light" (near white), "none" or a #rrggbb hex; "sw" stroke width; "op" opacity 0..1.
Use 3 to 12 parts in total.`;

export async function drawShape(name: string, options: { provider?: AIProvider } = {}): Promise<{ name: string; shape: ShapeParts | null }> {
  const noun = cleanNoun(name);
  if (!noun) return { name: "", shape: null };
  const provider = options.provider ?? (await getProvider());
  const reply = await provider.complete({
    kind: "shape",
    system: SHAPE_SYSTEM,
    user: `Turn him into "${noun}".`,
    images: [],
    effort: "low",
  });
  try {
    const text = reply.replace(/^```(json)?|```$/gm, "");
    return { name: noun, shape: cleanShape(JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1))) };
  } catch {
    return { name: noun, shape: null };
  }
}
