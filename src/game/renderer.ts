import { TILE_SPACING } from './levels';
import {
  ComputedTile,
  FloatingText,
  Particle,
  Ripple,
  TrailPoint,
  WorldDefinition,
  WorldTheme,
} from './types';

interface AmbientMote {
  x: number;
  y: number;
  r: number;
  speedX: number;
  speedY: number;
  alpha: number;
  phase: number;
  tint: 'fire' | 'ice' | 'neutral';
}

export interface RenderFrameState {
  world: WorldDefinition;
  tiles: ComputedTile[];
  pivotIndex: number;
  pivotX: number;
  pivotY: number;
  orbitX: number;
  orbitY: number;
  orbitAngle: number;
  pivotIsFire: boolean;
  cameraX: number;
  cameraY: number;
  beatPulse: number; // 0..1 decaying on beats
  shakeX: number;
  shakeY: number;
  songTime: number;
  countdownLabel: string | null;
  countdownProgress: number; // 0..1 within current beat
  isTitlePreview: boolean;
  failed: boolean;
  particles: Particle[];
  ripples: Ripple[];
  floatingTexts: FloatingText[];
  fireTrail: TrailPoint[];
  iceTrail: TrailPoint[];
  showDirectionHint: boolean;
  nowMs: number;
  reducedMotion: boolean;
}

const PLANET_RADIUS = 19;
const TRACK_HALF_WIDTH = 22;

export class GameRenderer {
  private motes: AmbientMote[] = [];

  constructor() {
    for (let i = 0; i < 48; i++) {
      this.motes.push({
        x: Math.random(),
        y: Math.random(),
        r: 1.0 + Math.random() * 2.2,
        speedX: -0.008 - Math.random() * 0.014,
        speedY: -0.004 + Math.random() * 0.008,
        alpha: 0.14 + Math.random() * 0.34,
        phase: Math.random() * Math.PI * 2,
        tint: i % 5 === 0 ? 'fire' : i % 5 === 1 ? 'ice' : 'neutral',
      });
    }
  }

  public render(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    dpr: number,
    state: RenderFrameState
  ): void {
    const { world, theme } = { world: state.world, theme: state.world.theme };
    ctx.save();
    ctx.scale(dpr, dpr);

    // 1. Atmospheric world sky backdrop
    this.drawBackground(ctx, width, height, theme, state.beatPulse, state.nowMs, state.reducedMotion);

    // Compute responsive camera zoom so tiles look balanced on any viewport
    const minDim = Math.min(width, height);
    const baseZoom = Math.max(0.68, Math.min(1.18, minDim / 680));
    const pulseZoom = state.reducedMotion ? 0 : state.beatPulse * 0.018;
    const zoom = (state.isTitlePreview ? baseZoom * 0.92 : baseZoom) * (1 + pulseZoom);

    // Center camera slightly right-of-center during gameplay for generous upcoming lookahead
    const screenCenterX = state.isTitlePreview ? width * 0.5 : width * 0.46;
    const screenCenterY = state.isTitlePreview ? height * 0.42 : height * 0.52;

    ctx.save();
    ctx.translate(screenCenterX + state.shakeX, screenCenterY + state.shakeY);
    ctx.scale(zoom, zoom);
    ctx.translate(-state.cameraX, -state.cameraY);

    // 2. Subtle geometric orbital field rings anchored softly around pivot
    this.drawOrbitField(ctx, state, theme);

    // 3. Track tiles (back-to-front so upcoming joints layer cleanly)
    this.drawTrack(ctx, state, theme);

    // 4. Orbital sightline & sweep arc to next tile
    if (!state.failed && state.pivotIndex < state.tiles.length - 1) {
      this.drawOrbitRingAndArc(ctx, state, theme);
    }

    // 5. Ripples underneath planets
    this.drawRipples(ctx, state.ripples);

    // 6. Comet trails for Fire and Ice planets
    this.drawTrail(ctx, state.fireTrail, theme.fireCore, theme.fireGlow, PLANET_RADIUS * 0.72);
    this.drawTrail(ctx, state.iceTrail, theme.iceCore, theme.iceGlow, PLANET_RADIUS * 0.72);

    // 7. Dual planets + subtle energy tether
    if (!state.failed) {
      this.drawTether(ctx, state.pivotX, state.pivotY, state.orbitX, state.orbitY, theme);
      const firePos = state.pivotIsFire
        ? { x: state.pivotX, y: state.pivotY }
        : { x: state.orbitX, y: state.orbitY };
      const icePos = state.pivotIsFire
        ? { x: state.orbitX, y: state.orbitY }
        : { x: state.pivotX, y: state.pivotY };

      // Draw orbiting planet on top so active motion pops sharply
      if (state.pivotIsFire) {
        this.drawPlanet(ctx, firePos.x, firePos.y, true, theme, state.beatPulse, state.nowMs);
        this.drawPlanet(ctx, icePos.x, icePos.y, false, theme, state.beatPulse, state.nowMs);
      } else {
        this.drawPlanet(ctx, icePos.x, icePos.y, false, theme, state.beatPulse, state.nowMs);
        this.drawPlanet(ctx, firePos.x, firePos.y, true, theme, state.beatPulse, state.nowMs);
      }
    }

    // 8. Hit & shatter particles
    this.drawParticles(ctx, state.particles);

    // 9. Countdown label floating right above the starting orbit ring
    if (state.countdownLabel && !state.isTitlePreview) {
      this.drawCountdown(ctx, state.pivotX, state.pivotY, state.countdownLabel, state.countdownProgress);
    }

    // 10. Floating timing judgments beside struck tiles
    this.drawFloatingTexts(ctx, state.floatingTexts, state.nowMs);

    ctx.restore();

    // Subtle vignette framing to focus attention cleanly on the active track
    const vignette = ctx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      Math.min(width, height) * 0.28,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.78
    );
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(5, 7, 13, 0.58)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);

    ctx.restore();

    // Unused variable guard
    void world;
  }

  private drawBackground(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    theme: WorldTheme,
    beatPulse: number,
    nowMs: number,
    reducedMotion: boolean
  ): void {
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, theme.bgTop);
    grad.addColorStop(1, theme.bgBottom);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Luminous soft horizon glow pulsing gently on beats
    const glowRadius = Math.max(width, height) * (0.58 + (reducedMotion ? 0 : beatPulse * 0.04));
    const glow = ctx.createRadialGradient(
      width * 0.52,
      height * 0.48,
      0,
      width * 0.52,
      height * 0.48,
      glowRadius
    );
    glow.addColorStop(0, theme.horizonGlow);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);

    // Ambient drifting dust motes
    const t = nowMs * 0.001;
    for (let i = 0; i < this.motes.length; i++) {
      const m = this.motes[i];
      const mx = (((m.x + t * m.speedX) % 1) + 1) % 1;
      const my = (((m.y + t * m.speedY) % 1) + 1) % 1;
      const twinkle = 0.72 + 0.28 * Math.sin(t * 1.4 + m.phase);
      const a = m.alpha * twinkle * (1 + beatPulse * 0.25);

      ctx.beginPath();
      ctx.arc(mx * width, my * height, m.r, 0, Math.PI * 2);
      if (m.tint === 'fire') {
        ctx.fillStyle = `rgba(255, 160, 102, ${a.toFixed(3)})`;
      } else if (m.tint === 'ice') {
        ctx.fillStyle = `rgba(148, 224, 255, ${a.toFixed(3)})`;
      } else {
        ctx.fillStyle = `rgba(226, 232, 240, ${(a * 0.7).toFixed(3)})`;
      }
      ctx.fill();
    }
  }

  private drawOrbitField(
    ctx: CanvasRenderingContext2D,
    state: RenderFrameState,
    theme: WorldTheme
  ): void {
    // Delicate background coordinate circle centered softly behind the camera
    ctx.save();
    ctx.strokeStyle = theme.gridAccent;
    ctx.lineWidth = 1;
    const baseR = TILE_SPACING * (1.9 + (state.reducedMotion ? 0 : state.beatPulse * 0.08));
    ctx.beginPath();
    ctx.arc(state.pivotX, state.pivotY, baseR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.setLineDash([4, 12]);
    ctx.arc(state.pivotX, state.pivotY, baseR * 1.55, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawTrack(
    ctx: CanvasRenderingContext2D,
    state: RenderFrameState,
    theme: WorldTheme
  ): void {
    const { tiles, pivotIndex } = state;
    const startIdx = Math.max(0, pivotIndex - 10);
    const endIdx = Math.min(tiles.length - 1, pivotIndex + 16);

    // Layer 1: Soft under-shadow / beveled rim along connected segments
    for (let i = startIdx; i < endIdx; i++) {
      const a = tiles[i];
      const b = tiles[i + 1];
      const dist = i - pivotIndex;
      const alpha = this.tileAlpha(dist, state.isTitlePreview);
      if (alpha <= 0.02) continue;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Offset shadow depth
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.36)';
      ctx.lineWidth = TRACK_HALF_WIDTH * 2 + 6;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y + 6);
      ctx.lineTo(b.x, b.y + 6);
      ctx.stroke();

      // Outer crisp edge
      const isActiveSeg = i === pivotIndex && !state.failed;
      ctx.strokeStyle = isActiveSeg ? theme.tileActive : theme.tileEdge;
      ctx.lineWidth = TRACK_HALF_WIDTH * 2 + (isActiveSeg ? 5 : 3);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      ctx.restore();
    }

    // Layer 2: Inner smooth deck surface
    for (let i = startIdx; i < endIdx; i++) {
      const a = tiles[i];
      const b = tiles[i + 1];
      const dist = i - pivotIndex;
      const alpha = this.tileAlpha(dist, state.isTitlePreview);
      if (alpha <= 0.02) continue;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.lineCap = 'round';

      const isPassed = i < pivotIndex;
      ctx.strokeStyle = isPassed ? theme.tileHit : theme.tileFill;
      ctx.lineWidth = TRACK_HALF_WIDTH * 2 - 2;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      // Subtle center guide line
      ctx.strokeStyle = isPassed ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      ctx.restore();
    }

    // Layer 3: Individual tile markers, center sockets, swirl / speed glyphs & finish beacon
    for (let i = startIdx; i <= endIdx; i++) {
      const tile = tiles[i];
      const dist = i - pivotIndex;
      const alpha = this.tileAlpha(dist, state.isTitlePreview);
      if (alpha <= 0.02) continue;

      const isNextTarget = i === pivotIndex + 1 && !state.isTitlePreview;
      const isFinish = i === tiles.length - 1;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(tile.x, tile.y);

      if (isNextTarget && !state.failed) {
        // Gentle luminous highlight on the exact next landing tile
        const glowR = TRACK_HALF_WIDTH + 9 + state.beatPulse * 5;
        const g = ctx.createRadialGradient(0, 0, 8, 0, 0, glowR);
        g.addColorStop(0, theme.tileActive + '55');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, glowR, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = theme.tileActive;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, 0, 15.5, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Tile center socket dot
      if (tile.hitState === 'hit') {
        ctx.fillStyle = 'rgba(255,255,255,0.28)';
        ctx.beginPath();
        ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (tile.hitState === 'missed') {
        ctx.fillStyle = '#F87171';
        ctx.beginPath();
        ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = isNextTarget ? '#FFFFFF' : 'rgba(255,255,255,0.34)';
        ctx.beginPath();
        ctx.arc(0, 0, isNextTarget ? 5.5 : 4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Checkpoint notch
      if (tile.checkpoint && !isFinish) {
        ctx.save();
        ctx.strokeStyle = '#34D399';
        ctx.lineWidth = 2;
        ctx.rotate(Math.PI / 4);
        ctx.strokeRect(-14, -14, 28, 28);
        ctx.restore();
      }

      // Swirl reversal glyph (iconic twin-arrow ring showing new direction!)
      if (tile.reverse) {
        this.drawSwirlGlyph(ctx, tile.direction, state.nowMs);
      }

      // Speed change glyph (faster = amber double chevron, slower = glacial wave chevron)
      if (tile.speedChange !== 'none') {
        this.drawSpeedGlyph(ctx, tile.speedChange, tile.outAngle);
      }

      // Finish beacon
      if (isFinish) {
        const pulse = 1 + 0.1 * Math.sin(state.nowMs * 0.006);
        ctx.strokeStyle = '#FDE047';
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.arc(0, 0, 22 * pulse, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = 'rgba(253, 224, 71, 0.22)';
        ctx.beginPath();
        ctx.arc(0, 0, 18, 0, Math.PI * 2);
        ctx.fill();

        // Crisp 4-point star
        ctx.fillStyle = '#FEF08A';
        ctx.beginPath();
        for (let p = 0; p < 8; p++) {
          const r = p % 2 === 0 ? 11 : 4.2;
          const ang = (p * Math.PI) / 4 + state.nowMs * 0.001;
          const px = Math.cos(ang) * r;
          const py = Math.sin(ang) * r;
          if (p === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      }

      ctx.restore();
    }
  }

  private drawSwirlGlyph(ctx: CanvasRenderingContext2D, newDir: 1 | -1, nowMs: number): void {
    const color = newDir === 1 ? '#FB7185' : '#38BDF8';
    const spin = nowMs * 0.0028 * newDir;

    ctx.save();
    ctx.rotate(spin);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';

    for (let k = 0; k < 2; k++) {
      const base = k * Math.PI;
      ctx.beginPath();
      ctx.arc(0, 0, 15, base + 0.25, base + Math.PI - 0.55);
      ctx.stroke();

      // Tiny arrow tip indicating exact spin direction
      const tipAngle = newDir === 1 ? base + Math.PI - 0.55 : base + 0.25;
      const tx = Math.cos(tipAngle) * 15;
      const ty = Math.sin(tipAngle) * 15;
      const tangent = tipAngle + (newDir === 1 ? Math.PI / 2 : -Math.PI / 2);

      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx - Math.cos(tangent - 0.55) * 6, ty - Math.sin(tangent - 0.55) * 6);
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx - Math.cos(tangent + 0.55) * 6, ty - Math.sin(tangent + 0.55) * 6);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawSpeedGlyph(
    ctx: CanvasRenderingContext2D,
    kind: 'faster' | 'slower',
    outAngle: number
  ): void {
    const isFast = kind === 'faster';
    ctx.save();
    ctx.translate(0, -34);

    // Subtle crisp floating chevron badge (compact symbol directly over tile)
    ctx.fillStyle = isFast ? 'rgba(245, 158, 11, 0.2)' : 'rgba(96, 165, 250, 0.2)';
    ctx.strokeStyle = isFast ? '#FBBF24' : '#60A5FA';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(-14, -9, 28, 18, 5);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = isFast ? '#FDE68A' : '#BFDBFE';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const dir = isFast ? 1 : -1;
    for (const ox of [-4, 3]) {
      ctx.beginPath();
      ctx.moveTo(ox - 2.5 * dir, -4);
      ctx.lineTo(ox + 2.5 * dir, 0);
      ctx.lineTo(ox - 2.5 * dir, 4);
      ctx.stroke();
    }
    ctx.restore();
    void outAngle;
  }

  private drawOrbitRingAndArc(
    ctx: CanvasRenderingContext2D,
    state: RenderFrameState,
    theme: WorldTheme
  ): void {
    const currentTile = state.tiles[state.pivotIndex];
    const dir = currentTile.direction;
    const targetAngle = currentTile.toAngle;

    ctx.save();
    // Hairline orbital circle around current pivot
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1.25;
    ctx.setLineDash([3, 7]);
    ctx.beginPath();
    ctx.arc(state.pivotX, state.pivotY, TILE_SPACING, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Active sweep guide arc from orbiting planet to exact target tile angle
    const orbColor = state.pivotIsFire ? theme.iceGlow : theme.fireGlow;
    ctx.strokeStyle = orbColor + '66';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    const sweepEnd = targetAngle;
    const startNorm = state.orbitAngle;
    const anticlockwise = dir === -1;

    // Only draw remaining short arc when within 1 full turn so countdown stays super clean
    let rem = ((sweepEnd - startNorm) * dir) % (Math.PI * 2);
    if (rem < 0) rem += Math.PI * 2;
    if (rem > 0.04 && rem < Math.PI * 1.98) {
      ctx.arc(state.pivotX, state.pivotY, TILE_SPACING, startNorm, sweepEnd, anticlockwise);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawTether(
    ctx: CanvasRenderingContext2D,
    px: number,
    py: number,
    ox: number,
    oy: number,
    theme: WorldTheme
  ): void {
    const grad = ctx.createLinearGradient(px, py, ox, oy);
    grad.addColorStop(0, theme.fireGlow + '55');
    grad.addColorStop(1, theme.iceGlow + '55');

    ctx.save();
    ctx.strokeStyle = grad;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(ox, oy);
    ctx.stroke();
    ctx.restore();
  }

  private drawTrail(
    ctx: CanvasRenderingContext2D,
    trail: TrailPoint[],
    core: string,
    glow: string,
    maxRadius: number
  ): void {
    if (trail.length < 2) return;
    ctx.save();
    for (let i = 1; i < trail.length; i++) {
      const p0 = trail[i - 1];
      const p1 = trail[i];
      const t = i / trail.length; // 0 (oldest) -> 1 (newest)
      const alpha = t * t * 0.42;
      ctx.strokeStyle = i > trail.length * 0.55 ? core : glow;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = maxRadius * 2 * t * 0.85;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawPlanet(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    isFire: boolean,
    theme: WorldTheme,
    beatPulse: number,
    nowMs: number
  ): void {
    const core = isFire ? theme.fireCore : theme.iceCore;
    const glow = isFire ? theme.fireGlow : theme.iceGlow;
    const r = PLANET_RADIUS * (1 + beatPulse * 0.08);
    const shimmer = 1 + 0.05 * Math.sin(nowMs * 0.008 + (isFire ? 0 : Math.PI));

    ctx.save();
    ctx.translate(x, y);

    // Outer atmospheric halo
    const haloR = r * 2.45 * shimmer;
    const halo = ctx.createRadialGradient(0, 0, r * 0.35, 0, 0, haloR);
    halo.addColorStop(0, core + '80');
    halo.addColorStop(0.45, glow + '2E');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, haloR, 0, Math.PI * 2);
    ctx.fill();

    // Soft sphere shading
    const sphere = ctx.createRadialGradient(-r * 0.28, -r * 0.28, r * 0.1, 0, 0, r);
    if (isFire) {
      sphere.addColorStop(0, '#FFF1D6');
      sphere.addColorStop(0.32, '#FFB04A');
      sphere.addColorStop(0.75, core);
      sphere.addColorStop(1, '#B82914');
    } else {
      sphere.addColorStop(0, '#F0FAFF');
      sphere.addColorStop(0.32, '#99E6FF');
      sphere.addColorStop(0.75, core);
      sphere.addColorStop(1, '#0C5CA8');
    }
    ctx.fillStyle = sphere;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    // Crisp rim highlight
    ctx.strokeStyle = isFire ? 'rgba(255, 228, 180, 0.72)' : 'rgba(215, 244, 255, 0.78)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, r - 0.8, 0, Math.PI * 2);
    ctx.stroke();

    // Tiny subtle inner crest mark (distinguishes Fire vs Ice even for color-blind players)
    ctx.fillStyle = isFire ? 'rgba(255,255,255,0.65)' : 'rgba(255,255,255,0.75)';
    if (isFire) {
      // Inner flame/sun ring
      ctx.beginPath();
      ctx.arc(-r * 0.26, -r * 0.26, r * 0.2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Inner crisp ice diamond glint
      ctx.save();
      ctx.translate(-r * 0.24, -r * 0.24);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-r * 0.16, -r * 0.16, r * 0.32, r * 0.32);
      ctx.restore();
    }

    ctx.restore();
  }

  private drawRipples(ctx: CanvasRenderingContext2D, ripples: Ripple[]): void {
    for (const r of ripples) {
      if (r.alpha <= 0.01) continue;
      ctx.save();
      ctx.globalAlpha = r.alpha;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.lineWidth;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D, particles: Particle[]): void {
    for (const p of particles) {
      if (p.alpha <= 0.01) continue;
      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.translate(p.x, p.y);
      ctx.fillStyle = p.color;
      if (p.shape === 'shard') {
        const ang = Math.atan2(p.vy, p.vx);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(p.size * 1.4, 0);
        ctx.lineTo(-p.size, p.size * 0.55);
        ctx.lineTo(-p.size, -p.size * 0.55);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawCountdown(
    ctx: CanvasRenderingContext2D,
    px: number,
    py: number,
    label: string,
    progress: number
  ): void {
    const scale = 1.24 - 0.24 * Math.min(1, progress * 2.4);
    const alpha = label === 'Go' ? Math.max(0, 1 - progress * 1.1) : 1;

    ctx.save();
    ctx.translate(px, py - TILE_SPACING - 52);
    ctx.scale(scale, scale);
    ctx.globalAlpha = alpha;
    ctx.font = '700 44px "Bricolage Grotesque", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.fillText(label, 0, 3);
    ctx.fillStyle = label === 'Go' ? '#FDE047' : '#F8FAFC';
    ctx.fillText(label, 0, 0);
    ctx.restore();
  }

  private drawFloatingTexts(
    ctx: CanvasRenderingContext2D,
    items: FloatingText[],
    nowMs: number
  ): void {
    for (const item of items) {
      const age = (nowMs - item.createdAt) / item.duration;
      if (age < 0 || age >= 1) continue;
      const easeOut = 1 - Math.pow(1 - age, 3);
      const alpha = age < 0.15 ? age / 0.15 : 1 - (age - 0.15) / 0.85;
      const y = item.y - 36 - easeOut * 28;

      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      ctx.font = '700 17px "Bricolage Grotesque", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillText(item.text, item.x, y + 1.5);
      ctx.fillStyle = item.color;
      ctx.fillText(item.text, item.x, y);

      if (item.subtext) {
        ctx.font = '500 11px "JetBrains Mono", ui-monospace, monospace';
        ctx.fillStyle = 'rgba(241, 245, 249, 0.82)';
        ctx.fillText(item.subtext, item.x, y + 17);
      }

      ctx.restore();
    }
  }

  private tileAlpha(distFromPivot: number, isTitlePreview: boolean): number {
    if (isTitlePreview) {
      if (distFromPivot < -8) return 0;
      if (distFromPivot < 0) return Math.max(0, 1 + distFromPivot / 8) * 0.65;
      if (distFromPivot > 12) return Math.max(0, 1 - (distFromPivot - 12) / 6) * 0.65;
      return 0.65;
    }
    if (distFromPivot < -8) return 0;
    if (distFromPivot < -2) return Math.max(0.08, 1 + (distFromPivot + 2) / 6) * 0.55;
    if (distFromPivot < 0) return 0.68;
    if (distFromPivot > 11) return Math.max(0, 1 - (distFromPivot - 11) / 5);
    return 1;
  }
}
