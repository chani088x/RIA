// 뼈대 런타임의 계산 부분. runtime.js와 같은 식이므로 한쪽을 고치면 unity/test로 결과를 비교한다.
// UnityEngine을 쓰지 않아서 Unity 없이도 시험할 수 있다. 재생 중에는 메모리를 새로 잡지 않는다.
// 좌표는 에디터와 같다: 픽셀 단위, y축은 위쪽, 각도는 도.
using System;
using System.Collections.Generic;
using System.Linq;

namespace Bone2D
{
    // X = a*x + c*y + tx, Y = b*x + d*y + ty
    public struct Mat
    {
        public const double Rad = Math.PI / 180;
        public double a, b, c, d, x, y;
        public Mat(double a, double b, double c, double d, double x, double y) { this.a = a; this.b = b; this.c = c; this.d = d; this.x = x; this.y = y; }
        public static readonly Mat Ident = new Mat(1, 0, 0, 1, 0, 0);
        public static Mat From(double x, double y, double rot, double sx, double sy, double shx, double shy)
        {
            double u = (rot + shx) * Rad, v = (rot + 90 + shy) * Rad;
            return new Mat(Math.Cos(u) * sx, Math.Sin(u) * sx, Math.Cos(v) * sy, Math.Sin(v) * sy, x, y);
        }
        public static Mat operator *(in Mat p, in Mat l) => new Mat(
            p.a * l.a + p.c * l.b, p.b * l.a + p.d * l.b,
            p.a * l.c + p.c * l.d, p.b * l.c + p.d * l.d,
            p.a * l.x + p.c * l.y + p.x, p.b * l.x + p.d * l.y + p.y);
        public readonly double Det => a * d - b * c;
        public readonly double Dir => Math.Atan2(b, a) / Rad;
        public readonly double X(double px, double py) => a * px + c * py + x;
        public readonly double Y(double px, double py) => b * px + d * py + y;
        public readonly Mat Inv()
        {
            double k = Det;
            if (k == 0) k = 1e-12;
            return new Mat(d / k, -b / k, -c / k, a / k, (c * y - d * x) / k, (b * x - a * y) / k);
        }
        // 위치는 두고 방향만 돌린다
        public readonly Mat Spun(double deg)
        {
            double cs = Math.Cos(deg * Rad), sn = Math.Sin(deg * Rad);
            return new Mat(cs * a - sn * b, sn * a + cs * b, cs * c - sn * d, sn * c + cs * d, x, y);
        }
    }

    // ── 포즈 ──
    public sealed class Pose
    {
        public struct BonePose { public double x, y, rot, sx, sy, shx, shy; }
        public readonly BonePose[] bones;
        public readonly string[] att;
        public readonly double[][] color, deform; // deform은 변형이 없으면 null
        public readonly double[][][][] constraints;
        public int[] order; // null이면 슬롯 순서 그대로
        readonly double[][] buffer;
        readonly double[] tmp = new double[4];
        double[] wide = new double[0];

        public Pose(Data d)
        {
            bones = new BonePose[d.bones.Length];
            att = new string[d.slots.Length];
            color = d.slots.Select(_ => new double[4]).ToArray();
            deform = new double[d.slots.Length][];
            buffer = new double[d.slots.Length][];
            constraints = d.constraints.Select(g => g.Select(k => k.values.Select(v => new double[v.Length]).ToArray()).ToArray()).ToArray();
        }
        double[] Buffer(int slot, int n) => buffer[slot] != null && buffer[slot].Length == n ? buffer[slot] : buffer[slot] = new double[n];

        static double Bez(double a, double b, double s) => 3 * (1 - s) * (1 - s) * s * a + 3 * (1 - s) * s * s * b + s * s * s;
        static double Ease(Key k, double u)
        {
            if (k.step) return 0;
            if (k.curve == null) return u;
            double lo = 0, hi = 1, s = u;
            for (int i = 0; i < 24; i++)
            {
                if (Bez(k.curve[0], k.curve[2], s) < u) lo = s; else hi = s;
                s = (lo + hi) / 2;
            }
            return Bez(k.curve[1], k.curve[3], s);
        }
        static int At(Key[] keys, double t) { int i = keys.Length - 1; while (i > 0 && keys[i].t > t) i--; return i; }
        static bool Has(Key[] keys) => keys != null && keys.Length > 0;
        static bool Read(Key[] keys, double t, double[] o)
        {
            if (!Has(keys)) return false;
            int i = At(keys, t);
            var a = keys[i];
            double k = i + 1 < keys.Length && t > a.t ? Ease(a, (t - a.t) / (keys[i + 1].t - a.t)) : 0;
            for (int j = 0; j < a.v.Length; j++) o[j] = k == 0 ? a.v[j] : Lerp(a.v[j], keys[i + 1].v[j], k);
            return true;
        }

        // anim이 null이면 셋업 포즈
        public void Sample(Data d, Anim anim, double t)
        {
            for (int i = 0; i < bones.Length; i++)
            {
                var b = d.bones[i];
                var o = new BonePose { x = b.x, y = b.y, rot = b.rot, sx = b.sx, sy = b.sy, shx = b.shx, shy = b.shy };
                if (Read(anim?.translate[i], t, tmp)) { o.x += tmp[0]; o.y += tmp[1]; }
                if (Read(anim?.rotate[i], t, tmp)) o.rot += tmp[0];
                if (Read(anim?.scale[i], t, tmp)) { o.sx *= tmp[0]; o.sy *= tmp[1]; }
                if (Read(anim?.shear[i], t, tmp)) { o.shx += tmp[0]; o.shy += tmp[1]; }
                bones[i] = o;
            }
            for (int i = 0; i < att.Length; i++)
            {
                var keys = anim?.att[i];
                att[i] = Has(keys) ? keys[At(keys, t)].text : d.slots[i].att;
                if (!Read(anim?.color[i], t, color[i])) d.slots[i].color.CopyTo(color[i], 0);
                deform[i] = null;
                if (anim != null && att[i] != null && anim.deform[i].TryGetValue(att[i], out var dk) && Has(dk)) Read(dk, t, deform[i] = Buffer(i, dk[0].v.Length));
            }
            for (int g = 0; g < constraints.Length; g++) for (int k = 0; k < constraints[g].Length; k++) for (int p = 0; p < constraints[g][k].Length; p++)
                if (!Read(anim?.constraints[g][k][p], t, constraints[g][k][p])) d.constraints[g][k].values[p].CopyTo(constraints[g][k][p], 0);
            order = Has(anim?.order) ? anim.order[At(anim.order, t)].order : null;
        }

        // 포즈 a에서 이 포즈로 k만큼 넘어간 상태로 바꾼다
        public void BlendFrom(Pose a, double k)
        {
            for (int i = 0; i < bones.Length; i++)
            {
                BonePose p = a.bones[i], q = bones[i];
                bones[i] = new BonePose { x = Lerp(p.x, q.x, k), y = Lerp(p.y, q.y, k), rot = p.rot + Player.Wrap(q.rot - p.rot) * k, sx = Lerp(p.sx, q.sx, k), sy = Lerp(p.sy, q.sy, k), shx = Lerp(p.shx, q.shx, k), shy = Lerp(p.shy, q.shy, k) };
            }
            for (int i = 0; i < att.Length; i++)
            {
                Lerp(a.color[i], color[i], k);
                double[] from = a.att[i] == att[i] ? a.deform[i] : null, to = deform[i];
                if (from != null && to != null && from.Length == to.Length) Lerp(from, to, k);
                else if (to != null) for (int j = 0; j < to.Length; j++) to[j] *= k;
                else if (from != null)
                {
                    to = deform[i] = Buffer(i, from.Length);
                    for (int j = 0; j < to.Length; j++) to[j] = from[j] * (1 - k);
                }
            }
            for (int g = 0; g < constraints.Length; g++) for (int c = 0; c < constraints[g].Length; c++) for (int p = 0; p < constraints[g][c].Length; p++)
                Lerp(a.constraints[g][c][p], constraints[g][c][p], k);
        }
        // 이 포즈 위에 e의 키가 있는 값만 덮는다. 섞을 수 없는 것(이미지, 그리는 순서)은 세기가 절반이 넘으면 바뀐다. 더하는 중이면 셋업과 같은 것은 그대로 둔다.
        internal void Overlay(Data d, Entry top, Entry e)
        {
            Anim a = e.anim;
            double t = e.Time, w;
            bool add = e.add;
            // add면 덮는 대신 셋업에서 달라진 만큼을 더한다
            double Over(double now, double want, double rest) => add ? now + (want - rest) * w : Lerp(now, want, w);
            for (int i = 0; i < bones.Length; i++)
            {
                var b = d.bones[i];
                var p = bones[i];
                if (Has(a.translate[i]) && (w = e.Weight(top, 0, i, 0, null)) != 0) { Read(a.translate[i], t, tmp); p.x = Over(p.x, b.x + tmp[0], b.x); p.y = Over(p.y, b.y + tmp[1], b.y); }
                if (Has(a.rotate[i]) && (w = e.Weight(top, 0, i, 1, null)) != 0) { Read(a.rotate[i], t, tmp); p.rot += add ? tmp[0] * w : Player.Wrap(b.rot + tmp[0] - p.rot) * w; }
                if (Has(a.scale[i]) && (w = e.Weight(top, 0, i, 2, null)) != 0)
                {
                    Read(a.scale[i], t, tmp);
                    if (add) { p.sx *= 1 + (tmp[0] - 1) * w; p.sy *= 1 + (tmp[1] - 1) * w; }
                    else { p.sx = Lerp(p.sx, b.sx * tmp[0], w); p.sy = Lerp(p.sy, b.sy * tmp[1], w); }
                }
                if (Has(a.shear[i]) && (w = e.Weight(top, 0, i, 3, null)) != 0) { Read(a.shear[i], t, tmp); p.shx = Over(p.shx, b.shx + tmp[0], b.shx); p.shy = Over(p.shy, b.shy + tmp[1], b.shy); }
                bones[i] = p;
            }
            for (int i = 0; i < att.Length; i++)
            {
                if (Has(a.att[i]) && e.Weight(top, 1, i, 0, null) >= .5)
                {
                    string want = a.att[i][At(a.att[i], t)].text;
                    if (want != att[i] && !(add && want == d.slots[i].att)) { att[i] = want; deform[i] = null; }
                }
                if (Has(a.color[i]) && (w = e.Weight(top, 1, i, 1, null)) != 0) { Read(a.color[i], t, tmp); for (int j = 0; j < 4; j++) color[i][j] = Over(color[i][j], tmp[j], d.slots[i].color[j]); }
                if (att[i] == null || !a.deform[i].TryGetValue(att[i], out var keys) || !Has(keys) || (w = e.Weight(top, 2, i, 0, att[i])) == 0) continue;
                int n = keys[0].v.Length;
                if (wide.Length < n) wide = new double[n];
                Read(keys, t, wide);
                if (deform[i] == null || deform[i].Length != n) Array.Clear(deform[i] = Buffer(i, n), 0, n);
                for (int j = 0; j < n; j++) deform[i][j] = Over(deform[i][j], wide[j], 0);
            }
            for (int g = 0; g < constraints.Length; g++) for (int k = 0; k < constraints[g].Length; k++) for (int p = 0; p < constraints[g][k].Length; p++)
            {
                var keys = a.constraints[g][k][p];
                if (!Has(keys) || (w = e.Weight(top, 3 + g, k, p, null)) == 0) continue;
                var to = constraints[g][k][p];
                if (wide.Length < to.Length) wide = new double[to.Length];
                Read(keys, t, wide);
                for (int j = 0; j < to.Length; j++) to[j] = Over(to[j], wide[j], d.constraints[g][k].values[p][j]);
            }
            if (Has(a.order) && e.Weight(top, 9, 0, 0, null) >= .5 && !(add && Rest(a.order[At(a.order, t)].order))) order = a.order[At(a.order, t)].order;
        }
        static bool Rest(int[] list) { for (int i = 0; i < list.Length; i++) if (list[i] != i) return false; return true; }
        static double Lerp(double a, double b, double k) => a + (b - a) * k;
        static void Lerp(double[] a, double[] b, double k) { for (int i = 0; i < b.Length; i++) b[i] = Lerp(a[i], b[i], k); }
    }

    // 트랙 하나에서 재생 중인 애니메이션. Play가 돌려준다.
    public sealed class Entry
    {
        public double t, speed = 1, alpha = 1; // 지금 시간(초), 빠르기, 세기(0~1)
        public bool add; // 1번 이상의 트랙에서, 덮는 대신 더한다
        public double Duration => anim.duration;
        public bool Finished => !loop && t >= anim.duration;
        internal Anim anim;
        internal bool loop;
        internal double fade, age, seen = -1;
        internal Entry from;
        internal Pose pose;
        internal double Time { get { double d = anim.duration; return d == 0 ? 0 : loop ? (t % d + d) % d : Math.Min(Math.Max(t, 0), d); } }
        double Mix => fade > 0 ? Math.Min(1, age / fade) : 1;
        // 같은 트랙에서 top이 이 애니메이션을 밀어내는 중일 때 이 값이 아직 차지하는 비율.
        // 둘이 같은 값을 움직이면 합이 1이 되게 나눈다. g, i, p는 종류, 번호, 값.
        internal double Weight(Entry top, int g, int i, int p, string att)
        {
            double left = 1;
            for (var o = top; o != this; o = o.from) left = left * (1 - o.Mix) / (o.anim.Moves(g, i, p, att) && !o.add ? 1 - left * o.Mix * o.alpha : 1);
            return left * Mix * alpha;
        }
    }

    // ── 재생 ──
    // 트랙 0이 몸 전체의 자세를 정하고, 1번부터는 자기 키가 있는 값만 차례로 그 위에 겹친다.
    public sealed class Player
    {
        struct Bob { public bool on; public double x, y, vx, vy, restX, restY; }

        public readonly Data data;
        public readonly Mat[] world;
        public string skin = "default";
        public Action<string, string> onEvent;
        public Pose pose;
        readonly Pose still;
        readonly Mat[] local;
        readonly Bob[] bobs;
        double clock;
        readonly List<Entry> tracks = new List<Entry>();
        readonly Entry[] shapes, corners;        // 파라미터와 대각선 보정의 모양을 더하는 데 쓴다
        readonly (double value, double weight)[] held; // 코드에서 정한 파라미터 값

        public Player(Data data)
        {
            this.data = data;
            world = new Mat[data.bones.Length]; local = new Mat[data.bones.Length]; bobs = new Bob[data.bones.Length];
            still = new Pose(data);
            shapes = data.constraints[Data.Params].Select(p => new Entry { anim = p.shape, add = true }).ToArray();
            corners = data.corners.Select(c => new Entry { anim = c.shape, add = true }).ToArray();
            held = new (double, double)[shapes.Length];
            Update(0);
        }

        // name이 null이면 그 트랙을 비운다
        public Entry Play(string name, double fade = 0, bool loop = true, int track = 0)
        {
            var anim = data.none;
            if (name != null && !data.anims.TryGetValue(name, out anim)) throw new ArgumentException($"애니메이션 '{name}'이(가) 없습니다. 있는 것: {string.Join(", ", data.anims.Keys)}");
            while (tracks.Count <= track) tracks.Add(null);
            return tracks[track] = new Entry { anim = anim, loop = loop, from = fade > 0 ? tracks[track] : null, fade = fade, pose = track == 0 ? new Pose(data) : null };
        }
        // 파라미터를 코드에서 정한다(마우스 따라보기, 마이크 입 모양). weight는 동작이 정한 값 대신 이 값을 쓰는 비율이고, value가 null이면 놓아 준다
        public void Set(string name, double? value, double weight = 1) => held[data.ParamIndex(name)] = value == null ? default : (value.Value, weight);
        public void Stop() { if (tracks.Count > 0) tracks[0] = null; } // 트랙 0이 셋업 포즈로 돌아간다
        public bool Finished => tracks.Count > 0 && tracks[0] != null && tracks[0].Finished;

        public void Update(double dt)
        {
            foreach (var e in tracks) if (e != null) Advance(e, dt);
            if (tracks.Count == 0 || tracks[0] == null) { pose = still; pose.Sample(data, null, 0); }
            else pose = Base(tracks[0]);
            for (int i = 1; i < tracks.Count; i++) if (tracks[i] != null) Lay(tracks[i], tracks[i]);
            Shape();
            clock += dt;
            Solve(dt);
            // 이벤트를 받은 쪽이 Play를 불러도 되게 번호로 돈다
            for (int i = 0; i < tracks.Count; i++) if (tracks[i] != null) Fire(tracks[i]);
        }
        static void Advance(Entry e, double dt)
        {
            e.t += dt * e.speed; e.age += dt;
            if (e.from != null && e.age >= e.fade) e.from = null;
            if (e.from != null) Advance(e.from, dt);
        }
        Pose Base(Entry e)
        {
            e.pose.Sample(data, e.anim, e.Time);
            if (e.from != null) e.pose.BlendFrom(Base(e.from), e.age / e.fade);
            return e.pose;
        }
        void Lay(Entry top, Entry e)
        {
            if (e.from != null) Lay(top, e.from);
            pose.Overlay(data, top, e);
        }

        // 동작에는 값만 들어 있고 모양은 여기서 더한다. 모양 애니메이션을 바로 재생하는 중이면 이미 포즈에 들어 있어서 건너뛴다
        void Shape()
        {
            var values = pose.constraints[Data.Params];
            for (int i = 0; i < held.Length; i++) values[i][0][0] = Lerp(values[i][0][0], held[i].value, held[i].weight);
            for (int i = 0; i < shapes.Length; i++)
            {
                var p = data.constraints[Data.Params][i];
                if (Playing(p.shape)) continue;
                shapes[i].t = (Math.Min(Math.Max(values[i][0][0], p.min), p.max) - p.min) / (p.max - p.min) * p.shape.duration;
                pose.Overlay(data, shapes[i], shapes[i]);
            }
            for (int i = 0; i < corners.Length; i++)
            {
                var c = data.corners[i];
                if (Playing(c.shape)) continue;
                double w = 1;
                for (int j = 0; j < c.on.Length; j++)
                {
                    double rest = data.constraints[Data.Params][c.on[j]].values[0][0];
                    w *= Math.Min(Math.Max((values[c.on[j]][0][0] - rest) / (c.at[j] - rest), 0), 1);
                }
                if (w == 0) continue;
                corners[i].alpha = w;
                pose.Overlay(data, corners[i], corners[i]);
            }
        }
        bool Playing(Anim a) { foreach (var e in tracks) if (e != null && e.anim == a) return true; return false; }

        // 지난번 이후로 지나간 이벤트를 시간 순서대로 알린다. 사라지는 중인 이전 애니메이션은 알리지 않는다.
        readonly List<(double t, int n, int i)> hits = new List<(double, int, int)>();
        void Fire(Entry e)
        {
            double from = e.seen, dur = e.anim.duration;
            var events = e.anim.events;
            bool round = e.loop && dur > 0;
            e.seen = e.t;
            if (onEvent == null || events.Count == 0) return;
            hits.Clear();
            for (int i = 0; i < events.Count; i++)
                for (int n = round ? Math.Max(0, (int)Math.Floor(from / dur)) : 0; ; n++)
                {
                    double t = n * dur + events[i].t;
                    if (t > e.t) break;
                    if (t > from) hits.Add((t, n, i));
                    if (!round) break;
                }
            hits.Sort();
            foreach (var h in hits) onEvent(events[h.i].name, events[h.i].text);
        }

        // 게임에서 캐릭터를 옮긴 거리(픽셀). 흔들리는 본의 끝이 그만큼 뒤처진다.
        public void Move(double dx, double dy)
        {
            foreach (var k in data.constraints[Data.Physics]) foreach (int n in k.bones) { bobs[n].x -= dx; bobs[n].y -= dy; bobs[n].restX -= dx; bobs[n].restY -= dy; } // 다음 Update가 관성과 끌림으로 푼다
        }
        // 순간이동한 뒤에 부르면 흔들림이 멈춘 상태에서 다시 시작한다
        public void ResetPhysics() => Array.Clear(bobs, 0, bobs.Length);

        // ── 월드 변환과 제약: IK → 본 따라가기 → 경로 → 흔들림 순서 ──
        public static double Wrap(double d) => ((d + 180) % 360 + 360) % 360 - 180;
        static double Angle(double ax, double ay, double bx, double by) => Math.Atan2(by - ay, bx - ax) / Mat.Rad;
        static double Size(double x, double y) => Math.Sqrt(x * x + y * y);
        static double Or1(double v) => v == 0 ? 1 : v;
        static double Lerp(double a, double b, double k) => a + (b - a) * k;
        Mat Above(int n) => data.bones[n].parent < 0 ? Mat.Ident : world[data.bones[n].parent];
        // 부모가 항상 앞에 있으므로 바뀐 본부터 뒤로만 다시 구하면 된다
        void Up(int from) { for (int i = from; i < world.Length; i++) world[i] = data.bones[i].Join(Above(i), local[i]); }
        void Place(int n, in Mat m) { local[n] = data.bones[n].Split(Above(n), m); Up(n); }

        void Solve(double dt)
        {
            for (int i = 0; i < local.Length; i++) { var b = pose.bones[i]; local[i] = Mat.From(b.x, b.y, b.rot, b.sx, b.sy, b.shx, b.shy); }
            Up(0);
            Constraint[][] all = data.constraints;
            for (int i = 0; i < all[Data.Ik].Length; i++) SolveIk(all[Data.Ik][i], pose.constraints[Data.Ik][i][0][0]);
            for (int i = 0; i < all[Data.Follow].Length; i++) SolveFollow(all[Data.Follow][i], pose.constraints[Data.Follow][i][0]);
            for (int i = 0; i < all[Data.Path].Length; i++) SolvePath(all[Data.Path][i], pose.constraints[Data.Path][i]);
            for (int i = 0; i < all[Data.Physics].Length; i++) SolvePhysics(all[Data.Physics][i], pose.constraints[Data.Physics][i][0][0], dt);
        }

        void SolveIk(Constraint k, double mix)
        {
            if (mix == 0) return;
            int p = k.bones[0];
            double tx = world[k.target].x, ty = world[k.target].y, px = world[p].x, py = world[p].y, side = Above(p).Det < 0 ? -1 : 1;
            if (k.bones.Length == 1) local[p] = local[p].Spun(Wrap(Angle(px, py, tx, ty) - world[p].Dir) * mix * side);
            else
            {
                int c = k.bones[1];
                double len = data.bones[c].len, cx = world[c].x, cy = world[c].y, ex = world[c].X(len, 0), ey = world[c].Y(len, 0);
                double L1 = Size(cx - px, cy - py), L2 = Size(ex - cx, ey - cy), D = Math.Max(Size(tx - px, ty - py), 1e-6);
                if (L1 < 1e-6 || L2 < 1e-6) return;
                double A = Math.Acos(Math.Min(1, Math.Max(-1, (L1 * L1 + D * D - L2 * L2) / (2 * L1 * D)))) / Mat.Rad;
                double want = Angle(px, py, tx, ty) + A * k.bend * side;
                double nx = px + L1 * Math.Cos(want * Mat.Rad), ny = py + L1 * Math.Sin(want * Mat.Rad);
                double dp = Wrap(want - Angle(px, py, cx, cy)), dc = Wrap(Angle(nx, ny, tx, ty) - Angle(cx, cy, ex, ey) - dp);
                local[c] = local[c].Spun(dc * mix * (world[p].Det < 0 ? -1 : 1));
                local[p] = local[p].Spun(dp * mix * side);
            }
            Up(p);
        }

        // 본 따라가기: 셋업 때의 상대 위치를 유지하며 타깃에 붙어 움직인다
        void SolveFollow(Constraint k, double[] mix)
        {
            if (mix[0] == 0 && mix[1] == 0 && mix[2] == 0) return;
            if (k.local)
            {
                int up = data.bones[k.target].parent;
                Mat T = world[k.target], rest = data.setup[k.target], still = up < 0 ? rest : data.bones[k.target].Join(world[up], data.bones[k.target].Split(data.setup[up], rest));
                double turn = Wrap(T.Dir - still.Dir) * mix[0], gx = Lerp(1, Size(T.a, T.b) / Or1(Size(still.a, still.b)), mix[2]), gy = Lerp(1, Size(T.c, T.d) / Or1(Size(still.c, still.d)), mix[2]);
                foreach (int n in k.bones)
                {
                    Mat r = world[n].Spun(turn);
                    Place(n, new Mat(r.a * gx, r.b * gx, r.c * gy, r.d * gy, r.x + (T.x - still.x) * mix[1], r.y + (T.y - still.y) * mix[1]));
                }
                return;
            }
            var moved = world[k.target] * data.setupInv[k.target];
            foreach (int n in k.bones)
            {
                Mat want = moved * data.setup[n], m = world[n], r = m.Spun(Wrap(want.Dir - m.Dir) * mix[0]);
                double sx = Lerp(1, Size(want.a, want.b) / Or1(Size(m.a, m.b)), mix[2]), sy = Lerp(1, Size(want.c, want.d) / Or1(Size(m.c, m.d)), mix[2]);
                Place(n, new Mat(r.a * sx, r.b * sx, r.c * sy, r.d * sy, Lerp(m.x, want.x, mix[1]), Lerp(m.y, want.y, mix[1])));
            }
        }

        // 경로: 본들을 곡선 위에 길이만큼 차례로 늘어놓고, 각 본이 다음 자리를 바라보게 한다
        void SolvePath(Constraint k, double[][] v)
        {
            double turn = v[2][0], move = v[2][1];
            var att = data.Find(skin, k.slot, pose.att[k.slot]);
            if (att == null || !att.path || turn == 0 && move == 0) return;
            MakeCurve(WorldVerts(k.slot, att), att.bind.Length / 2, att.closed);
            double d = v[0][0] * sum[sum.Count - 1];
            foreach (int n in k.bones)
            {
                var m = world[n];
                double L = Size(m.a, m.b) * data.bones[n].len;
                var (ax, ay) = Along(d, att.closed);
                var (bx, by) = Along(d + Math.Max(L, 1), att.closed);
                var r = m.Spun(Wrap(Angle(ax, ay, bx, by) - m.Dir) * turn);
                r.x = Lerp(m.x, ax, move); r.y = Lerp(m.y, ay, move);
                Place(n, r);
                d += L + v[1][0];
            }
        }
        // 점들을 지나는 Catmull-Rom 곡선을 점 사이 16조각으로 나누고, 시작부터의 길이를 쌓아 둔다
        readonly List<(double x, double y)> curve = new List<(double, double)>();
        readonly List<double> sum = new List<double>();
        void MakeCurve(double[] xy, int n, bool closed)
        {
            const int steps = 16;
            curve.Clear(); sum.Clear();
            double lx = 0, ly = 0;
            void Add(double x, double y)
            {
                bool first = curve.Count == 0, same = Size(x - lx, y - ly) <= 1e-6;
                lx = x; ly = y;
                if (!first && same) return;
                sum.Add(first ? 0 : sum[sum.Count - 1] + Size(x - curve[curve.Count - 1].x, y - curve[curve.Count - 1].y));
                curve.Add((x, y));
            }
            double P(int i, int c) => xy[(closed ? (i + n) % n : Math.Min(n - 1, Math.Max(0, i))) * 2 + c];
            double Cr(int s, int c, double u)
            {
                double a = P(s - 1, c), b = P(s, c), e = P(s + 1, c), f = P(s + 2, c);
                return .5 * (2 * b + (e - a) * u + (2 * a - 5 * b + 4 * e - f) * u * u + (3 * b - a - 3 * e + f) * u * u * u);
            }
            for (int s = 0; s < (closed ? n : n - 1); s++) for (int j = 0; j < steps; j++) Add(Cr(s, 0, j / (double)steps), Cr(s, 1, j / (double)steps));
            int last = closed ? 0 : n - 1;
            Add(P(last, 0), P(last, 1));
        }
        // 곡선을 따라 d만큼 간 위치. 열린 곡선은 양 끝에서 직선으로 이어진다.
        (double, double) Along(double d, bool closed)
        {
            if (curve.Count < 2) return curve[0];
            double total = sum[sum.Count - 1];
            if (closed) d = (d % total + total) % total;
            int i = 0;
            while (i < curve.Count - 2 && sum[i + 1] < d) i++;
            double k = (d - sum[i]) / (sum[i + 1] - sum[i]);
            return (Lerp(curve[i].x, curve[i + 1].x, k), Lerp(curve[i].y, curve[i + 1].y, k));
        }

        // 바람결: 화면 왼쪽에서 오른쪽으로 지나가는 바람의 세기(-1~1). 반복 동작에서는 그 길이로 되풀이되어 끝과 처음이 이어진다
        static readonly (double often, double power)[] Gusts = { (.2, .5), (.42, .3), (.85, .2) };
        const double GustSpeed = 700;
        double Gust(double x)
        {
            var e = tracks.Count > 0 ? tracks[0] : null;
            double dur = e != null && e.loop ? e.anim.duration : 0, t = dur > 0 ? e.Time : clock, sum = 0;
            foreach (var (often, power) in Gusts) sum += power * Math.Sin(2 * Math.PI * (dur > 0 ? Math.Max(1, Math.Floor(often * dur + .5)) / dur : often) * (t - x / GustSpeed));
            return sum;
        }

        // 흔들림: 본 끝에 용수철로 매단 추를 달고, 본이 그 추를 바라보게 한다
        void SolvePhysics(Constraint k, double mix, double dt)
        {
            dt = Math.Min(dt, .25);
            int steps = (int)Math.Ceiling(dt * 60 - 1e-6);
            double h = steps > 0 ? dt / steps : 0, keep = Math.Pow(1 - k.damping, h * 60);
            foreach (int n in k.bones)
            {
                var m = world[n];
                double L = Size(m.a, m.b) * data.bones[n].len, rx = m.X(data.bones[n].len, 0), ry = m.Y(data.bones[n].len, 0);
                if (L < 1e-6) continue;
                var s = bobs[n];
                if (!s.on) s = new Bob { on = true, x = rx, y = ry, restX = rx, restY = ry };
                // 관성 1이면 본이 움직일 때 끝이 제자리에 남으려 하고, 0이면 그대로 따라간다
                s.x += (rx - s.restX) * (1 - k.inertia); s.y += (ry - s.restY) * (1 - k.inertia);
                // 움직이는 쪽과 빠르기(0~1). 1초에 300픽셀이면 절반이고 아무리 빨라도 1을 넘지 않아서, 순간이동해도 머리카락이 뒤집히지 않는다
                double went = Or1(Size(rx - s.restX, ry - s.restY) + 300 * dt), sx = (rx - s.restX) / went, sy = (ry - s.restY) / went;
                s.restX = rx; s.restY = ry;
                // 끌림, 바람결, 매달림은 본의 길이만큼 먹는다: 같은 길이의 머리카락은 마디 수가 달라도 똑같이 휜다
                double per = k.strength * L * L / 100, px = k.wind, py = -k.gravity;
                px -= sx * k.drag * Mat.Rad * per; py -= sy * k.drag * Mat.Rad * per;
                if (k.gust != 0) px += Gust(m.x) * k.gust * Mat.Rad * per;
                if (k.hang != 0) // 그린 자세에서 이미 균형이 잡힌 중력. 몸이 기울어서 어긋난 만큼만 끌어내린다
                {
                    var s0 = data.setup[n];
                    double a = m.Dir * Mat.Rad, b = s0.Dir * Mat.Rad, flip = m.Det * s0.Det < 0 ? -1 : 1;
                    px += k.hang * per * (Math.Cos(a) * Math.Sin(b) - Math.Sin(a) * Math.Cos(b) * flip);
                    py += k.hang * per * (Math.Sin(a) * Math.Sin(b) + Math.Cos(a) * Math.Cos(b) * flip - 1);
                }
                for (int i = 0; i < steps; i++)
                {
                    s.vx = (s.vx + ((rx - s.x) * k.strength + px) * h) * keep;
                    s.vy = (s.vy + ((ry - s.y) * k.strength + py) * h) * keep;
                    s.x += s.vx * h; s.y += s.vy * h;
                    double d = Or1(Size(s.x - m.x, s.y - m.y)), ux = (s.x - m.x) / d, uy = (s.y - m.y) / d, along = s.vx * ux + s.vy * uy;
                    s.x = m.x + ux * L; s.y = m.y + uy * L;
                    s.vx -= ux * along; s.vy -= uy * along;
                }
                bobs[n] = s;
                double bent = Wrap(Angle(m.x, m.y, s.x, s.y) - m.Dir);
                Place(n, m.Spun((k.limit != 0 ? k.limit * Math.Tanh(bent / k.limit) : bent) * mix));
            }
        }

        // 이 점이 들어 있는 판정 영역의 슬롯 이름들. 앞에 있는 것부터.
        public List<string> Hit(double x, double y)
        {
            var found = new List<string>();
            for (int i = pose.att.Length - 1; i >= 0; i--)
            {
                int s = pose.order == null ? i : pose.order[i];
                var att = data.Find(skin, s, pose.att[s]);
                if (att == null || !att.box) continue;
                var v = WorldVerts(s, att);
                bool on = false;
                for (int p = 0, q = att.hull * 2 - 2; p < att.hull * 2; q = p, p += 2)
                    if (v[p + 1] > y != v[q + 1] > y && x < (v[q] - v[p]) * (y - v[p + 1]) / (v[q + 1] - v[p + 1]) + v[p]) on = !on;
                if (on) found.Add(data.slots[s].name);
            }
            return found;
        }

        // 정점의 월드 위치. 돌려주는 배열은 다음 호출 때 다시 쓰이고, att.bind.Length까지만 유효하다.
        double[] verts = new double[64];
        public double[] WorldVerts(int slot, Attachment att)
        {
            int n = att.bind.Length;
            if (verts.Length < n) verts = new double[n * 2];
            var d = pose.deform[slot];
            if (d != null && d.Length != n) d = null;
            Array.Clear(verts, 0, n);
            for (int b = 0; b < (att.bones == null ? 1 : att.bones.Length); b++)
            {
                var m = att.bones == null ? world[data.slots[slot].bone] : world[att.bones[b]] * att.toBone[b];
                for (int i = 0; i < n; i += 2)
                {
                    double k = att.bones == null ? 1 : att.weights[b][i / 2];
                    if (k == 0) continue;
                    double x = att.bind[i] + (d == null ? 0 : d[i]), y = att.bind[i + 1] + (d == null ? 0 : d[i + 1]);
                    verts[i] += m.X(x, y) * k; verts[i + 1] += m.Y(x, y) * k;
                }
            }
            foreach (var l in data.lattices) if (l.only == null || l.only[slot]) Warp(l, slot, att, n);
            return verts;
        }

        // ── 격자 ── runtime.js의 warp, bend, cubic과 같다
        readonly double[] wx = new double[4], wy = new double[4];
        void Warp(Lattice l, int slot, Attachment att, int n)
        {
            var points = pose.constraints[Data.Lattices][l.index][0];
            bool on = false, under = att.bones == null && l.below[data.slots[slot].bone];
            for (int i = 0; i < points.Length && !on; i++) on = points[i] != 0;
            if (att.bones != null) foreach (int b in att.bones) under |= l.below[b];
            if (!on || !under) return;
            Mat m = world[l.bone] * l.grid, to = m.Inv();
            for (int i = 0; i < n; i += 2)
            {
                double share = 1;
                if (att.bones != null) { share = 0; for (int b = 0; b < att.bones.Length; b++) if (l.below[att.bones[b]]) share += att.weights[b][i / 2]; }
                if (share == 0) continue;
                double u = Math.Min(Math.Max(to.X(verts[i], verts[i + 1]) / l.w + .5, 0), 1) * (l.cols - 1), v = Math.Min(Math.Max(.5 - to.Y(verts[i], verts[i + 1]) / l.h, 0), 1) * (l.rows - 1), dx = 0, dy = 0;
                int c = Math.Min(l.cols - 2, (int)u), r = Math.Min(l.rows - 2, (int)v);
                Cubic(wx, u - c, c, l.cols); Cubic(wy, v - r, r, l.rows);
                for (int y = 0; y < 4; y++) if (wy[y] != 0) for (int x = 0; x < 4; x++) if (wx[x] != 0)
                {
                    int k = ((r + y - 1) * l.cols + c + x - 1) * 2;
                    dx += points[k] * wx[x] * wy[y]; dy += points[k + 1] * wx[x] * wy[y];
                }
                verts[i] += (m.a * dx + m.c * dy) * share; verts[i + 1] += (m.b * dx + m.d * dy) * share;
            }
        }
        static void Cubic(double[] w, double u, int i, int n)
        {
            double q = u * u, c = q * u, far = n > 2 ? 3 : 2, more = n > 2 ? 1 : 0;
            w[0] = (2 * q - u - c) / 2; w[1] = (2 - 5 * q + 3 * c) / 2; w[2] = (u + 4 * q - 3 * c) / 2; w[3] = (c - q) / 2;
            if (i == 0) { double k = w[0]; w[0] = 0; w[1] += far * k; w[2] -= (far - 1 + more) * k; w[3] += more * k; }
            if (i == n - 2) { double k = w[3]; w[3] = 0; w[2] += far * k; w[1] -= (far - 1 + more) * k; w[0] += more * k; }
        }
    }
}
