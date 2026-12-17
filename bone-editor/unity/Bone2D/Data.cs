// 에디터에서 '게임용으로 내보내기'로 만든 json을 읽는다. UnityEngine을 쓰지 않는다.
// 이름으로 된 연결은 모두 번호로 바꿔 두어서 재생할 때 이름을 찾지 않는다.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;

namespace Bone2D
{
    public sealed class Bone
    {
        public string name;
        public int parent;
        public double x, y, rot, sx, sy, shx, shy, len;
        public bool noRot, noScale; // 부모의 회전이나 크기를 물려받지 않는다
        // 물려받지 않는 만큼을 뺀 부모 행렬. 좌우로 뒤집힌 것은 물려받는다.
        Mat Frame(Mat p)
        {
            if (noScale)
            {
                double l = Math.Sqrt(p.a * p.a + p.b * p.b);
                if (l == 0) l = 1;
                double ux = p.a / l, uy = p.b / l, s = p.Det < 0 ? -1 : 1;
                p = new Mat(ux, uy, -uy * s, ux * s, p.x, p.y);
            }
            return noRot ? p.Spun(-(p.Det < 0 ? Math.Atan2(-p.b, -p.a) / Mat.Rad : p.Dir)) : p;
        }
        static Mat MoveTo(Mat m, double x, double y) { m.x = x; m.y = y; return m; }
        // 월드 = Join(부모의 월드, 로컬), 로컬 = Split(부모의 월드, 월드). 위치는 언제나 부모를 그대로 따라간다.
        public Mat Join(in Mat p, in Mat l) => noRot || noScale ? MoveTo(Frame(p) * l, p.X(l.x, l.y), p.Y(l.x, l.y)) : p * l;
        public Mat Split(in Mat p, in Mat m)
        {
            var back = p.Inv();
            return noRot || noScale ? MoveTo(Frame(p).Inv() * m, back.X(m.x, m.y), back.Y(m.x, m.y)) : back * m;
        }
    }
    public sealed class Slot { public string name, att, blend; public int bone; public double[] color; }
    public sealed class Page { public string file; public double w, h; }
    public sealed class Constraint
    {
        public string name;
        public int[] bones;
        public int target, slot;
        public bool local;        // 본 따라가기: 타깃에 붙지 않고, 타깃이 스스로 움직인 만큼만 더한다
        public double bend, inertia, strength, damping, gravity, wind, drag, hang, gust, limit;
        public double[][] values; // Data.Channels 순서
        public double min, max;   // 파라미터의 범위
        public Anim shape;        // 파라미터가 값으로 고르는 모양. min이 0초, max가 끝
    }
    // 대각선 보정: 여러 파라미터가 함께 at에 닿을수록 shape의 0초 모양을 더한다
    public sealed class Corner { public Anim shape; public int[] on; public double[] at; }
    public sealed class Attachment
    {
        public int page = -1, end = -1, hull; // end: 클리핑이 끝나는 슬롯, hull: 앞에서부터 외곽선인 정점 수
        public bool path, closed, clip, box;   // box: 그리지 않는 판정 영역
        public double[] bind;  // 슬롯 본 공간의 정점 위치
        public float[] uv;     // 아틀라스 안의 위치. Unity에 맞춰 아래가 0
        public int[] tris;
        public int[] bones;    // 가중치가 있는 본. 없으면 null이고 슬롯 본만 따라간다
        public double[][] weights;
        public Mat[] toBone;   // 슬롯 본 공간 → 본 공간(셋업 기준)
    }
    // 얼굴이나 머리카락처럼 부드럽게 휠 곳을 감싼 네모. 점을 옮기면 본 bone과 아래 본을 따라가는 그림이 같이 휜다
    public sealed class Lattice
    {
        public int index, bone, cols, rows; // index는 파일에 적힌 차례
        public double w, h;
        public Mat grid;     // 격자 공간 → 본 공간
        public bool[] below; // [본] 이 격자 아래에 있는지
        public bool[] only;  // [슬롯] 휠 그림. null이면 모두
    }
    public sealed class Key { public double t; public double[] v, curve; public string text; public int[] order; public bool step; }
    public struct AnimEvent { public double t; public string name, text; }
    public sealed class Anim
    {
        public Key[][] translate, rotate, scale, shear, att, color;
        public Dictionary<string, Key[]>[] deform; // [슬롯][어태치먼트 이름]
        public Key[][][][] constraints;            // [종류][제약][채널]
        public Key[] order;
        public List<AnimEvent> events = new List<AnimEvent>();
        public double duration;
        // 이 값에 키가 있는지. g는 0 본, 1 슬롯, 2 변형, 3~6 제약, 7 파라미터, 8 격자, 9 그리는 순서
        internal bool Moves(int g, int i, int p, string name)
        {
            Key[] keys = g == 0 ? (p == 0 ? translate : p == 1 ? rotate : p == 2 ? scale : shear)[i] : g == 1 ? (p == 0 ? att : color)[i]
                : g == 2 ? (deform[i].TryGetValue(name, out var k) ? k : null) : g == 9 ? order : constraints[g - 3][i][p];
            return keys != null && keys.Length > 0;
        }
    }

    public sealed class Data
    {
        public const int Ik = 0, Follow = 1, Path = 2, Physics = 3, Params = 4, Lattices = 5;
        static readonly string[] Groups = { "ik", "transform", "path", "physics", "params", "lattices" };
        static readonly string[][] Channels = { new[] { "mix" }, new[] { "mix" }, new[] { "position", "spacing", "mix" }, new[] { "mix" }, new[] { "value" }, new[] { "points" } };
        static readonly double[] QuadUv = { 0, 1, 1, 1, 1, 0, 0, 0 };
        static readonly int[] QuadTris = { 0, 1, 2, 0, 2, 3 };

        public readonly Bone[] bones;
        public readonly Slot[] slots;
        public readonly Page[] pages;
        public readonly Constraint[][] constraints = new Constraint[6][]; // 마지막 둘은 파라미터와 격자
        public readonly Corner[] corners;
        public readonly Lattice[] lattices; // 안쪽 본의 것부터
        public readonly Dictionary<string, Dictionary<string, Attachment>[]> skins = new Dictionary<string, Dictionary<string, Attachment>[]>();
        public readonly Dictionary<string, Anim> anims = new Dictionary<string, Anim>();
        internal readonly Anim none; // 키가 하나도 없는 애니메이션
        public readonly Mat[] setup, setupInv;
        readonly Dictionary<string, int> boneIndex = new Dictionary<string, int>(), slotIndex = new Dictionary<string, int>();

        public Data(string json)
        {
            if (!(Json.Parse(json) is Dictionary<string, object> d) || Num(d, "version") != 1 && Num(d, "version") != 2 && Num(d, "version") != 3)
                throw new FormatException("뼈대 에디터의 파일이 아니거나 버전이 다릅니다");
            if (!d.ContainsKey("pages")) throw new FormatException("저장 파일(.bones.json) 대신 '게임용으로 내보내기'로 만든 json을 넣어 주세요");
            pages = List(d, "pages").Select(Obj).Select(p => new Page { file = Str(p, "file"), w = Num(p, "w"), h = Num(p, "h") }).ToArray();

            bones = List(d, "bones").Select(Obj).Select((o, i) =>
            {
                string name = Str(o, "name"), parent = Str(o, "parent");
                boneIndex[name] = i;
                return new Bone { name = name, parent = parent == null ? -1 : boneIndex[parent], x = Num(o, "x"), y = Num(o, "y"), rot = Num(o, "rot"), sx = Num(o, "sx"), sy = Num(o, "sy"),
                    shx = Num(o, "shx"), shy = Num(o, "shy"), len = Num(o, "len"), noRot = Flag(o, "noRot"), noScale = Flag(o, "noScale") };
            }).ToArray();
            setup = new Mat[bones.Length]; setupInv = new Mat[bones.Length];
            for (int i = 0; i < bones.Length; i++)
            {
                var b = bones[i];
                var m = Mat.From(b.x, b.y, b.rot, b.sx, b.sy, b.shx, b.shy);
                setup[i] = b.parent < 0 ? m : b.Join(setup[b.parent], m);
                setupInv[i] = setup[i].Inv();
            }
            slots = List(d, "slots").Select(Obj).Select((o, i) =>
            {
                slotIndex[Str(o, "name")] = i;
                return new Slot { name = Str(o, "name"), att = Str(o, "att"), blend = Str(o, "blend"), bone = boneIndex[Str(o, "bone")], color = Nums(o["color"]) };
            }).ToArray();
            for (int g = 0; g < constraints.Length; g++) constraints[g] = List(d, Groups[g]).Select(Obj).Select(o => new Constraint
            {
                name = Str(o, "name"),
                bones = List(o, "bones").Select(n => boneIndex[(string)n]).ToArray(),
                target = Str(o, "target") is string t ? boneIndex[t] : -1, slot = Str(o, "slot") is string s ? slotIndex[s] : -1,
                local = o.TryGetValue("local", out var own) && own is true,
                bend = Num(o, "bend"), inertia = Num(o, "inertia"), strength = Num(o, "strength"), damping = Num(o, "damping"), gravity = Num(o, "gravity"), wind = Num(o, "wind"), drag = Num(o, "drag"), hang = Num(o, "hang"), gust = Num(o, "gust"), limit = Num(o, "limit"), min = Num(o, "min"), max = Num(o, "max"),
                values = Channels[g].Select(p => Nums(o[p])).ToArray(),
            }).ToArray();

            lattices = List(d, "lattices").Select(Obj).Select((o, i) =>
            {
                var only = List(o, "slots").Select(n => slotIndex[(string)n]).ToArray();
                var l = new Lattice { index = i, bone = boneIndex[Str(o, "bone")], cols = (int)Num(o, "cols"), rows = (int)Num(o, "rows"), w = Num(o, "w"), h = Num(o, "h"), grid = Mat.From(Num(o, "x"), Num(o, "y"), Num(o, "rot"), 1, 1, 0, 0),
                    below = new bool[bones.Length], only = only.Length == 0 ? null : slots.Select((_, n) => only.Contains(n)).ToArray() };
                for (int b = 0; b < bones.Length; b++) l.below[b] = b == l.bone || bones[b].parent >= 0 && l.below[bones[b].parent];
                return l;
            }).OrderByDescending(l => l.bone).ToArray();

            Dictionary<string, object> images = Obj(d["images"]), rawSkins = Obj(d["skins"]), common = Obj(rawSkins["default"]);
            foreach (var skin in rawSkins) skins[skin.Key] = slots.Select(slot =>
            {
                // 다른 스킨은 바뀐 값만 갖고 나머지는 기본 스킨에서 물려받는다
                var merged = new Dictionary<string, Dictionary<string, object>>();
                foreach (var source in new[] { common, Obj(skin.Value) }) foreach (var att in Obj(source, slot.name))
                {
                    if (!merged.TryGetValue(att.Key, out var fields)) merged[att.Key] = fields = new Dictionary<string, object>();
                    foreach (var f in Obj(att.Value)) fields[f.Key] = f.Value;
                }
                return merged.ToDictionary(p => p.Key, p => ReadAttachment(p.Value, slot, images));
            }).ToArray();
            none = ReadAnim(new Dictionary<string, object>());
            foreach (var a in Obj(d["anims"])) anims[a.Key] = ReadAnim(Obj(a.Value));
            var shapes = List(d, "params").Select(Obj).Select(o => anims[Str(o, "anim")]).ToArray();
            for (int i = 0; i < shapes.Length; i++) constraints[Params][i].shape = shapes[i];
            corners = List(d, "corners").Select(Obj).Select(o => new Corner { shape = anims[Str(o, "anim")], on = Obj(o, "at").Keys.Select(ParamIndex).ToArray(), at = Obj(o, "at").Values.Select(v => (double)v).ToArray() }).ToArray();
        }

        Attachment ReadAttachment(Dictionary<string, object> o, Slot slot, Dictionary<string, object> images)
        {
            var at = new Attachment { path = Flag(o, "path"), closed = Flag(o, "closed"), clip = Flag(o, "clip"), box = Flag(o, "box"), end = Str(o, "end") is string e ? slotIndex[e] : -1 };
            var image = Str(o, "image") is string name ? Obj(images[name]) : null;
            double w = Num(image ?? o, "w"), h = Num(image ?? o, "h");
            var uv = o.TryGetValue("uvs", out var u) ? Nums(u) : QuadUv;
            at.tris = o.TryGetValue("tris", out var t) ? Nums(t).Select(n => (int)n).ToArray() : QuadTris;
            at.hull = o.ContainsKey("hull") ? (int)Num(o, "hull") : uv.Length / 2;
            at.bind = new double[uv.Length];
            at.uv = new float[uv.Length];
            if (image != null) at.page = (int)Num(image, "page");
            var m = Mat.From(Num(o, "x"), Num(o, "y"), Num(o, "rot"), Num(o, "sx"), Num(o, "sy"), Num(o, "shx"), Num(o, "shy"));
            for (int i = 0; i < uv.Length; i += 2)
            {
                double x = (uv[i] - .5) * w, y = (.5 - uv[i + 1]) * h;
                at.bind[i] = m.X(x, y); at.bind[i + 1] = m.Y(x, y);
                if (image == null) continue;
                at.uv[i] = (float)((Num(image, "x") + uv[i] * w) / pages[at.page].w);
                at.uv[i + 1] = (float)(1 - (Num(image, "y") + uv[i + 1] * h) / pages[at.page].h);
            }
            if (o.TryGetValue("weights", out var weights) && weights != null)
            {
                at.bones = Obj(weights).Keys.Select(n => boneIndex[n]).ToArray();
                at.weights = Obj(weights).Values.Select(Nums).ToArray();
                at.toBone = at.bones.Select(b => setupInv[b] * setup[slot.bone]).ToArray();
            }
            return at;
        }

        Anim ReadAnim(Dictionary<string, object> o)
        {
            var a = new Anim();
            Key[] Keys(object list)
            {
                var keys = ((List<object>)list).Select(Obj).Select(k =>
                {
                    var key = new Key { t = Num(k, "t"), text = Str(k, "v") };
                    if (k["v"] is List<object> v) { if (v.Count > 0 && v[0] is string) key.order = v.Select(n => slotIndex[(string)n]).ToArray(); else key.v = Nums(v); }
                    if (k.TryGetValue("c", out var c) && c != null) { key.step = c is string; if (!key.step) key.curve = Nums(c); }
                    return key;
                }).ToArray();
                if (keys.Length > 0) a.duration = Math.Max(a.duration, keys[keys.Length - 1].t);
                return keys;
            }
            Key[] Track(string group, string name, string prop) => Obj(Obj(o, group), name).TryGetValue(prop, out var keys) ? Keys(keys) : null;

            a.translate = bones.Select(b => Track("bones", b.name, "translate")).ToArray();
            a.rotate = bones.Select(b => Track("bones", b.name, "rotate")).ToArray();
            a.scale = bones.Select(b => Track("bones", b.name, "scale")).ToArray();
            a.shear = bones.Select(b => Track("bones", b.name, "shear")).ToArray();
            a.att = slots.Select(s => Track("slots", s.name, "att")).ToArray();
            a.color = slots.Select(s => Track("slots", s.name, "color")).ToArray();
            a.deform = slots.Select(s => Obj(Obj(o, "deform"), s.name).ToDictionary(p => p.Key, p => Keys(p.Value))).ToArray();
            a.constraints = constraints.Select((list, g) => list.Select(k => Channels[g].Select(p => Track(Groups[g], k.name, p)).ToArray()).ToArray()).ToArray();
            a.order = Track("draw", "all", "order");
            foreach (var e in Obj(o, "events")) foreach (var k in Track("events", e.Key, "fire") ?? new Key[0]) a.events.Add(new AnimEvent { t = k.t, name = e.Key, text = k.text ?? "" });
            return a;
        }

        public Attachment Find(string skin, int slot, string att) =>
            att != null && (skins.TryGetValue(skin ?? "", out var table) ? table : skins["default"])[slot].TryGetValue(att, out var a) ? a : null;
        public int BoneIndex(string name) => boneIndex.TryGetValue(name, out int i) ? i : throw new ArgumentException($"본 '{name}'이(가) 없습니다");

        public int ParamIndex(string name)
        {
            int i = Array.FindIndex(constraints[Params], p => p.name == name);
            return i >= 0 ? i : throw new ArgumentException($"파라미터 '{name}'이(가) 없습니다. 있는 것: {string.Join(", ", constraints[Params].Select(p => p.name))}");
        }

        static Dictionary<string, object> Obj(object o) => (Dictionary<string, object>)o;
        static Dictionary<string, object> Obj(Dictionary<string, object> o, string k) => o.TryGetValue(k, out var v) ? Obj(v) : new Dictionary<string, object>();
        static List<object> List(Dictionary<string, object> o, string k) => o.TryGetValue(k, out var v) ? (List<object>)v : new List<object>();
        static string Str(Dictionary<string, object> o, string k) => o.TryGetValue(k, out var v) ? v as string : null;
        static double Num(Dictionary<string, object> o, string k) => o.TryGetValue(k, out var v) && v is double n ? n : 0;
        static bool Flag(Dictionary<string, object> o, string k) => o.TryGetValue(k, out var v) && v is bool b && b;
        // 버전 1 파일은 IK 세기가 배열이 아니라 숫자 하나다
        static double[] Nums(object v) => v is double n ? new[] { n } : ((List<object>)v).Select(x => (double)x).ToArray();
    }

    // JsonUtility는 이름이 정해지지 않은 항목을 못 읽어서 직접 읽는다
    sealed class Json
    {
        readonly string s;
        int i;
        Json(string s) { this.s = s; }
        public static object Parse(string s)
        {
            var j = new Json(s);
            object v = j.Value();
            return j.Peek() == '\0' ? v : throw j.Bad();
        }
        Exception Bad() => new FormatException($"JSON 파일이 깨졌습니다 ({i}번째 글자)");
        char Peek() { while (i < s.Length && char.IsWhiteSpace(s[i])) i++; return i < s.Length ? s[i] : '\0'; }
        bool Eat(char c) { if (Peek() != c) return false; i++; return true; }
        void Need(char c) { if (!Eat(c)) throw Bad(); }
        object Word(string w, object v) { if (string.CompareOrdinal(s, i, w, 0, w.Length) != 0) throw Bad(); i += w.Length; return v; }
        object Value()
        {
            switch (Peek())
            {
                case '{':
                    i++;
                    var o = new Dictionary<string, object>();
                    if (!Eat('}')) { do { string k = Text(); Need(':'); o[k] = Value(); } while (Eat(',')); Need('}'); }
                    return o;
                case '[':
                    i++;
                    var a = new List<object>();
                    if (!Eat(']')) { do a.Add(Value()); while (Eat(',')); Need(']'); }
                    return a;
                case '"': return Text();
                case 't': return Word("true", true);
                case 'f': return Word("false", false);
                case 'n': return Word("null", null);
                default:
                    int from = i;
                    while (i < s.Length && "+-.0123456789eE".IndexOf(s[i]) >= 0) i++;
                    return double.TryParse(s.Substring(from, i - from), NumberStyles.Float, CultureInfo.InvariantCulture, out double n) ? n : throw Bad();
            }
        }
        string Text()
        {
            Need('"');
            var b = new StringBuilder();
            while (i < s.Length && s[i] != '"')
            {
                char c = s[i++];
                if (c != '\\') { b.Append(c); continue; }
                c = i < s.Length ? s[i++] : throw Bad();
                if (c == 'u')
                {
                    if (i + 4 > s.Length || !ushort.TryParse(s.Substring(i, 4), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out ushort code)) throw Bad();
                    b.Append((char)code); i += 4;
                }
                else { int at = "nrtbf".IndexOf(c); b.Append(at < 0 ? c : "\n\r\t\b\f"[at]); }
            }
            if (i >= s.Length) throw Bad();
            i++;
            return b.ToString();
        }
    }
}
