/**
 * Flat illustrations of Hallmark's dishes and drinks, drawn on a 64 × 64 grid.
 * Shown until the kitchen takes a real photo. Plates are seen from above;
 * drinks stand upright. No brand logos: bottles only carry their usual colours.
 */
import type { MenuCategory } from "@hungerbytes/core";
import type { ReactNode } from "react";

/* ---- Shared pieces -------------------------------------------------------- */

function Plate({ children, bowl = false }: { children: ReactNode; bowl?: boolean }) {
  return (
    <>
      <ellipse cx="32" cy="35" rx="27" ry="25" fill="#E9DBC2" />
      <circle cx="32" cy="32" r="27" fill="#FFFFFF" stroke="#E6DCCB" strokeWidth="1.2" />
      <circle cx="32" cy="32" r={bowl ? 22 : 20} fill={bowl ? "#F4EEE3" : "#FBF8F2"} />
      {children}
    </>
  );
}

/** A mound of rice with grains, in any colour. */
function Rice({
  fill,
  grain,
  cx = 32,
  cy = 32,
  rx = 15,
  ry = 12,
}: {
  fill: string;
  grain: string;
  cx?: number;
  cy?: number;
  rx?: number;
  ry?: number;
}) {
  const grains = [
    [-8, -4],
    [-2, -7],
    [5, -5],
    [10, -1],
    [-11, 2],
    [-4, 1],
    [3, 0],
    [9, 5],
    [-7, 6],
    [0, 6],
    [5, 8],
    [-1, -2],
  ];
  return (
    <g>
      <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={fill} />
      {grains.map(([x, y], i) => (
        <ellipse
          key={i}
          cx={cx + x! * (rx / 15)}
          cy={cy + y! * (ry / 12)}
          rx="1.6"
          ry="0.8"
          transform={`rotate(${(i * 37) % 180} ${cx + x! * (rx / 15)} ${cy + y! * (ry / 12)})`}
          fill={grain}
        />
      ))}
    </g>
  );
}

const Dots = ({ points, fill, r = 1.3 }: { points: number[][]; fill: string; r?: number }) => (
  <>
    {points.map(([x, y], i) => (
      <circle key={i} cx={x} cy={y} r={r} fill={fill} />
    ))}
  </>
);

/** A whole grilled fish, head to the right. */
function Fish({
  x,
  y,
  scale = 1,
  fill = "#9A7B4F",
}: {
  x: number;
  y: number;
  scale?: number;
  fill?: string;
}) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <path d="M-12 0c4-6 14-7 20-2l4-3v10l-4-3c-6 5-16 4-20-2Z" fill={fill} />
      <path d="M-6-3v6M-2-4v8M2-4v8" stroke="#6F5534" strokeWidth="1" strokeLinecap="round" />
      <circle cx="-8.5" cy="-1" r="1" fill="#2B1D10" />
    </g>
  );
}

/** A bottle standing up, centred, with a cap and a label band. */
function Bottle({
  height,
  width,
  glass,
  liquid,
  cap,
  label,
  labelText,
  shine = "#FFFFFF",
}: {
  height: number;
  width: number;
  glass: string;
  liquid: string;
  cap: string;
  label: string;
  labelText?: string;
  shine?: string;
}) {
  const top = 60 - height;
  const left = 32 - width / 2;
  const neck = width * 0.42;
  return (
    <g>
      <ellipse cx="32" cy="60.5" rx={width / 2 + 3} ry="2" fill="#000" opacity="0.08" />
      {/* neck and shoulders */}
      <path
        d={`M${32 - neck / 2} ${top + 5} h${neck} v${height * 0.12} q${(width - neck) / 2} ${height * 0.08} ${(width - neck) / 2} ${height * 0.2} V58 q0 2 -2 2 H${left + 2} q-2 0 -2 -2 V${top + 5 + height * 0.32} q0 -${height * 0.12} ${(width - neck) / 2} -${height * 0.2} Z`}
        fill={glass}
      />
      <rect
        x={left + 1.5}
        y={top + 5 + height * 0.36}
        width={width - 3}
        height={height * 0.6 - 6}
        rx="2"
        fill={liquid}
      />
      <rect x={32 - neck / 2 - 0.5} y={top} width={neck + 1} height="5" rx="1.2" fill={cap} />
      <rect x={left} y={top + height * 0.52} width={width} height={height * 0.24} fill={label} />
      {labelText && (
        <rect
          x={left + width * 0.22}
          y={top + height * 0.6}
          width={width * 0.56}
          height="2.2"
          rx="1.1"
          fill={labelText}
        />
      )}
      <rect
        x={left + 2.2}
        y={top + 5 + height * 0.36}
        width="1.8"
        height={height * 0.5}
        rx="0.9"
        fill={shine}
        opacity="0.55"
      />
    </g>
  );
}

/* ---- Dishes ---------------------------------------------------------------- */

const ART: Record<string, () => ReactNode> = {
  paper_bag: () => <PaperBag />,
  plate: () => <TakeawayContainer />,
  jollof: () => (
    <Plate>
      <Rice fill="#D9541E" grain="#F08A4B" />
      <Dots
        points={[
          [24, 27],
          [37, 25],
          [41, 33],
          [27, 37],
        ]}
        fill="#3E8E41"
        r={1.6}
      />
      <path d="M44 38a5 5 0 0 1 5 5h-10a5 5 0 0 1 5-5Z" fill="#E8B23A" />
    </Plate>
  ),
  plain_rice: () => (
    <Plate>
      <Rice fill="#FFFFFF" grain="#E2D7C1" />
      <ellipse cx="32" cy="32" rx="15" ry="12" fill="none" stroke="#E7DECB" />
    </Plate>
  ),
  fried_rice: () => (
    <Plate>
      <Rice fill="#E8B84B" grain="#F6D98A" />
      <Dots
        points={[
          [23, 29],
          [33, 25],
          [40, 31],
          [29, 37],
          [37, 38],
        ]}
        fill="#3E8E41"
        r={1.5}
      />
      <Dots
        points={[
          [27, 31],
          [36, 29],
          [42, 36],
          [24, 36],
        ]}
        fill="#E2662A"
        r={1.5}
      />
    </Plate>
  ),
  fufu: () => (
    <Plate bowl>
      <circle cx="32" cy="32" r="20" fill="#C9502A" />
      <Dots
        points={[
          [18, 30],
          [45, 26],
          [44, 41],
          [22, 42],
        ]}
        fill="#E07A3C"
        r={2}
      />
      <ellipse cx="31" cy="31" rx="10" ry="9" fill="#F6EFDF" />
      <ellipse cx="28" cy="28" rx="4" ry="2.5" fill="#FFFFFF" opacity="0.8" />
      <path d="M41 39l5-2 2 4-5 2Z" fill="#7A3B1E" />
    </Plate>
  ),
  banku: () => (
    <Plate>
      <circle cx="24" cy="28" r="8" fill="#ECE4D2" />
      <circle cx="22" cy="26" r="2.6" fill="#FFFFFF" opacity="0.7" />
      <Fish x={34} y={39} scale={0.95} />
      <circle cx="42" cy="24" r="4.5" fill="#C0392B" />
      <circle cx="41" cy="23" r="1.4" fill="#E06A57" />
    </Plate>
  ),
  kenkey: () => (
    <Plate>
      <g transform="rotate(-18 25 30)">
        <rect x="15" y="22" width="20" height="15" rx="6" fill="#D6BE86" />
        <path d="M19 23v13M24 22v15M29 22v15" stroke="#B89A5D" strokeWidth="1.1" />
      </g>
      <Fish x={37} y={41} scale={0.8} fill="#B07A3A" />
      <circle cx="44" cy="25" r="4" fill="#C0392B" />
      <circle cx="36" cy="22" r="3.2" fill="#3A2216" />
    </Plate>
  ),
  redred: () => (
    <Plate>
      <path d="M14 33c0-9 8-15 17-14 6 1 7 6 4 10-3 5-3 11-9 12-7 1-12-2-12-8Z" fill="#9C3324" />
      <Dots
        points={[
          [19, 30],
          [23, 26],
          [27, 30],
          [22, 35],
          [28, 35],
          [31, 25],
          [17, 35],
        ]}
        fill="#6A1B12"
        r={1.6}
      />
      {[
        [40, 26, -20],
        [45, 33, 10],
        [38, 37, 35],
        [44, 42, -10],
      ].map(([x, y, a], i) => (
        <ellipse
          key={i}
          cx={x}
          cy={y}
          rx="5"
          ry="3"
          transform={`rotate(${a} ${x} ${y})`}
          fill="#F0A13A"
          stroke="#C9721C"
        />
      ))}
      <Dots
        points={[
          [30, 43],
          [33, 45],
          [27, 46],
          [35, 42],
          [31, 47],
        ]}
        fill="#EFE1B4"
        r={1.2}
      />
    </Plate>
  ),
  indomie: () => (
    <Plate bowl>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <path
          key={i}
          d={`M14 ${22 + i * 4}c3-3 5 3 8 0s5 3 8 0 5 3 8 0 5 3 8 0 5 3 6 0`}
          fill="none"
          stroke={i % 2 ? "#E2B04A" : "#EEC867"}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      ))}
      <circle cx="38" cy="28" r="5" fill="#FFFFFF" />
      <circle cx="38" cy="28" r="2.3" fill="#F2B705" />
      <Dots
        points={[
          [24, 26],
          [28, 38],
          [42, 38],
        ]}
        fill="#3E8E41"
        r={1.6}
      />
    </Plate>
  ),
  spaghetti: () => (
    <Plate>
      {[0, 1, 2, 3, 4].map((i) => (
        <path
          key={i}
          d={`M17 ${24 + i * 4}c4 -4 7 4 11 0s7 4 11 0 7 4 9 0`}
          fill="none"
          stroke="#E5A94D"
          strokeWidth="2"
          strokeLinecap="round"
        />
      ))}
      <Dots
        points={[
          [25, 28],
          [36, 32],
          [30, 38],
          [42, 26],
        ]}
        fill="#C8402A"
        r={2.2}
      />
      <Dots
        points={[
          [22, 34],
          [40, 36],
          [33, 25],
        ]}
        fill="#3E8E41"
        r={1.4}
      />
      <rect
        x="38"
        y="38"
        width="9"
        height="3"
        rx="1.5"
        fill="#B5543A"
        transform="rotate(-25 42 39)"
      />
    </Plate>
  ),
  chicken: () => (
    <Plate>
      <path d="M20 37c-4-9 3-18 12-18 9 0 15 7 13 14-2 8-10 11-17 10-3 0-6-2-8-6Z" fill="#A9561E" />
      <path
        d="M26 25c4-3 10-3 13 0"
        stroke="#C97A3A"
        strokeWidth="2.4"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M30 33c3 1 6 0 8-2"
        stroke="#8A4216"
        strokeWidth="1.4"
        strokeLinecap="round"
        fill="none"
      />
      <Dots
        points={[
          [44, 41],
          [46, 38],
          [42, 44],
        ]}
        fill="#3E8E41"
        r={1.5}
      />
    </Plate>
  ),
  sausage: () => (
    <Plate>
      {[
        [-14, 26],
        [10, 36],
      ].map(([a, y], i) => (
        <g key={i} transform={`rotate(${a} 32 ${y})`}>
          <rect x="17" y={y! - 4.5} width="30" height="9" rx="4.5" fill="#B5543A" />
          <rect x="20" y={y! - 3} width="24" height="2" rx="1" fill="#D27A5C" />
          <path
            d={`M24 ${y! + 1}l2 2M31 ${y! + 1}l2 2M38 ${y! + 1}l2 2`}
            stroke="#8A3A24"
            strokeWidth="1"
          />
        </g>
      ))}
    </Plate>
  ),
  egg: () => (
    <Plate>
      {[
        [25, 31, -15],
        [39, 33, 15],
      ].map(([x, y, a], i) => (
        <g key={i} transform={`rotate(${a} ${x} ${y})`}>
          <ellipse cx={x} cy={y} rx="7.5" ry="10" fill="#FFFFFF" stroke="#E7DECB" />
          <circle cx={x} cy={y! + 1} r="4.2" fill="#F2B705" />
        </g>
      ))}
    </Plate>
  ),
  fried_egg: () => (
    <Plate>
      <path
        d="M18 31c-1-7 6-12 12-11 4-3 11-1 13 4 5 2 6 9 2 13-1 6-9 8-14 6-6 2-13-1-13-7-1-1-1-3 0-5Z"
        fill="#FFFFFF"
        stroke="#E7DECB"
      />
      <circle cx="32" cy="31" r="6" fill="#F2A900" />
      <circle cx="30" cy="29" r="1.8" fill="#FFD45C" />
    </Plate>
  ),

  /* ---- Drinks ---- */
  water_small: () => (
    <Bottle
      height={42}
      width={19}
      glass="#DCEFFA"
      liquid="#BFE2F6"
      cap="#2B63C6"
      label="#2B63C6"
      labelText="#FFFFFF"
    />
  ),
  water_large: () => (
    <Bottle
      height={56}
      width={24}
      glass="#DCEFFA"
      liquid="#BFE2F6"
      cap="#2B63C6"
      label="#2B63C6"
      labelText="#FFFFFF"
    />
  ),
  malta: () => (
    <Bottle
      height={52}
      width={20}
      glass="#3B2414"
      liquid="#2A190D"
      cap="#D4A63A"
      label="#D4A63A"
      labelText="#3B2414"
      shine="#B58B5A"
    />
  ),
  cocktail: () => (
    <Bottle
      height={48}
      width={20}
      glass="#F7C08A"
      liquid="#F28C28"
      cap="#3E8E41"
      label="#FFFFFF"
      labelText="#F28C28"
    />
  ),
  coke: () => (
    <Bottle
      height={50}
      width={20}
      glass="#3A1D14"
      liquid="#2A140E"
      cap="#C8102E"
      label="#C8102E"
      labelText="#FFFFFF"
      shine="#9B6A5A"
    />
  ),
};

/** A brown kraft paper bag with a folded top, standing upright. */
function PaperBag() {
  return (
    <>
      <ellipse cx="32" cy="56" rx="18" ry="2.5" fill="#E2D6C2" />
      <path d="M17 18 L47 18 L49 55 L15 55 Z" fill="#C89B66" />
      <path d="M17 18 L47 18 L46.6 24 L17.4 24 Z" fill="#B5864F" />
      <path d="M15 55 L17 18 L20 18 L19 55 Z" fill="#B88A55" />
      <path
        d="M26 18 Q32 9 38 18"
        fill="none"
        stroke="#8E6538"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path d="M24 34 L40 34" stroke="#A97B47" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M24 38 L36 38" stroke="#A97B47" strokeWidth="1.2" strokeLinecap="round" />
      <circle cx="32" cy="45" r="3.2" fill="#E07A2E" />
    </>
  );
}

/** A white disposable takeaway container, lid shut, seen from the front. */
function TakeawayContainer() {
  return (
    <>
      <ellipse cx="32" cy="54" rx="22" ry="3" fill="#E2D6C2" />
      {/* Box: wider at the top, tapering to the base. */}
      <path
        d="M10 32 L54 32 L49 52 Q48.6 53.5 47 53.5 L17 53.5 Q15.4 53.5 15 52 Z"
        fill="#FFFFFF"
        stroke="#E2D7C4"
        strokeWidth="1.2"
      />
      <path d="M13 38 L51 38" stroke="#EFE6D6" strokeWidth="1.2" strokeLinecap="round" />
      {/* Lid, slightly domed, with its rim over the box. */}
      <path
        d="M12 26 Q32 15 52 26 L52 28 L12 28 Z"
        fill="#FBF8F2"
        stroke="#E2D7C4"
        strokeWidth="1.2"
      />
      <rect
        x="8"
        y="27.5"
        width="48"
        height="5"
        rx="2.5"
        fill="#FFFFFF"
        stroke="#E2D7C4"
        strokeWidth="1.2"
      />
      {/* Front tab that clips the lid shut. */}
      <path
        d="M28 32.5 L36 32.5 L35 37 Q32 38.5 29 37 Z"
        fill="#F4EEE3"
        stroke="#E2D7C4"
        strokeWidth="1"
      />
    </>
  );
}

/** For dishes the kitchen added and hasn't photographed yet. */
function Fallback({ category, name }: { category: MenuCategory; name: string }) {
  if (category === "takeout") return <PaperBag />;
  if (category === "drink") {
    return (
      <Bottle
        height={48}
        width={20}
        glass="#E6F0E9"
        liquid="#BFD9C7"
        cap="#256B4D"
        label="#256B4D"
        labelText="#FFFFFF"
      />
    );
  }
  return (
    <Plate>
      <circle cx="32" cy="32" r="14" fill="#F3E2C7" />
      <text
        x="32"
        y="37"
        textAnchor="middle"
        fontFamily="Space Grotesk, system-ui, sans-serif"
        fontWeight="700"
        fontSize="14"
        fill="#1E2B26"
      >
        {name.trim().charAt(0).toUpperCase() || "?"}
      </text>
    </Plate>
  );
}

export function FoodArt({
  id,
  name,
  category,
  className,
}: {
  id: string;
  name: string;
  category: MenuCategory;
  className?: string;
}) {
  const art = ART[id];
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      {art ? art() : <Fallback category={category} name={name} />}
    </svg>
  );
}

/** Dish IDs that have their own drawing (for tests and the kitchen). */
export const ILLUSTRATED = Object.keys(ART);
