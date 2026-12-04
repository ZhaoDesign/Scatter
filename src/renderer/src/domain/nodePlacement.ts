export interface PlacementPoint {
  x: number;
  y: number;
}

export interface PlacementBox extends PlacementPoint {
  width: number;
  height: number;
}

export type PlacementDirection = "near" | "right" | "left";

/** Find a free location for one new node without moving existing canvas content. */
export function suggestNodePosition(
  preferred: PlacementPoint,
  size: { width: number; height: number },
  obstacles: PlacementBox[],
  direction: PlacementDirection = "near",
  gap = 32
): PlacementPoint {
  const width = Math.max(1, Number.isFinite(size.width) ? size.width : 1);
  const height = Math.max(1, Number.isFinite(size.height) ? size.height : 1);
  const stepX = width + gap;
  const stepY = height + gap;
  const round = (point: PlacementPoint): PlacementPoint => ({ x: Math.round(point.x), y: Math.round(point.y) });
  const isFree = (point: PlacementPoint): boolean => {
    const candidate = { ...point, width, height };
    return obstacles.every((box) => candidate.x + candidate.width + gap <= box.x
      || box.x + box.width + gap <= candidate.x
      || candidate.y + candidate.height + gap <= box.y
      || box.y + box.height + gap <= candidate.y);
  };
  const candidates: PlacementPoint[] = [];
  const add = (x: number, y: number): void => { candidates.push(round({ x, y })); };
  add(preferred.x, preferred.y);

  const rowOffsets = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6];
  if (direction === "right" || direction === "left") {
    for (let column = 1; column <= 32; column += 1) {
      for (const row of rowOffsets) {
        add(preferred.x + (direction === "right" ? 1 : -1) * column * stepX, preferred.y + row * stepY);
      }
    }
  } else {
    for (let ring = 1; ring <= 32; ring += 1) {
      for (let column = -ring; column <= ring; column += 1) {
        for (let row = -ring; row <= ring; row += 1) {
          if (Math.abs(column) !== ring && Math.abs(row) !== ring) continue;
          add(preferred.x + column * stepX, preferred.y + row * stepY);
        }
      }
    }
  }

  const seen = new Set<string>();
  for (const candidate of candidates) {
    const key = `${candidate.x}:${candidate.y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (isFree(candidate)) return candidate;
  }

  // Finite fallback beyond every obstacle; existing nodes are never rearranged.
  const x = direction === "left"
    ? obstacles.reduce((leftmost, box) => Math.min(leftmost, box.x - width - gap), preferred.x)
    : obstacles.reduce((rightmost, box) => Math.max(rightmost, box.x + box.width + gap), preferred.x);
  return round({ x, y: preferred.y });
}

/** Place a batch in stable row-major order, treating earlier results as obstacles. */
export function suggestBatchPositions(
  preferred: PlacementPoint,
  sizes: Array<{ width: number; height: number }>,
  obstacles: PlacementBox[],
  gap = 32,
  columns = Math.max(1, Math.ceil(Math.sqrt(sizes.length)))
): PlacementPoint[] {
  const placed = [...obstacles];
  const positions: PlacementPoint[] = [];
  let x = preferred.x;
  let y = preferred.y;
  let rowHeight = 0;
  let column = 0;

  for (const size of sizes) {
    if (column >= columns) {
      x = preferred.x;
      y += rowHeight + gap;
      rowHeight = 0;
      column = 0;
    }
    const point = suggestNodePosition({ x, y }, size, placed, "right", gap);
    positions.push(point);
    placed.push({ ...point, width: Math.max(1, size.width), height: Math.max(1, size.height) });
    x = point.x + size.width + gap;
    rowHeight = Math.max(rowHeight, size.height);
    column += 1;
  }

  return positions;
}
