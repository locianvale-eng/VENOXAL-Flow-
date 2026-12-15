/**
 * Procedural animated Shrine Scene renderer matching the Venoxal Studio
 * default project: vermilion Torii gate, sunset mountains, stone path,
 * cherry blossom branches, lone ronin silhouette, and drifting sakura petals.
 */

export function renderShrineScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  time: number,
  cameraPan: number = 0.5
): void {
  ctx.save();

  // Subtle camera pan & gentle dolly from Camera_Pan track
  const panOffsetX = (cameraPan - 0.5) * width * 0.09;
  const panScale = 1.06 + (cameraPan - 0.5) * 0.04;
  ctx.translate(width * 0.5 - panOffsetX, height * 0.5);
  ctx.scale(panScale, panScale);
  ctx.translate(-width * 0.5, -height * 0.5);

  // 1. Sunset Sky Gradient
  const skyGrad = ctx.createLinearGradient(0, 0, 0, height * 0.72);
  skyGrad.addColorStop(0, '#5F6088');
  skyGrad.addColorStop(0.26, '#B87E8F');
  skyGrad.addColorStop(0.55, '#E7A37E');
  skyGrad.addColorStop(0.84, '#F7CE8F');
  skyGrad.addColorStop(1, '#FCE6B2');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(-width * 0.1, -height * 0.1, width * 1.2, height * 1.2);

  // 2. Warm Glowing Sun & Atmospheric Halo
  const sunX = width * 0.48 + Math.sin(time * 0.12) * width * 0.015;
  const sunY = height * 0.54;
  const sunHalo = ctx.createRadialGradient(sunX, sunY, width * 0.02, sunX, sunY, width * 0.45);
  sunHalo.addColorStop(0, 'rgba(255, 248, 214, 0.95)');
  sunHalo.addColorStop(0.25, 'rgba(255, 214, 152, 0.55)');
  sunHalo.addColorStop(0.65, 'rgba(246, 166, 126, 0.18)');
  sunHalo.addColorStop(1, 'rgba(246, 166, 126, 0)');
  ctx.fillStyle = sunHalo;
  ctx.fillRect(0, 0, width, height);

  // Soft Drifting Sunset Clouds
  ctx.fillStyle = 'rgba(255, 228, 206, 0.28)';
  for (let i = 0; i < 4; i++) {
    const cx = ((width * (0.15 + i * 0.28) + time * (6 + i * 2)) % (width * 1.3)) - width * 0.15;
    const cy = height * (0.18 + (i % 2) * 0.1);
    ctx.beginPath();
    ctx.ellipse(cx, cy, width * (0.16 + i * 0.02), height * 0.045, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Layered Misty Mountains
  drawMountainRange(ctx, width, height, 0.58, '#8E7385', 0.5, 0.65);
  drawMountainRange(ctx, width, height, 0.64, '#796779', 1.7, 0.78);
  drawMountainRange(ctx, width, height, 0.71, '#58525F', 3.1, 0.92);

  // Valley Mist Band
  const mistGrad = ctx.createLinearGradient(0, height * 0.58, 0, height * 0.8);
  mistGrad.addColorStop(0, 'rgba(255, 224, 185, 0.35)');
  mistGrad.addColorStop(0.5, 'rgba(245, 206, 178, 0.24)');
  mistGrad.addColorStop(1, 'rgba(245, 206, 178, 0)');
  ctx.fillStyle = mistGrad;
  ctx.fillRect(0, height * 0.56, width, height * 0.25);

  // 4. Ground & Mossy Stone Courtyard
  const groundGrad = ctx.createLinearGradient(0, height * 0.7, 0, height);
  groundGrad.addColorStop(0, '#59634B');
  groundGrad.addColorStop(0.5, '#3E4836');
  groundGrad.addColorStop(1, '#262C22');
  ctx.fillStyle = groundGrad;
  ctx.fillRect(-width * 0.1, height * 0.7, width * 1.2, height * 0.4);

  // Perspective Stone Path leading through the Torii Gate
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(width * 0.34, height * 0.72);
  ctx.lineTo(width * 0.56, height * 0.72);
  ctx.lineTo(width * 0.82, height * 1.05);
  ctx.lineTo(width * 0.14, height * 1.05);
  ctx.closePath();
  const pathGrad = ctx.createLinearGradient(0, height * 0.72, 0, height);
  pathGrad.addColorStop(0, '#D7B99D');
  pathGrad.addColorStop(0.55, '#9F8C7B');
  pathGrad.addColorStop(1, '#6A615B');
  ctx.fillStyle = pathGrad;
  ctx.fill();

  // Flagstone joints
  ctx.strokeStyle = 'rgba(42, 34, 30, 0.35)';
  ctx.lineWidth = Math.max(1, width * 0.0018);
  for (let row = 0; row < 6; row++) {
    const t = row / 6;
    const y = height * (0.73 + t * t * 0.3);
    const leftX = width * (0.34 - t * 0.2);
    const rightX = width * (0.56 + t * 0.26);
    ctx.beginPath();
    ctx.moveTo(leftX, y);
    ctx.lineTo(rightX, y);
    ctx.stroke();
  }
  ctx.restore();

  // 5. Iconic Vermilion Torii Gate
  drawToriiGate(ctx, width, height, time);

  // 6. Framing Cherry Blossom Trees (Left & Upper-Right Canopy)
  drawSakuraBranch(ctx, width, height, time, 'right');
  drawSakuraBranch(ctx, width, height, time, 'left');

  // 7. Lone Ronin Samurai Silhouette in Foreground-Right
  drawRoninFigure(ctx, width, height, time);

  // 8. Soft Sunbeam Rays Diagonal
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const beamGrad = ctx.createLinearGradient(width * 0.3, 0, width * 0.72, height);
  beamGrad.addColorStop(0, 'rgba(255, 224, 165, 0.14)');
  beamGrad.addColorStop(0.5, 'rgba(255, 185, 130, 0.07)');
  beamGrad.addColorStop(1, 'rgba(255, 185, 130, 0)');
  ctx.fillStyle = beamGrad;
  ctx.beginPath();
  ctx.moveTo(width * 0.22, 0);
  ctx.lineTo(width * 0.56, 0);
  ctx.lineTo(width * 0.85, height);
  ctx.lineTo(width * 0.45, height);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.restore();
}

function drawMountainRange(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  baseYRatio: number,
  color: string,
  phase: number,
  alpha: number
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-w * 0.05, h);
  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    const x = -w * 0.05 + (w * 1.1 * i) / steps;
    const ridge =
      Math.sin(i * 0.72 + phase) * h * 0.065 +
      Math.cos(i * 1.45 + phase * 1.3) * h * 0.03;
    ctx.lineTo(x, h * baseYRatio - Math.abs(ridge));
  }
  ctx.lineTo(w * 1.08, h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawToriiGate(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  time: number
) {
  ctx.save();
  const cx = w * 0.39;
  const topY = h * 0.21;
  const gateW = w * 0.44;
  const pillarBaseY = h * 0.78;

  // Vermilion pillar gradient
  const redGrad = ctx.createLinearGradient(cx - gateW * 0.4, topY, cx + gateW * 0.4, pillarBaseY);
  redGrad.addColorStop(0, '#B94533');
  redGrad.addColorStop(0.5, '#C84F37');
  redGrad.addColorStop(1, '#8D3025');

  // Main Left & Right Pillars
  const leftPillarX = cx - gateW * 0.28;
  const rightPillarX = cx + gateW * 0.26;
  const pillarW = w * 0.036;

  // Pillar stone bases (Kamebara)
  ctx.fillStyle = '#332C2C';
  ctx.fillRect(leftPillarX - pillarW * 0.22, pillarBaseY - h * 0.05, pillarW * 1.44, h * 0.06);
  ctx.fillRect(rightPillarX - pillarW * 0.22, pillarBaseY - h * 0.05, pillarW * 1.44, h * 0.06);

  // Pillars
  ctx.fillStyle = redGrad;
  ctx.fillRect(leftPillarX, topY + h * 0.07, pillarW, pillarBaseY - topY - h * 0.11);
  ctx.fillRect(rightPillarX, topY + h * 0.09, pillarW * 0.94, pillarBaseY - topY - h * 0.13);

  // Side fence posts (Tamagaki)
  const fenceColor = '#B44532';
  ctx.fillStyle = fenceColor;
  const postPositions = [
    leftPillarX - w * 0.08,
    leftPillarX + w * 0.075,
    rightPillarX - w * 0.07,
    rightPillarX + w * 0.08,
  ];
  for (const px of postPositions) {
    ctx.fillRect(px, h * 0.56, w * 0.022, h * 0.22);
    ctx.fillStyle = '#2F2A2D';
    ctx.fillRect(px - 2, h * 0.553, w * 0.022 + 4, h * 0.015);
    ctx.fillStyle = fenceColor;
  }
  // Horizontal fence rails
  ctx.fillRect(leftPillarX - w * 0.08, h * 0.62, w * 0.16, h * 0.018);
  ctx.fillRect(leftPillarX - w * 0.08, h * 0.7, w * 0.16, h * 0.018);
  ctx.fillRect(rightPillarX - w * 0.07, h * 0.62, w * 0.16, h * 0.018);
  ctx.fillRect(rightPillarX - w * 0.07, h * 0.7, w * 0.16, h * 0.018);

  // Lower horizontal beam (Nuki)
  ctx.fillStyle = '#BF4733';
  ctx.save();
  ctx.translate(cx, topY + h * 0.145);
  ctx.rotate(0.055);
  ctx.fillRect(-gateW * 0.44, 0, gateW * 0.88, h * 0.036);
  ctx.restore();

  // Upper curved lintel (Kasagi)
  ctx.save();
  ctx.translate(cx, topY + h * 0.055);
  ctx.rotate(0.058);
  // Dark cap (Kasagi roof)
  ctx.fillStyle = '#36333B';
  ctx.beginPath();
  ctx.moveTo(-gateW * 0.54, -h * 0.04);
  ctx.quadraticCurveTo(0, h * 0.015, gateW * 0.54, -h * 0.035);
  ctx.lineTo(gateW * 0.51, h * 0.015);
  ctx.quadraticCurveTo(0, h * 0.05, -gateW * 0.51, h * 0.012);
  ctx.closePath();
  ctx.fill();

  // Vermilion Shimaki underside
  ctx.fillStyle = '#C94E36';
  ctx.beginPath();
  ctx.moveTo(-gateW * 0.5, h * 0.01);
  ctx.quadraticCurveTo(0, h * 0.048, gateW * 0.5, h * 0.012);
  ctx.lineTo(gateW * 0.48, h * 0.044);
  ctx.quadraticCurveTo(0, h * 0.074, -gateW * 0.48, h * 0.042);
  ctx.closePath();
  ctx.fill();

  // Center Name Plaque (Gakuzuka)
  ctx.fillStyle = '#2B2930';
  ctx.fillRect(-w * 0.025, h * 0.045, w * 0.05, h * 0.115);
  ctx.strokeStyle = '#D9A75A';
  ctx.lineWidth = Math.max(1.5, w * 0.0025);
  ctx.strokeRect(-w * 0.022, h * 0.05, w * 0.044, h * 0.105);
  // Subtle gilded calligraphy brush strokes
  ctx.fillStyle = '#E5BE75';
  ctx.fillRect(-w * 0.005, h * 0.068, w * 0.01, h * 0.072);
  ctx.fillRect(-w * 0.013, h * 0.088, w * 0.026, h * 0.008);
  ctx.fillRect(-w * 0.011, h * 0.112, w * 0.022, h * 0.008);
  ctx.restore();

  // Braided Shimenawa Rope + Swaying Shide Paper Streamers
  const sway = Math.sin(time * 2.1) * w * 0.005;
  ctx.strokeStyle = '#C8A570';
  ctx.lineWidth = Math.max(3, w * 0.012);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(leftPillarX + pillarW * 0.6, topY + h * 0.19);
  ctx.quadraticCurveTo(cx, topY + h * 0.29 + sway * 0.3, rightPillarX + pillarW * 0.3, topY + h * 0.22);
  ctx.stroke();

  // Hanging Shide zigzags
  const shideXs = [0.25, 0.45, 0.65, 0.8];
  ctx.fillStyle = '#F3EAD8';
  for (let i = 0; i < shideXs.length; i++) {
    const f = shideXs[i];
    const sx = leftPillarX + pillarW + (rightPillarX - leftPillarX - pillarW) * f;
    const sy = topY + h * (0.21 + Math.sin(f * Math.PI) * 0.055);
    const localSway = Math.sin(time * 2.5 + i * 1.1) * w * 0.006;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + w * 0.01 + localSway, sy + h * 0.032);
    ctx.lineTo(sx - w * 0.006 + localSway * 1.4, sy + h * 0.06);
    ctx.lineTo(sx - w * 0.012 + localSway, sy + h * 0.03);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

function drawSakuraBranch(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  time: number,
  side: 'left' | 'right'
) {
  ctx.save();
  const sway = Math.sin(time * 1.4 + (side === 'left' ? 1 : 0)) * h * 0.006;

  if (side === 'right') {
    // Dark wood trunk & branch entering top-right
    ctx.strokeStyle = '#4B3534';
    ctx.lineWidth = w * 0.018;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(w * 1.03, h * 0.24);
    ctx.quadraticCurveTo(w * 0.84, h * 0.16 + sway, w * 0.68, h * 0.09 + sway);
    ctx.stroke();

    ctx.lineWidth = w * 0.009;
    ctx.beginPath();
    ctx.moveTo(w * 0.88, h * 0.17 + sway);
    ctx.quadraticCurveTo(w * 0.82, h * 0.26 + sway, w * 0.76, h * 0.31 + sway);
    ctx.stroke();

    const clusters = [
      [0.7, 0.07, 0.08],
      [0.79, 0.05, 0.095],
      [0.88, 0.1, 0.1],
      [0.95, 0.07, 0.09],
      [0.84, 0.2, 0.075],
      [0.75, 0.27, 0.06],
      [0.94, 0.25, 0.08],
    ];
    for (let i = 0; i < clusters.length; i++) {
      const [cx, cy, r] = clusters[i];
      drawBlossomCluster(ctx, w * cx, h * cy + sway, w * r, i);
    }
  } else {
    // Left lower sakura canopy
    const clusters = [
      [0.05, 0.47, 0.085],
      [0.14, 0.55, 0.08],
      [0.07, 0.62, 0.09],
      [0.18, 0.65, 0.065],
    ];
    for (let i = 0; i < clusters.length; i++) {
      const [cx, cy, r] = clusters[i];
      drawBlossomCluster(ctx, w * cx, h * cy - sway * 0.7, w * r, i + 7);
    }
  }
  ctx.restore();
}

function drawBlossomCluster(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  seed: number
) {
  const colors = ['#F7B9C9', '#FAD4DF', '#EC96AE', '#FFE5EC'];
  for (let i = 0; i < 9; i++) {
    const angle = (i / 9) * Math.PI * 2 + seed * 0.7;
    const dist = radius * (0.28 + ((i * 37 + seed * 13) % 10) * 0.05);
    const pr = radius * (0.26 + ((i + seed) % 3) * 0.08);
    ctx.fillStyle = colors[(i + seed) % colors.length];
    ctx.globalAlpha = 0.88;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(angle) * dist, cy + Math.sin(angle) * dist * 0.72, pr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawRoninFigure(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  time: number
) {
  ctx.save();
  const rx = w * 0.66;
  const groundY = h * 0.865;
  const scale = h / 540;
  ctx.translate(rx, groundY);
  ctx.scale(scale, scale);

  const wind = Math.sin(time * 2.8) * 3.5;

  // Ground shadow
  ctx.fillStyle = 'rgba(20, 18, 22, 0.45)';
  ctx.beginPath();
  ctx.ellipse(0, 2, 34, 9, 0, 0, Math.PI * 2);
  ctx.fill();

  // Legs & Boots
  ctx.fillStyle = '#252632';
  ctx.beginPath();
  ctx.moveTo(-14, -68);
  ctx.lineTo(-22, -4);
  ctx.lineTo(-10, -2);
  ctx.lineTo(-4, -56);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(4, -68);
  ctx.lineTo(14, -4);
  ctx.lineTo(25, -5);
  ctx.lineTo(15, -62);
  ctx.closePath();
  ctx.fill();

  // Katana Scabbards (Back + Hip)
  ctx.strokeStyle = '#1E1D25';
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-26, -78);
  ctx.lineTo(54, -46);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(22, -158);
  ctx.lineTo(-10, -102);
  ctx.stroke();

  // Crimson Haori / Coat with gentle wind sway
  ctx.fillStyle = '#8F3633';
  ctx.beginPath();
  ctx.moveTo(-18, -124);
  ctx.lineTo(17, -124);
  ctx.lineTo(25 + wind * 0.5, -58);
  ctx.lineTo(-24 + wind * 0.4, -55);
  ctx.closePath();
  ctx.fill();

  // Dark Armor Plates & Belt Sash
  ctx.fillStyle = '#2D303D';
  ctx.fillRect(-19, -122, 38, 24);
  ctx.fillStyle = '#4B3A32';
  ctx.fillRect(-18, -88, 36, 10);

  // Flowing Scarf Tail
  ctx.fillStyle = '#B8473D';
  ctx.beginPath();
  ctx.moveTo(6, -126);
  ctx.quadraticCurveTo(26 + wind, -112, 38 + wind * 1.8, -94);
  ctx.lineTo(28 + wind * 1.4, -89);
  ctx.quadraticCurveTo(18 + wind * 0.6, -104, 2, -118);
  ctx.closePath();
  ctx.fill();

  // Head & Topknot Ponytail
  ctx.fillStyle = '#22202A';
  ctx.beginPath();
  ctx.arc(0, -142, 13, 0, Math.PI * 2);
  ctx.fill();
  // Spiky ponytail hair
  ctx.beginPath();
  ctx.moveTo(6, -151);
  ctx.quadraticCurveTo(20 + wind * 0.4, -158, 22 + wind * 0.8, -143);
  ctx.lineTo(9, -142);
  ctx.closePath();
  ctx.fill();

  // Subtle rim highlight on shoulder from sunset
  ctx.strokeStyle = 'rgba(255, 206, 152, 0.55)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-18, -122);
  ctx.lineTo(-22, -62);
  ctx.stroke();

  ctx.restore();
}

/**
 * Renders animated drifting sakura petals overlay (used by the Overlay/VFX track).
 */
export function renderSakuraPetalsOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  time: number,
  density: number = 28
): void {
  ctx.save();
  for (let i = 0; i < density; i++) {
    const seed = i * 137.508;
    const speedX = 36 + (i % 5) * 14;
    const speedY = 24 + (i % 7) * 9;
    const rawX = (seed * 19 + width * 1.2 - time * speedX) % (width * 1.15);
    const x = rawX < 0 ? rawX + width * 1.15 : rawX - width * 0.08;
    const y = ((seed * 11 + time * speedY + Math.sin(time * 2 + i) * 18) % (height * 1.1)) - height * 0.05;
    const rot = time * (1.2 + (i % 4) * 0.45) + seed;
    const size = (width / 960) * (5 + (i % 5) * 2.1);

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.scale(1, 0.65 + 0.35 * Math.sin(time * 3 + i));

    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, size);
    grad.addColorStop(0, '#FFF0F5');
    grad.addColorStop(0.55, '#F9AFC4');
    grad.addColorStop(1, '#E67A9B');
    ctx.fillStyle = grad;

    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.bezierCurveTo(size * 0.9, -size * 0.4, size * 0.8, size * 0.8, 0, size);
    ctx.bezierCurveTo(-size * 0.8, size * 0.8, -size * 0.9, -size * 0.4, 0, -size);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

/**
 * Generates cached small data-URL filmstrip thumbnails for timeline clips & filter presets.
 */
export function generateShrineThumbnail(time: number, width = 160, height = 90): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  renderShrineScene(ctx, width, height, time, 0.5);
  renderSakuraPetalsOverlay(ctx, width, height, time, 10);
  return canvas.toDataURL('image/jpeg', 0.78);
}
