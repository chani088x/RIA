// 고개 돌리기의 계산. 머리를 앞뒤 깊이가 있는 덩어리로 보고 돌렸을 때 한 점이 화면에서 얼마나 옮겨 가는지 잰다.
// 깊이의 단위는 보이는 얼굴의 폭(face)이고, 값은 .agents/skills/live2d-angle-depth에서 왔다. 실제 머리보다 납작하다: 그대로 돌리면 이목구비가 얼굴 밖으로 나간다.
// 얼굴은 윤곽까지 함께 가고(0.3) 가운데가 조금 더 간다(0.48). 윤곽을 제자리에 두고 이목구비만 밀면 얼굴이 움푹 들어가 보인다. 정수리는 조금 따라가고 목덜미와 긴 머리끝은 반대로 간다: 그래서 뒷머리가 드러난다
'use strict';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), slope = (v, a, b) => { const k = clamp((v - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); }, mix = (a, b, k) => a + (b - a) * k, dome = x => Math.max(0, 1 - Math.abs(x) ** 1.5);
// 정면을 보는 머리에서 (옆 X, 눈높이에서 위 V)에 있는 점의 깊이. top: 정수리의 V
const FRONT = {
  얼굴: (X, V, top) => { const x = Math.abs(X), z = x < .5 ? .3 + .18 * dome(x / .5) * (1 - .3 * slope(-V, .35, .75)) : .3 * (1 - slope(x, .6, 1)); return mix(z, Math.min(z, .14), slope(V, .35, top)); }, // 턱은 입보다 덜 나와 있다
  앞머리: (X, V, top) => mix(.31 + .2 * dome(X / .5), .14, slope(V, .45, top)) - .12 * slope(-V, .6, 1.6), // 이마 앞에 떠 있다. 귀 앞으로 내려온 가닥은 볼과 같이 간다
  귀: () => .05, // 머리의 옆면 가운데에 있다: 고개를 돌리면 먼 쪽 귀는 볼 뒤로 숨고 가까운 쪽 귀는 드러난다
};
// at: 머리의 가운데(눈높이), face: 보이는 얼굴의 폭, w와 h: 가운데에서 머리의 옆 끝과 정수리까지, tilt: 얼굴이 기운 각도, yaw와 pitch: 끝까지 돌린 각도(라디안)
// lean: 얼굴의 중심선(미간~입~턱)이 머리 가운데에서 옆으로 치우친 거리. 비스듬히 그린 얼굴은 이미 그만큼 돌아가 있다
module.exports = ({ at: [ox, oy], face, w, h, tilt = 0, yaw, pitch = 0, lean = 0 }) => {
  const c = Math.cos(tilt), s = Math.sin(tilt), top = h / face, wide = w / face, s0 = clamp(lean / face / .46, -.7, .7), c0 = Math.sqrt(1 - s0 * s0); // .46: 중심선의 평균 깊이. s0: 이미 돌아간 각도의 사인
  const flat = (x, y) => [((x - ox) * c + (y - oy) * s) / face, ((y - oy) * c - (x - ox) * s) / face];
  // 이미 돌아간 그림의 (u, v)에 보이는 점의 깊이: 돌렸을 때 u에 오는 X를 찾는다. .6: 머리를 납작하게 본 비율
  const at = (form, u, v) => { let a = -3, b = 3; for (let i = 0; i < 24; i++) { const X = (a + b) / 2; if (X * c0 + form(X, v, top) * s0 < u) a = X; else b = X; } return form(a, v, top) * c0 - .6 * a * s0; };
  const seen = form => ({ z: (u, v) => at(form, u, v), nod: (u, v) => (at(form, u, v) + form(0, v, top) * c0) / 2 });
  // z: 화면에서 본 깊이, hold: 이 사이는 좁아지지 않는다. 공이나 통(뒤통수, 모자)은 어느 쪽에서 보아도 윤곽이 같다: 안 보이던 옆이 돌아 나온다
  // nod: 위아래로 기울일 때 쓰는 깊이. 옆으로 갈수록 덜 가는 것을 반으로 줄인다: 그대로 두면 비스듬히 그린 얼굴에서 먼 쪽 눈꼬리만 남아 눈이 사나워진다
  const form = {
    얼굴: seen(FRONT.얼굴), 앞머리: seen(FRONT.앞머리), 귀: seen(FRONT.귀),
    뒷머리: { z: (u, v) => v > 0 ? mix(.02, .13, slope(v, .2, top)) : .02 - .1 * slope(-v, 0, .7) - .1 * slope(-v, .7, 2.5), hold: [-wide, wide] },
    모자: (l0, r0, b, t, l = Math.max(l0, -1.15 * wide), r = Math.min(r0, 1.15 * wide)) => ({ z: (u, v) => .06 + .3 * (r - l) * dome((2 * u - l - r) / (r - l)) * mix(1, .8, slope(v, b, t)), hold: [l, r] }), // 통이 굵을수록 앞면이 많이 나오고, 앞 챙이 가장 앞이다. 범위는 얼굴 폭 단위의 자리(flat의 값)이고, 머리 밖으로 길게 나간 장식은 통의 굵기에서 뺀다
  };
  // much(v): 이 높이가 도는 양(0~1). 돌지 않는 것에 이어진 쪽은 0에 가깝게 둔다
  // (x, y)의 점이 옮겨 가는 만큼. a: 옆으로 돌린 정도(-1 왼쪽 ~ 1 오른쪽), b: 위아래, f: form의 하나나 깊이(숫자)
  const shift = (x, y, [a, b = 0], f = form.얼굴) => {
    const { z, hold, nod = z, much } = typeof f === 'number' ? { z: () => f } : f, [u, v] = flat(x, y), g = much ? face * much(v) : face, d = z(u, v), S = Math.sin(yaw * a), C = Math.cos(yaw * a), P = Math.sin(pitch * b), Q = Math.cos(pitch * b), side = hold ? u - clamp(u, ...hold) : u;
    const du = (d * S - side * (1 - C)) * g, dv = ((nod(u, v) * C - .4 * side * S) * P - clamp(v, -.8, top) * (1 - Q)) * g; // 먼저 옆으로 돌리고 그대로 위아래로 기울인다: 비스듬히 보면 먼 쪽 눈이 덜 올라가서 눈선이 기운다
    return [du * c - dv * s, du * s + dv * c];
  };
  return { shift, flat, form, turned: Math.asin(s0) };
};
