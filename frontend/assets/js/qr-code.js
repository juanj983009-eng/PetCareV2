// Local QR Code Model 2 (Byte mode, ECC Level M, Versions 1..12) SVG generator.
// Keeps otpauth URIs strictly local in memory with zero external requests.

const ECC_M_TABLE = [
  null,
  // [totalDataCodewords, ecPerBlock, g1Blocks, g1DataCw, g2Blocks, g2DataCw]
  [16, 10, 1, 16, 0, 0],   // V1
  [28, 16, 1, 28, 0, 0],   // V2
  [44, 26, 1, 44, 0, 0],   // V3
  [64, 18, 2, 32, 0, 0],   // V4
  [86, 24, 2, 43, 0, 0],   // V5
  [108, 16, 4, 27, 0, 0],  // V6
  [124, 18, 4, 31, 0, 0],  // V7
  [154, 22, 2, 38, 2, 39], // V8
  [182, 22, 3, 36, 2, 37], // V9
  [216, 26, 4, 43, 1, 44], // V10
  [254, 30, 1, 50, 4, 51], // V11
  [290, 22, 6, 36, 2, 37]  // V12
];

const ALIGNMENT_POSITIONS = [
  null,
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
  [6, 30, 54],
  [6, 32, 58]
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ res[0];
    res.copyWithin(0, 1);
    res[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j++) {
        res[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return res;
}

function chooseVersion(byteLen) {
  for (let v = 1; v < ECC_M_TABLE.length; v++) {
    const capacityBytes = ECC_M_TABLE[v][0];
    const headerBits = 4 + (v <= 9 ? 8 : 16);
    if (headerBits + byteLen * 8 <= capacityBytes * 8) {
      return v;
    }
  }
  throw new Error("El texto excede la capacidad máxima del código QR.");
}

function buildCodewords(bytes, version) {
  const [totalDataCw, ecPerBlock, g1Blocks, g1DataCw, g2Blocks, g2DataCw] = ECC_M_TABLE[version];
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) {
    pushBits(b, 8);
  }
  const maxBits = totalDataCw * 8;
  const terminator = Math.min(4, maxBits - bits.length);
  pushBits(0, terminator);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCw = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let j = 0; j < 8; j++) val = (val << 1) | bits[i + j];
    dataCw.push(val);
  }
  let padIdx = 0;
  while (dataCw.length < totalDataCw) {
    dataCw.push(padIdx % 2 === 0 ? 0xec : 0x11);
    padIdx++;
  }

  const blocks = [];
  const eccBlocks = [];
  let offset = 0;
  const totalBlocks = g1Blocks + g2Blocks;
  for (let b = 0; b < totalBlocks; b++) {
    const len = b < g1Blocks ? g1DataCw : g2DataCw;
    const slice = dataCw.slice(offset, offset + len);
    offset += len;
    blocks.push(slice);
    eccBlocks.push(rsEncode(slice, ecPerBlock));
  }

  const result = [];
  const maxDataLen = Math.max(g1DataCw, g2DataCw);
  for (let i = 0; i < maxDataLen; i++) {
    for (let b = 0; b < totalBlocks; b++) {
      if (i < blocks[b].length) result.push(blocks[b][i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (let b = 0; b < totalBlocks; b++) {
      result.push(eccBlocks[b][i]);
    }
  }
  return result;
}

function createMatrix(size) {
  return {
    size,
    modules: Array.from({ length: size }, () => new Uint8Array(size)),
    isFunction: Array.from({ length: size }, () => new Uint8Array(size))
  };
}

function setFunctionModule(m, r, c, dark) {
  if (r < 0 || r >= m.size || c < 0 || c >= m.size) return;
  m.modules[r][c] = dark ? 1 : 0;
  m.isFunction[r][c] = 1;
}

function drawFinder(m, row, col) {
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = row + dr;
      const c = col + dc;
      if (r < 0 || r >= m.size || c < 0 || c >= m.size) continue;
      const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
      const inInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
      setFunctionModule(m, r, c, inOuter && (onBorder || inInner));
    }
  }
}

function drawAlignment(m, row, col) {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
      setFunctionModule(m, row + dr, col + dc, dark);
    }
  }
}

function drawFunctionPatterns(m, version) {
  const n = m.size;
  drawFinder(m, 0, 0);
  drawFinder(m, 0, n - 7);
  drawFinder(m, n - 7, 0);

  for (let i = 8; i < n - 8; i++) {
    setFunctionModule(m, 6, i, i % 2 === 0);
    setFunctionModule(m, i, 6, i % 2 === 0);
  }

  const pos = ALIGNMENT_POSITIONS[version];
  for (let i = 0; i < pos.length; i++) {
    for (let j = 0; j < pos.length; j++) {
      const r = pos[i];
      const c = pos[j];
      if ((i === 0 && j === 0) || (i === 0 && j === pos.length - 1) || (i === pos.length - 1 && j === 0)) {
        continue;
      }
      drawAlignment(m, r, c);
    }
  }

  setFunctionModule(m, 4 * version + 9, 8, true);

  // Reserve format info
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunctionModule(m, 8, i, false);
      setFunctionModule(m, i, 8, false);
    }
  }
  for (let i = n - 8; i < n; i++) {
    setFunctionModule(m, 8, i, false);
    setFunctionModule(m, i, 8, false);
  }

  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ (((rem >>> 11) & 1) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) === 1;
      const a = n - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunctionModule(m, a, b, dark);
      setFunctionModule(m, b, a, dark);
    }
  }
}

function drawCodewords(m, codewords) {
  const n = m.size;
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < n; vert++) {
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        const upward = ((right + 1) & 2) === 0;
        const r = upward ? n - 1 - vert : vert;
        if (!m.isFunction[r][c] && bitIdx < totalBits) {
          const byte = codewords[bitIdx >>> 3];
          m.modules[r][c] = (byte >>> (7 - (bitIdx & 7))) & 1;
          bitIdx++;
        }
      }
    }
  }
}

function drawFormatBits(m, mask) {
  // ECC Level M = 00
  const data = (0b00 << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ (((rem >>> 9) & 1) * 0x537);
  const bits = ((data << 10) | rem) ^ 0x5412;
  const n = m.size;
  for (let i = 0; i <= 5; i++) setFunctionModule(m, i, 8, ((bits >>> i) & 1) === 1);
  setFunctionModule(m, 7, 8, ((bits >>> 6) & 1) === 1);
  setFunctionModule(m, 8, 8, ((bits >>> 7) & 1) === 1);
  setFunctionModule(m, 8, 7, ((bits >>> 8) & 1) === 1);
  for (let i = 9; i < 15; i++) setFunctionModule(m, 8, 14 - i, ((bits >>> i) & 1) === 1);

  for (let i = 0; i < 8; i++) setFunctionModule(m, 8, n - 1 - i, ((bits >>> i) & 1) === 1);
  for (let i = 8; i < 15; i++) setFunctionModule(m, n - 15 + i, 8, ((bits >>> i) & 1) === 1);
  setFunctionModule(m, 4 * ((n - 17) / 4) + 9, 8, true);
}

function applyMask(m, mask) {
  const n = m.size;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (m.isFunction[r][c]) continue;
      let invert = false;
      switch (mask) {
        case 0: invert = (r + c) % 2 === 0; break;
        case 1: invert = r % 2 === 0; break;
        case 2: invert = c % 3 === 0; break;
        case 3: invert = (r + c) % 3 === 0; break;
        case 4: invert = (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0; break;
        case 5: invert = ((r * c) % 2) + ((r * c) % 3) === 0; break;
        case 6: invert = (((r * c) % 2) + ((r * c) % 3)) % 2 === 0; break;
        case 7: invert = (((r + c) % 2) + ((r * c) % 3)) % 2 === 0; break;
      }
      if (invert) m.modules[r][c] ^= 1;
    }
  }
}

function penaltyScore(m) {
  const n = m.size;
  let score = 0;
  for (let r = 0; r < n; r++) {
    let runColor = m.modules[r][0];
    let runLen = 1;
    for (let c = 1; c < n; c++) {
      if (m.modules[r][c] === runColor) {
        runLen++;
        if (runLen === 5) score += 3;
        else if (runLen > 5) score += 1;
      } else {
        runColor = m.modules[r][c];
        runLen = 1;
      }
    }
  }
  for (let c = 0; c < n; c++) {
    let runColor = m.modules[0][c];
    let runLen = 1;
    for (let r = 1; r < n; r++) {
      if (m.modules[r][c] === runColor) {
        runLen++;
        if (runLen === 5) score += 3;
        else if (runLen > 5) score += 1;
      } else {
        runColor = m.modules[r][c];
        runLen = 1;
      }
    }
  }
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = m.modules[r][c];
      if (v === m.modules[r][c + 1] && v === m.modules[r + 1][c] && v === m.modules[r + 1][c + 1]) {
        score += 3;
      }
    }
  }
  let darkCount = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (m.modules[r][c]) darkCount++;
    }
  }
  const total = n * n;
  const k = Math.floor(Math.abs(darkCount * 20 - total * 10) / total);
  score += k * 10;
  return score;
}

export function encodeQrMatrix(text) {
  const bytes = new TextEncoder().encode(String(text || ""));
  const version = chooseVersion(bytes.length);
  const codewords = buildCodewords(bytes, version);
  const size = version * 4 + 17;

  let bestMask = 0;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = createMatrix(size);
    drawFunctionPatterns(candidate, version);
    drawCodewords(candidate, codewords);
    applyMask(candidate, mask);
    drawFormatBits(candidate, mask);
    const s = penaltyScore(candidate);
    if (s < bestScore) {
      bestScore = s;
      bestMask = mask;
    }
  }

  const finalMatrix = createMatrix(size);
  drawFunctionPatterns(finalMatrix, version);
  drawCodewords(finalMatrix, codewords);
  applyMask(finalMatrix, bestMask);
  drawFormatBits(finalMatrix, bestMask);
  return finalMatrix.modules;
}

export function createQrSvgElement(text, { document, quietZone = 4 } = {}) {
  const modules = encodeQrMatrix(text);
  const n = modules.length;
  const total = n + quietZone * 2;
  const svgNs = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNs, "svg");
  svg.setAttribute("viewBox", `0 0 ${total} ${total}`);
  svg.setAttribute("shape-rendering", "crispEdges");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("pc-account-2fa-qr-svg");

  const bg = document.createElementNS(svgNs, "rect");
  bg.setAttribute("width", String(total));
  bg.setAttribute("height", String(total));
  bg.setAttribute("fill", "#FFFFFF");

  const parts = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (modules[r][c]) {
        parts.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
      }
    }
  }
  const path = document.createElementNS(svgNs, "path");
  path.setAttribute("d", parts.join(""));
  path.setAttribute("fill", "#000000");

  svg.append(bg, path);
  return svg;
}
