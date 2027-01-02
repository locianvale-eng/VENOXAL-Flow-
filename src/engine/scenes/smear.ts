/**
 * Motion blur of a moving map in one pass: every dot is the mean of the picture along the way the ground takes while the shutter is
 * open. Only the ground is blurred; names, pins and lines that stand on the map stay sharp. About a tenth of the cost of drawing
 * the map several times.
 */
import { shiftOf, type Shift } from '../living';
import { groundAt, mapView, type MapView } from './mapView';
import type { Cam } from '../mapCamera';

/** part of a frame (1/30 s) the shutter is open before and after the frame */
export const OPEN = 0.3 / 30;
const D = Math.PI / 180, flat = (m: Shift, x: number, y: number): [number, number] => { const w = m[6] * x + m[7] * y + m[8]; return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w]; };
/** how the picture `v` moves to the cameras just before and after it, or null when it hardly moves (longest way in px at 1080) */
export function smearOf(v: MapView, near: [Cam, Cam], least = 2.5): [Shift, Shift] | null {
  const box = { x: v.ox, y: v.oy, w: 0, h: 0 }, spots: [number, number][] = [[0.15, 0.5], [0.85, 0.5], [0.1, 0.95], [0.9, 0.95]].map(([x, y]) => [x * v.W, y * v.H]);
  const to = near.map((c): Shift | null => {
    if (v.kind !== 'flat') { const s = 2 ** (c.zoom - v.cam.zoom), dx = -(((c.lon - v.cam.lon + 540) % 360) - 180) * Math.cos(v.cam.lat * D) * v.R * D, dy = (c.lat - v.cam.lat) * v.R * D; const turn = (c.roll ?? 0) * D, by = turn - (v.cam.roll ?? 0) * D, C = s * Math.cos(by), S = s * Math.sin(by), X = dx * Math.cos(turn) + dy * Math.sin(turn), Y = dy * Math.cos(turn) - dx * Math.sin(turn); return [C, S, v.ox - C * v.ox - S * v.oy + X, -S, C, v.oy + S * v.ox - C * v.oy + Y, 0, 0, 1]; }
    const w = mapView('flat', c.bank ? { ...c, bank: 0 } : c, v.W, v.H, box), q = spots.map(([x, y]) => w.at(groundAt(v, x, y))); return q.every((p) => p && p.every(Number.isFinite)) ? shiftOf(spots, q as [number, number][]) : null;
  }); if (!to[0] || !to[1]) return null;
  const far = Math.max(...[...spots, [v.W / 2, v.H * 0.3] as [number, number]].map(([x, y]) => { const a = flat(to[0]!, x, y), b = flat(to[1]!, x, y); return Math.hypot(a[0] - b[0], a[1] - b[1]); })) * (1080 / Math.min(v.W, v.H));
  return far >= least && far < 400 ? (to as [Shift, Shift]) : null;
}

const VS = '#version 300 es\nin vec2 p; void main(){ gl_Position=vec4(p,0.,1.); }', FS = `#version 300 es
precision highp float; uniform sampler2D uPic; uniform vec2 uRes; uniform mat3 uA,uB; out vec4 o;
vec2 go(mat3 m,vec2 s){ vec3 q=m*vec3(s,1.); return q.z>.05?q.xy/q.z:s; }
void main(){ vec2 s=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y),a=go(uA,s),b=go(uB,s); float l=length(a-b); if(l>120.){ vec2 m=(a+b)*.5; a=m+(a-m)*120./l; b=m+(b-m)*120./l; l=120.; } int n=int(clamp(l/2.5,1.,14.)); vec3 c=vec3(0.);
  float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); if(n<2){ o=texelFetch(uPic,ivec2(gl_FragCoord.x,s.y),0); return; }
  for(int i=0;i<n;i++) c+=textureLod(uPic,clamp(mix(a,b,(float(i)+j)/float(n)),vec2(.5),uRes-.5)/uRes,0.).rgb; o=vec4(c/float(n),1.); }`;
let gl: WebGL2RenderingContext | null = null, prog: WebGLProgram;
export function smear(pic: HTMLCanvasElement, [a, b]: [Shift, Shift]): HTMLCanvasElement {
  if (!gl) {
    const g = document.createElement('canvas').getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true }); if (!g) return pic; gl = g;
    const sh = (t: number, s: string) => { const q = g.createShader(t)!; g.shaderSource(q, s); g.compileShader(q); if (!g.getShaderParameter(q, g.COMPILE_STATUS)) throw new Error('motion blur shader: ' + g.getShaderInfoLog(q)); return q; };
    prog = g.createProgram()!; g.attachShader(prog, sh(g.VERTEX_SHADER, VS)); g.attachShader(prog, sh(g.FRAGMENT_SHADER, FS)); g.linkProgram(prog); g.useProgram(prog);
    g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW); const l = g.getAttribLocation(prog, 'p'); g.enableVertexAttribArray(l); g.vertexAttribPointer(l, 2, g.FLOAT, false, 0, 0);
    g.bindTexture(g.TEXTURE_2D, g.createTexture()); for (const [k, x] of [[g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE], [g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR]]) g.texParameteri(g.TEXTURE_2D, k, x);
  }
  const c = gl.canvas as HTMLCanvasElement, W = pic.width, H = pic.height; if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } gl.viewport(0, 0, W, H);
  const mat = (n: string, m: Shift) => gl!.uniformMatrix3fv(gl!.getUniformLocation(prog, n), true, m); mat('uA', a); mat('uB', b); gl.uniform2f(gl.getUniformLocation(prog, 'uRes'), W, H);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, pic); gl.drawArrays(gl.TRIANGLES, 0, 3); return c;
}
