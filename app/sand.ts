// 砂鉄。細かい粒が磁石のまわりに集まり、引かれている所だけに橋がかかる。
// 余白を広く残し、粒の形は不ぞろいにする。同じ大きさの線を敷き詰めると、毛の群れに見えてしまう。
// 粒の置き場所は GPU の頂点の計算だけで決める。WebGL が使えない環境では、砂鉄なしで残りの画面がそのまま働く。

const POLES = 6;
const BOXES = 14;
const STEP = 3; // STEP は粒を撒く間隔(px)
const VERT = `precision highp float;
attribute vec2 seed; attribute vec4 dice;
uniform vec2 size; uniform float dpr, twist; uniform vec4 me; uniform vec4 pole[${POLES}]; uniform vec4 box[${BOXES}]; uniform float reach[${POLES}];
varying vec2 way; varying vec2 grain; varying float blue; varying float wide;
void main() {
  vec2 p = seed, d = p - me.xy, f = d / (dot(d, d) + 1.) * me.w;
  float r0 = length(d), s = atan(d.y, d.x) * me.w, phi = log(r0 + 1.) * me.w, near = exp(-max(0., r0 - me.z) / 34.) * .95, keep = near + exp(-max(0., r0 - me.z) / 110.) * .06;
  blue = 0.;
  for (int i = 0; i < ${POLES}; i++) if (pole[i].z > 0.) {
    vec2 q = pole[i].xy - p; float r = length(q);
    f += q / (r * r + 1.) * pole[i].z; s -= atan(-q.y, -q.x) * pole[i].z; phi -= log(r + 1.) * pole[i].z;
    keep = max(keep, exp(-max(0., r - reach[i] - 9.) / 17.) * .5 * min(1., pole[i].z));
    // 引かれている分だけ、案とのあいだに粒の橋がかかる
    vec2 l = pole[i].xy - me.xy; float k = clamp(dot(d, l) / (dot(l, l) + 1.), 0., 1.), off = distance(p, me.xy + l * k), w = 26. + 46. * sin(k * 3.1416), n = pole[i].w, bridge = exp(-off * off / (w * w)) * n;
    keep = max(keep, bridge * .62); blue = max(blue, step(.1 + dice.w * .5, bridge));
    if (reach[i] > 0. && r < reach[i] + 8.) keep = 0.;
  }
  // 粒は磁力線の上に寄りやすい。Strange を上げると、線ごと渦を巻く
  float c = cos(twist), n = sin(twist), m = length(f) + 1e-6, gap = exp2(floor(log2(m * 15.))), line = (c * s + n * phi) / gap;
  keep *= .22 + .78 * pow(.5 + .5 * cos(line * 6.2832), 2.);
  if (r0 < me.z + 1. || dice.z > keep) keep = 0.;
  for (int i = 0; i < ${BOXES}; i++) if (box[i].z > 0.) { vec2 q = abs(p - box[i].xy) - box[i].zw; if (max(q.x, q.y) < 3. + dice.x * 7.) keep = 0.; }
  way = mat2(c, n, -n, c) * f / m;
  float big = dice.x * dice.x;
  grain = vec2(.65 + big * 1.9, .45 + dice.y * .55) * dpr; wide = 2. * grain.x + 2.;
  gl_PointSize = wide;
  gl_Position = keep > 0. ? vec4(p.x / size.x * 2. - 1., 1. - p.y / size.y * 2., 0., 1.) : vec4(2., 2., 2., 1.);
}`;
const FRAG = `precision highp float;
varying vec2 way; varying vec2 grain; varying float blue; varying float wide;
uniform vec3 ink, hot;
void main() {
  vec2 q = (gl_PointCoord - .5) * wide, a = abs(vec2(dot(q, way), dot(q, vec2(-way.y, way.x))));
  // 角の立ったかけら。ぼかすのは縁の 1 画素だけ
  float on = clamp(grain.x - a.x - a.y * .4 + .5, 0., 1.) * clamp(grain.y - a.y + .5, 0., 1.);
  gl_FragColor = vec4(mix(ink, hot, blue) * on, on);
}`;

/** 砂鉄を引くもの [x, y, 強さ, 近さ, 半径] */
export type Pole = [x: number, y: number, pull: number, near: number, reach: number];
/** 文字を置くために空ける所 [中心 x, y, 幅の半分, 高さの半分] */
export type Gap = [x: number, y: number, halfWidth: number, halfHeight: number];
interface Scene {
  /** 中央の円 [x, y, 半径] */
  me: [x: number, y: number, radius: number];
  poles: Pole[];
  boxes: Gap[];
  ink: string;
  hot: string;
  /** 渦の強さ */
  twist?: number;
}

export class Sand {
  private readonly canvas: HTMLCanvasElement;
  /** 描けない環境では null */
  private gl: WebGLRenderingContext | null;
  private getUniform: (name: string) => WebGLUniformLocation | null = () => null;
  private count = 0;
  /** 粒を撒いたときの画面の広さ */
  private sown = '';
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = (this.gl = canvas.getContext('webgl', { antialias: false, alpha: true }));
    if (!gl) return;
    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault();
      this.gl = null;
    });
    const pg = gl.createProgram();
    const makeShader = (type: GLenum, src: string) => {
      const s = gl.createShader(type);
      if (!s) return; // 文脈を失っている。下の LINK_STATUS で分かる
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(pg, s);
    };
    makeShader(gl.VERTEX_SHADER, VERT);
    makeShader(gl.FRAGMENT_SHADER, FRAG);
    gl.linkProgram(pg);
    if (!gl.getProgramParameter(pg, gl.LINK_STATUS)) {
      console.warn('The field cannot be drawn', gl.getProgramInfoLog(pg));
      this.gl = null;
      return;
    }
    gl.useProgram(pg);
    const spots: Record<string, WebGLUniformLocation | null> = {};
    this.getUniform = n => (spots[n] ??= gl.getUniformLocation(pg, n));
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    const inputs: [name: string, count: number, at: number][] = [
      ['seed', 2, 0],
      ['dice', 4, 8],
    ];
    inputs.forEach(([n, k, at]) => {
      const i = gl.getAttribLocation(pg, n);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, k, gl.FLOAT, false, 24, at);
    });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** 粒を撒く。画面の広さが変わったときだけ */
  private scatter(gl: WebGLRenderingContext, w: number, h: number): void {
    const cols = Math.ceil(w / STEP);
    const rows = Math.ceil(h / STEP);
    const count = cols * rows;
    const out = new Float32Array(count * 6);
    /** 決まった種から順に作る乱数。一つ前の値から次を作る */
    const dice = new Uint32Array(out.length + 1).fill(9, 0, 1);
    for (let i = 0; i < out.length; i++) {
      dice[i + 1] = Math.imul(dice[i], 1664525) + 1013904223;
      const v = dice[i + 1] / 4294967296;
      const grain = Math.floor(i / 6);
      const k = i % 6;
      // 頭の二つは置き場所、残りの四つは粒ごとの乱数
      out[i] = k > 1 ? v : ((k ? Math.floor(grain / cols) : grain % cols) + v * 1.6) * STEP;
    }
    gl.bufferData(gl.ARRAY_BUFFER, out, gl.STATIC_DRAW);
    this.count = count;
    this.sown = `${w}/${h}`;
  }

  draw({ me, poles, boxes, ink, hot, twist = 0 }: Scene): void {
    const { gl, canvas, getUniform } = this;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const d = Math.min(2, devicePixelRatio || 1);
    if (!gl || !w || !h) return;
    if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) {
      canvas.width = Math.round(w * d);
      canvas.height = Math.round(h * d);
    }
    if (this.sown !== `${w}/${h}`) this.scatter(gl, w, h);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const flatten = (list: number[][], n: number, k: number) => {
      const out = new Float32Array(n * k);
      list.slice(0, n).forEach((v, i) => out.set(v.slice(0, k), i * k));
      return out;
    };
    const parseRgb = (c: string): [number, number, number] => {
      const v = parseInt(c.slice(1, 7), 16);
      return [(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
    };
    gl.uniform2f(getUniform('size'), w, h);
    gl.uniform1f(getUniform('dpr'), d);
    gl.uniform1f(getUniform('twist'), twist);
    gl.uniform4f(
      getUniform('me'),
      ...me,
      Math.max(
        0.8,
        poles.reduce((a, p) => a + p[2], 0),
      ),
    );
    gl.uniform4fv(getUniform('pole'), flatten(poles, POLES, 4));
    gl.uniform1fv(
      getUniform('reach'),
      flatten(
        poles.map(p => [p[4]]),
        POLES,
        1,
      ),
    );
    gl.uniform4fv(getUniform('box'), flatten(boxes, BOXES, 4));
    gl.uniform3f(getUniform('ink'), ...parseRgb(ink));
    gl.uniform3f(getUniform('hot'), ...parseRgb(hot));
    gl.drawArrays(gl.POINTS, 0, this.count);
  }
}
