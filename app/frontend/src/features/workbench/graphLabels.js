/**
 * Where the point labels of a graph go (SVG units). Each label tries the four corners around its point and takes the one that
 * covers the least: another label first, then the edge of the plot, then the curve. Display only.
 */
const GAP = 9;

function boxAt(point, corner, size) {
  const width = point.text.length * size * 0.56;
  const left = corner.endsWith('left');
  const top = corner.startsWith('above');
  const x = left ? point.x - GAP - width : point.x + GAP;
  const y = top ? point.y - GAP - size : point.y + GAP;
  return { x, y, width, height: size };
}

const overlap = (a, b) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

/**
 * points: [{ id, x, y, text, prefer }], prefer one of 'above-right' | 'below-right' | 'above-left' | 'below-left'.
 * bounds: { x, y, width, height }; curve: [[x, y], …]; taken: boxes already in use (the letter O of the axes).
 * Returns { id: { x, y } }, the baseline start of each label.
 */
export function placeLabels(points, { bounds, curve = [], taken = [], size = 16 }) {
  const used = [...taken];
  const placed = {};
  for (const point of points) {
    const corners = [point.prefer, 'above-right', 'below-right', 'above-left', 'below-left'].filter((corner, at, all) => corner && all.indexOf(corner) === at);
    let best = null;
    corners.forEach((corner, rank) => {
      const box = boxAt(point, corner, size);
      const outside = box.width * box.height - overlap(box, bounds);
      const covered = used.reduce((sum, other) => sum + overlap(box, other), 0);
      const crossed = curve.filter(([x, y]) => x >= box.x - 2 && x <= box.x + box.width + 2 && y >= box.y - 2 && y <= box.y + box.height + 2).length;
      const cost = covered * 100 + outside * 100 + crossed * 10 + rank;
      if (!best || cost < best.cost) best = { cost, box };
    });
    used.push(best.box);
    placed[point.id] = { x: best.box.x, y: best.box.y + size * 0.82 };
  }
  return placed;
}
