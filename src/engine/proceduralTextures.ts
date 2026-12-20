import * as THREE from 'three';

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('无法创建 2D Canvas 上下文');
  }
  return [canvas, ctx];
}

function toTexture(
  canvas: HTMLCanvasElement,
  colorSpace: THREE.ColorSpace = THREE.SRGBColorSpace,
): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = colorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/** 极简哑光浅石瓷盘底贴图（克制的细线环纹与极淡八卦方位刻度） */
export function createMinimalTrayTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 1024;
  const cx = size / 2;
  const cy = size / 2;
  const [colorCanvas, ctx] = makeCanvas(size, size);
  const [bumpCanvas, bCtx] = makeCanvas(size, size);

  // 温润米白石瓷底色
  const grad = ctx.createRadialGradient(cx, cy, 40, cx, cy, size * 0.5);
  grad.addColorStop(0, '#f3f1ec');
  grad.addColorStop(0.75, '#ece9e1');
  grad.addColorStop(1, '#e2ded4');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // 极细微哑光陶瓷颗粒
  for (let i = 0; i < 1600; i += 1) {
    const x = (i * 173) % size;
    const y = (i * 317) % size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(130, 124, 112, 0.035)' : 'rgba(255, 255, 255, 0.05)';
    ctx.fillRect(x, y, 2, 2);
  }

  // 克制的几何同心细线
  const drawHairline = (r: number, alpha: number, lineWidth = 1.6) => {
    ctx.strokeStyle = `rgba(120, 112, 98, ${alpha})`;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    bCtx.strokeStyle = 'rgba(110, 110, 110, 0.45)';
    bCtx.lineWidth = lineWidth;
    bCtx.beginPath();
    bCtx.arc(cx, cy, r, 0, Math.PI * 2);
    bCtx.stroke();
  };

  drawHairline(165, 0.14, 1.5);
  drawHairline(356, 0.18, 1.8);
  drawHairline(372, 0.09, 1.2);

  // 八方位极简小刻度线
  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * Math.PI * 2;
    const x1 = cx + Math.cos(angle) * 340;
    const y1 = cy + Math.sin(angle) * 340;
    const x2 = cx + Math.cos(angle) * 356;
    const y2 = cy + Math.sin(angle) * 356;
    ctx.strokeStyle = 'rgba(120, 112, 98, 0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  return {
    map: toTexture(colorCanvas, THREE.SRGBColorSpace),
    bumpMap: toTexture(bumpCanvas, THREE.NoColorSpace),
  };
}

/**
 * 精制金属铜钱正反面贴图：
 * - 字面（obverse）：温润拉丝暖金黄铜，刻「乾隆通寶」
 * - 背面（reverse）：深雅古铜青灰，双弧古纹 + 上下星点，与字面形成一眼可辨的反差
 */
export function createCoinFaceTextures(): {
  obverseMap: THREE.CanvasTexture;
  obverseBump: THREE.CanvasTexture;
  reverseMap: THREE.CanvasTexture;
  reverseBump: THREE.CanvasTexture;
} {
  const size = 512;
  const c = size / 2;
  const outerR = size * 0.49;
  const rimInnerR = size * 0.415;
  const holeHalf = size * 0.135;

  const paintBase = (
    ctx: CanvasRenderingContext2D,
    bCtx: CanvasRenderingContext2D,
    isObverse: boolean,
  ) => {
    const grad = ctx.createRadialGradient(c - 30, c - 30, 18, c, c, outerR);
    if (isObverse) {
      grad.addColorStop(0, '#c8a359');
      grad.addColorStop(0.65, '#a8843f');
      grad.addColorStop(1, '#8c6b2f');
    } else {
      grad.addColorStop(0, '#6a6154');
      grad.addColorStop(0.65, '#544c42');
      grad.addColorStop(1, '#413b33');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    bCtx.fillStyle = '#606060';
    bCtx.fillRect(0, 0, size, size);

    // 细腻金属拉丝同心纹
    for (let r = 80; r < outerR; r += 3) {
      ctx.strokeStyle =
        r % 6 === 0 ? 'rgba(255, 250, 235, 0.045)' : 'rgba(24, 18, 12, 0.045)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(c, c, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 外郭金属亮边
    const rimColor = isObverse ? '#e8ca85' : '#9c907c';
    ctx.strokeStyle = rimColor;
    ctx.lineWidth = outerR - rimInnerR + 4;
    ctx.beginPath();
    ctx.arc(c, c, (outerR + rimInnerR) / 2, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(36, 26, 14, 0.42)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(c, c, rimInnerR, 0, Math.PI * 2);
    ctx.stroke();

    bCtx.strokeStyle = '#dedede';
    bCtx.lineWidth = outerR - rimInnerR + 2;
    bCtx.beginPath();
    bCtx.arc(c, c, (outerR + rimInnerR) / 2, 0, Math.PI * 2);
    bCtx.stroke();

    // 方孔内郭
    const innerRimPad = 14;
    ctx.strokeStyle = rimColor;
    ctx.lineWidth = 13;
    ctx.strokeRect(
      c - holeHalf - innerRimPad / 2,
      c - holeHalf - innerRimPad / 2,
      (holeHalf + innerRimPad / 2) * 2,
      (holeHalf + innerRimPad / 2) * 2,
    );
    ctx.strokeStyle = 'rgba(36, 26, 14, 0.42)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(
      c - holeHalf - innerRimPad,
      c - holeHalf - innerRimPad,
      (holeHalf + innerRimPad) * 2,
      (holeHalf + innerRimPad) * 2,
    );

    bCtx.strokeStyle = '#d6d6d6';
    bCtx.lineWidth = 13;
    bCtx.strokeRect(
      c - holeHalf - innerRimPad / 2,
      c - holeHalf - innerRimPad / 2,
      (holeHalf + innerRimPad / 2) * 2,
      (holeHalf + innerRimPad / 2) * 2,
    );
  };

  // === 字面（乾隆通寶） ===
  const [obvCanvas, obvCtx] = makeCanvas(size, size);
  const [obvBumpCanvas, obvBCtx] = makeCanvas(size, size);
  paintBase(obvCtx, obvBCtx, true);

  const chars: Array<{ text: string; x: number; y: number }> = [
    { text: '乾', x: c, y: c - 144 },
    { text: '隆', x: c, y: c + 148 },
    { text: '通', x: c + 146, y: c + 4 },
    { text: '寶', x: c - 146, y: c + 4 },
  ];

  const fontStack = '700 76px "Songti SC", "STSong", "Noto Serif SC", serif';
  chars.forEach(({ text, x, y }) => {
    obvCtx.font = fontStack;
    obvCtx.textAlign = 'center';
    obvCtx.textBaseline = 'middle';

    obvCtx.fillStyle = 'rgba(48, 32, 12, 0.55)';
    obvCtx.fillText(text, x + 2, y + 2.5);
    obvCtx.fillStyle = '#f4dc9c';
    obvCtx.fillText(text, x, y);

    obvBCtx.font = fontStack;
    obvBCtx.textAlign = 'center';
    obvBCtx.textBaseline = 'middle';
    obvBCtx.fillStyle = '#ececec';
    obvBCtx.fillText(text, x, y);
  });

  // === 背面（极简对称古纹） ===
  const [revCanvas, revCtx] = makeCanvas(size, size);
  const [revBumpCanvas, revBCtx] = makeCanvas(size, size);
  paintBase(revCtx, revBCtx, false);

  const drawSideMotif = (
    targetCtx: CanvasRenderingContext2D,
    color: string,
    side: -1 | 1,
    offsetX = 0,
    offsetY = 0,
  ) => {
    targetCtx.save();
    targetCtx.translate(c + side * 144 + offsetX, c + offsetY);
    targetCtx.scale(side, 1);
    targetCtx.strokeStyle = color;
    targetCtx.fillStyle = color;
    targetCtx.lineWidth = 10;
    targetCtx.lineCap = 'round';
    targetCtx.lineJoin = 'round';

    targetCtx.beginPath();
    targetCtx.moveTo(-4, -64);
    targetCtx.bezierCurveTo(18, -38, -14, -10, 8, 12);
    targetCtx.bezierCurveTo(24, 30, -12, 52, 4, 68);
    targetCtx.stroke();

    targetCtx.lineWidth = 7.5;
    targetCtx.beginPath();
    targetCtx.arc(-18, -26, 14, -Math.PI * 0.6, Math.PI * 0.7);
    targetCtx.stroke();

    targetCtx.beginPath();
    targetCtx.arc(18, 24, 13, -Math.PI * 0.8, Math.PI * 0.5);
    targetCtx.stroke();
    targetCtx.restore();
  };

  ([-1, 1] as const).forEach((side) => {
    drawSideMotif(revCtx, 'rgba(20, 18, 15, 0.55)', side, 2, 2.5);
    drawSideMotif(revCtx, '#b5a892', side, 0, 0);
    drawSideMotif(revBCtx, '#dcdcdc', side, 0, 0);
  });

  [
    { x: c, y: c - 144 },
    { x: c, y: c + 144 },
  ].forEach(({ x, y }) => {
    revCtx.fillStyle = 'rgba(20, 18, 15, 0.5)';
    revCtx.beginPath();
    revCtx.arc(x + 1.5, y + 2, 10, 0, Math.PI * 2);
    revCtx.fill();

    revCtx.fillStyle = '#b5a892';
    revCtx.beginPath();
    revCtx.arc(x, y, 9, 0, Math.PI * 2);
    revCtx.fill();

    revBCtx.fillStyle = '#d8d8d8';
    revBCtx.beginPath();
    revBCtx.arc(x, y, 9, 0, Math.PI * 2);
    revBCtx.fill();
  });

  return {
    obverseMap: toTexture(obvCanvas, THREE.SRGBColorSpace),
    obverseBump: toTexture(obvBumpCanvas, THREE.NoColorSpace),
    reverseMap: toTexture(revCanvas, THREE.SRGBColorSpace),
    reverseBump: toTexture(revBumpCanvas, THREE.NoColorSpace),
  };
}
