import { type Brand, BRAND_TOKENS } from "@upwilling/design-system";
import sharp from "sharp";

/**
 * Illustrations of the sample content, drawn by this file: nothing to license, no person, no logo. They hold no
 * text: the container that runs this has no font. Colors come from the design system's tokens.
 */
function paletteOf(brand: Brand, palette: "primary" | "accent" | "neutral") {
  const { steps } = BRAND_TOKENS[brand].palettes[palette];
  return (step: number): string => {
    const color = steps[String(step)];
    if (color === undefined) {
      throw new Error(`The ${palette} palette has no step ${step}.`);
    }
    return color;
  };
}

function mainColors(brand: Brand) {
  const step = paletteOf(brand, "primary");
  return { pale: step(50), soft: step(200), mid: step(400), main: step(600), dark: step(900) };
}
type Palette = ReturnType<typeof mainColors>;

const GREEN = mainColors("upwilling");
const BLUE = mainColors("careerboost");
const accent = paletteOf("upwilling", "accent");
const ORANGE = { pale: accent(100), soft: accent(300), main: accent(400) };
const neutral = paletteOf("upwilling", "neutral");
const INK = neutral(950);
const GREY = { pale: neutral(100), soft: neutral(200), mid: neutral(400) };
const WHITE = BRAND_TOKENS.upwilling.colors.surface;

type Shape = string;

const box = (
  x: number,
  y: number,
  width: number,
  height: number,
  fill: string,
  radius = 0,
  extra = "",
): Shape =>
  `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" fill="${fill}" ${extra}/>`;
const disc = (x: number, y: number, radius: number, fill: string, extra = ""): Shape =>
  `<circle cx="${x}" cy="${y}" r="${radius}" fill="${fill}" ${extra}/>`;
const shape = (d: string, fill: string): Shape => `<path d="${d}" fill="${fill}"/>`;
const line = (d: string, color: string, width: number): Shape =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const range = (count: number): number[] => Array.from({ length: count }, (_, index) => index);

const check = (x: number, y: number, size: number, color: string): Shape =>
  line(
    `M${x - size} ${y} L${x - size / 4} ${y + size * 0.7} L${x + size} ${y - size * 0.7}`,
    color,
    size / 2.2,
  );

/** The two soft discs behind every scene. */
const backdrop = (palette: Palette, width: number, height: number): Shape[] => [
  box(0, 0, width, height, palette.pale),
  disc(width * 0.84, height * 0.16, height * 0.34, palette.soft, 'opacity="0.55"'),
  disc(width * 0.1, height * 0.92, height * 0.3, ORANGE.pale),
];

/** A window whose lines stand for text. */
function screen(x: number, y: number, width: number, height: number, lines: string[]): Shape[] {
  const step = (height - 90) / lines.length;
  return [
    box(x + 10, y + 14, width, height, GREY.soft, 22),
    box(x, y, width, height, INK, 22),
    ...[ORANGE.main, GREY.mid, GREY.mid].map((color, index) =>
      disc(x + 34 + index * 28, y + 32, 8, color),
    ),
    ...lines.map((color, index) => {
      const indent = [0, 40, 40, 80, 40, 0][index % 6] ?? 0;
      const length = [0.55, 0.62, 0.38, 0.5, 0.7, 0.3][index % 6] ?? 0.5;
      return box(x + 34 + indent, y + 72 + index * step, (width - 110) * length, 16, color, 8);
    }),
  ];
}

/** A chip with its pins. */
function chip(x: number, y: number, size: number, fill: string, core: string): Shape[] {
  const pins = range(5).flatMap((index) => {
    const at = size * (0.16 + index * 0.17) - 6;
    return [
      box(x + at, y - 18, 12, size + 36, GREY.mid, 4),
      box(x - 18, y + at, size + 36, 12, GREY.mid, 4),
    ];
  });
  return [
    ...pins,
    box(x, y, size, size, fill, 14),
    box(x + size * 0.28, y + size * 0.28, size * 0.44, size * 0.44, core, 8),
  ];
}

function board(x: number, y: number, width: number, height: number, palette: Palette): Shape[] {
  const middle = { x: x + width / 2, y: y + height / 2 };
  const size = height * 0.36;
  const traces = [-0.32, -0.12, 0.12, 0.32].flatMap((offset, index) => {
    const level = middle.y + offset * height;
    const near = middle.y + offset * size;
    const reach = 40 + (index % 2) * 40;
    return [
      line(
        `M${middle.x - size / 2 - 18} ${near} H${middle.x - size / 2 - reach} L${middle.x - size / 2 - reach - 30} ${level} H${x + 46}`,
        palette.mid,
        7,
      ),
      line(
        `M${middle.x + size / 2 + 18} ${near} H${middle.x + size / 2 + reach} L${middle.x + size / 2 + reach + 30} ${level} H${x + width - 46}`,
        palette.mid,
        7,
      ),
      disc(x + 46, level, 12, ORANGE.soft),
      disc(x + width - 46, level, 12, ORANGE.soft),
    ];
  });
  return [
    box(x + 10, y + 14, width, height, GREY.soft, 26),
    box(x, y, width, height, palette.main, 26),
    ...traces,
    ...chip(middle.x - size / 2, middle.y - size / 2, size, INK, palette.mid),
  ];
}

const card = (x: number, y: number, width: number, height: number, inside: Shape[]): Shape[] => [
  box(x + 8, y + 10, width, height, GREY.soft, 18),
  box(x, y, width, height, WHITE, 18),
  ...inside,
];

/** Hills in front of a rising sun, and a path that climbs to a flag. For a 1200 x 900 scene. */
const sunrise = (palette: Palette): Shape[] => [
  disc(420, 400, 235, ORANGE.soft, 'opacity="0.35"'),
  disc(420, 400, 170, ORANGE.main),
  shape("M0 560 Q180 420 400 540 T820 520 T1200 470 V900 H0 Z", palette.mid),
  shape("M0 760 Q420 760 640 520 Q770 390 900 520 Q1040 660 1200 690 V900 H0 Z", GREEN.main),
  shape(
    "M210 900 Q560 850 640 740 Q690 660 760 600 Q775 520 770 455 Q800 540 790 610 Q760 690 730 760 Q690 860 480 900 Z",
    WHITE,
  ),
  line("M770 455 V270", palette.dark, 10),
  shape("M770 270 h130 l-34 38 l34 38 h-130 Z", palette.main),
];

type Scene = { width: number; height: number; shapes: () => Shape[] };

const WIDE = { width: 1200, height: 630 } as const;
const HERO = { width: 1200, height: 900 } as const;

const wide = (palette: Palette, shapes: () => Shape[]): Scene => ({
  ...WIDE,
  shapes: () => [...backdrop(palette, WIDE.width, WIDE.height), ...shapes()],
});

const CODE_LINES = [GREEN.mid, WHITE, ORANGE.soft, GREY.mid, WHITE, GREEN.mid];

const SCENES = {
  "academie-accueil": {
    ...HERO,
    shapes: () => [
      ...backdrop(GREEN, HERO.width, HERO.height),
      ...screen(110, 110, 700, 430, CODE_LINES),
      ...board(480, 430, 600, 360, GREEN),
      ...card(850, 190, 230, 150, [
        disc(905, 265, 30, GREEN.soft),
        check(905, 265, 15, GREEN.main),
        box(955, 238, 95, 14, GREY.mid, 7),
        box(955, 270, 70, 14, GREY.soft, 7),
      ]),
    ],
  },
  "academie-carte": wide(GREEN, () => board(250, 110, 700, 410, GREEN)),
  "academie-couches": wide(GREEN, () =>
    range(4).flatMap((index) => {
      const y = 415 - index * 88;
      const fill = [GREEN.dark, GREEN.main, GREEN.mid, ORANGE.main][index] ?? GREEN.main;
      return [
        shape(`M600 ${y - 85} L900 ${y} L600 ${y + 85} L300 ${y} Z`, fill),
        shape(`M300 ${y} L600 ${y + 85} V${y + 118} L300 ${y + 33} Z`, INK),
        shape(`M900 ${y} L600 ${y + 85} V${y + 118} L900 ${y + 33} Z`, GREEN.dark),
      ];
    }),
  ),
  "academie-temps-reel": wide(GREEN, () => [
    ...card(170, 105, 860, 420, []),
    ...range(3).flatMap((row) => {
      const y = 175 + row * 105;
      const color = [ORANGE.main, GREEN.main, GREEN.mid][row] ?? GREEN.main;
      const tasks = [
        [280, 90, 520, 90, 760, 90],
        [390, 110, 630, 110, 870, 90],
        [310, 0, 450, 0, 740, 0],
      ][row] ?? [280, 90];
      return [
        disc(225, y + 25, 18, color),
        box(270, y + 58, 710, 4, GREY.pale, 2),
        ...(row === 2
          ? [
              box(500, y, 20, 50, color, 6),
              box(740, y, 20, 50, color, 6),
              box(960, y, 20, 50, color, 6),
            ]
          : range(3).map((index) =>
              box(tasks[index * 2] ?? 280, y, tasks[index * 2 + 1] ?? 90, 50, color, 10),
            )),
      ];
    }),
    line("M280 485 H960 M940 470 L962 485 L940 500", GREY.mid, 6),
  ]),
  "academie-cours": wide(GREEN, () => [
    ...screen(140, 110, 560, 390, CODE_LINES),
    ...card(640, 170, 420, 350, [
      ...range(4).flatMap((index) => {
        const y = 230 + index * 72;
        const isDone = index < 3;
        return [
          disc(700, y, 24, isDone ? GREEN.soft : GREY.pale),
          ...(isDone ? [check(700, y, 12, GREEN.main)] : []),
          box(745, y - 18, 240 - index * 25, 14, GREY.mid, 7),
          box(745, y + 6, 160, 12, GREY.soft, 6),
        ];
      }),
    ]),
  ]),
  "association-accueil": {
    ...HERO,
    shapes: () => [...backdrop(BLUE, HERO.width, HERO.height), ...sunrise(BLUE)],
  },
  "association-echange": wide(BLUE, () => [
    shape(
      "M250 130 h400 a40 40 0 0 1 40 40 v150 a40 40 0 0 1 -40 40 h-250 l-80 75 v-75 h-70 a40 40 0 0 1 -40 -40 v-150 a40 40 0 0 1 40 -40 Z",
      BLUE.main,
    ),
    ...range(3).map((index) =>
      box(280, 190 + index * 45, [330, 270, 180][index] ?? 200, 18, WHITE, 9),
    ),
    shape(
      "M610 265 h340 a40 40 0 0 1 40 40 v130 a40 40 0 0 1 -40 40 h-60 v70 l-75 -70 h-205 a40 40 0 0 1 -40 -40 v-130 a40 40 0 0 1 40 -40 Z",
      ORANGE.main,
    ),
    ...range(3).map((index) => disc(700 + index * 80, 370, 20, WHITE)),
  ]),
  "association-agenda": wide(BLUE, () => [
    ...card(330, 110, 540, 420, [
      shape("M330 200 V128 a18 18 0 0 1 18 -18 H852 a18 18 0 0 1 18 18 V200 Z", BLUE.main),
      box(440, 80, 22, 64, BLUE.dark, 11),
      box(738, 80, 22, 64, BLUE.dark, 11),
      ...range(15).map((index) => {
        const isChosen = index === 7;
        return box(
          375 + (index % 5) * 94,
          235 + Math.floor(index / 5) * 94,
          72,
          72,
          isChosen ? ORANGE.main : BLUE.pale,
          12,
        );
      }),
      check(599, 365, 20, WHITE),
    ]),
  ]),
  "association-candidature": wide(BLUE, () => [
    ...card(260, 85, 360, 470, [
      disc(335, 165, 38, BLUE.soft),
      box(395, 140, 170, 18, BLUE.main, 9),
      box(395, 174, 120, 14, GREY.mid, 7),
      ...range(7).map((index) =>
        box(
          300,
          245 + index * 40,
          [280, 240, 265, 190, 280, 220, 150][index] ?? 200,
          14,
          GREY.soft,
          7,
        ),
      ),
    ]),
    ...card(560, 200, 380, 260, [
      ...range(3).flatMap((index) => {
        const y = 260 + index * 70;
        return [
          disc(615, y, 24, index === 2 ? ORANGE.pale : BLUE.soft),
          check(615, y, 12, index === 2 ? ORANGE.main : BLUE.main),
          box(660, y - 8, 220 - index * 30, 16, GREY.mid, 8),
        ];
      }),
    ]),
  ]),
  "association-entraide": wide(BLUE, () => {
    const points = [
      [600, 315],
      [380, 190],
      [820, 190],
      [330, 430],
      [870, 430],
      [600, 120],
      [600, 515],
    ] as const;
    const links = points.slice(1).map(([x, y]) => line(`M600 315 L${x} ${y}`, BLUE.mid, 8));
    const ring = line("M380 190 L600 120 L820 190 L870 430 L600 515 L330 430 Z", BLUE.soft, 8);
    return [
      ring,
      ...links,
      ...points.map(([x, y], index) =>
        disc(
          x,
          y,
          index === 0 ? 78 : 46,
          index === 0 ? ORANGE.main : ([BLUE.main, GREEN.main][index % 2] ?? BLUE.main),
        ),
      ),
      shape(
        "M600 362 C560 332 552 308 566 290 C578 275 594 280 600 294 C606 280 622 275 634 290 C648 308 640 332 600 362 Z",
        WHITE,
      ),
    ];
  }),
  // In the online course: the four stages of a start-up, counted by their dots.
  "cours-demarrage": {
    width: 1200,
    height: 400,
    shapes: () => [
      box(0, 0, 1200, 400, GREEN.pale),
      ...range(4).flatMap((index) => {
        const x = 60 + index * 285;
        const fill = [INK, GREEN.dark, GREEN.main, ORANGE.main][index] ?? GREEN.main;
        return [
          box(x, 110, 225, 180, fill, 20),
          ...range(index + 1).map((dot) =>
            disc(x + 112.5 + (dot - index / 2) * 42, 200, 14, WHITE),
          ),
          ...(index < 3
            ? [
                line(
                  `M${x + 236} 200 H${x + 272} M${x + 260} 186 L${x + 274} 200 L${x + 260} 214`,
                  INK,
                  6,
                ),
              ]
            : []),
        ];
      }),
    ],
  },
} satisfies Record<string, Scene>;

export type SampleImage = keyof typeof SCENES;
export const SAMPLE_IMAGES = Object.keys(SCENES) as SampleImage[];

/** The image as an upload for Payload: WebP, a few dozen kilobytes at most. */
export async function drawImage(
  name: SampleImage,
): Promise<{ data: Buffer; mimetype: string; name: string; size: number }> {
  const { width, height, shapes } = SCENES[name];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${shapes().join("")}</svg>`;
  const data = await sharp(Buffer.from(svg)).webp({ quality: 88 }).toBuffer();
  return { data, mimetype: "image/webp", name: `exemple-${name}.webp`, size: data.length };
}
