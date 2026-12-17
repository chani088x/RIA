// C#과 JS가 같은 문서를 같게 재생하는지 본다. 먼저 make.js로 cases.json을 만든다.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Bone2D;

double worst = 0; int checks = 0, events = 0, hits = 0;
// 두 본 IK가 거의 일직선이면 acos가 반올림 오차 1e-9를 1e-5까지 키운다
void Near(double a, object b, string where) { double d = Math.Abs(a - (double)b); checks++; worst = Math.Max(worst, d); if (!(d < 1e-4)) throw new Exception($"{where}: C# {a}, JS {b}"); }
void Same(object a, object b, string where) { checks++; if (!Equals(a, b)) throw new Exception($"{where}: C# {a}, JS {b}"); }
static List<object> L(object o) => (List<object>)o;

System.Globalization.CultureInfo.CurrentCulture = new System.Globalization.CultureInfo("de-DE"); // 소수점이 쉼표인 나라에서도 읽혀야 한다
var cases = L(Json.Parse(File.ReadAllText(Path.Combine(args.Length > 0 ? args[0] : "unity/test", "cases.json"))));
for (int c = 0; c < cases.Count; c++)
{
    var test = (Dictionary<string, object>)cases[c];
    var data = new Data((string)test["doc"]);
    var got = new List<string>();
    var p = new Player(data) { onEvent = (n, t) => got.Add(n + ":" + t) };
    int at = 0;
    foreach (Dictionary<string, object> s in L(test["steps"]))
    {
        string where = $"문서 {c} 단계 {at++}";
        p.skin = (string)s["skin"];
        if (s.TryGetValue("play", out var plays)) foreach (var play in L(plays).Select(L))
        {
            var e = p.Play((string)play[0], (double)play[1], (bool)play[2], (int)(double)play[3]);
            e.speed = (double)play[4]; e.alpha = (double)play[5]; e.add = (bool)play[6];
        }
        if (s.TryGetValue("set", out var set)) p.Set((string)L(set)[0], (double?)L(set)[1], (double)L(set)[2]);
        if (s.TryGetValue("move", out var move)) p.Move((double)L(move)[0], (double)L(move)[1]);
        got.Clear();
        p.Update((double)s["dt"]);
        Same(string.Join("|", got), string.Join("|", L(s["events"])), where + " 이벤트"); events += got.Count;
        var world = p.world.SelectMany(m => new[] { m.a, m.b, m.c, m.d, m.x, m.y }).ToArray();
        for (int i = 0; i < world.Length; i++) Near(world[i], L(s["world"])[i], $"{where} 본 {data.bones[i / 6].name}");
        Same(string.Join("|", p.Hit((double)L(s["point"])[0], (double)L(s["point"])[1])), string.Join("|", L(s["hit"])), where + " 판정"); hits += L(s["hit"]).Count;
        var slots = L(s["slots"]);
        for (int i = 0; i < slots.Count; i++)
        {
            var want = (Dictionary<string, object>)slots[i];
            int n = p.pose.order == null ? i : p.pose.order[i];
            string w = $"{where} 슬롯 {want["name"]}";
            Same(data.slots[n].name, want["name"], w);
            for (int j = 0; j < 4; j++) Near(p.pose.color[n][j], L(want["color"])[j], w + " 색");
            var att = data.Find(p.skin, n, p.pose.att[n]);
            Same(att == null, want["verts"] == null, w + " 이미지");
            if (att == null) continue;
            Same((double)att.page, want["page"], w + " 장");
            var v = p.WorldVerts(n, att);
            Same(att.bind.Length, L(want["verts"]).Count, w + " 정점 수");
            for (int j = 0; j < att.bind.Length; j++) { Near(v[j], L(want["verts"])[j], w + " 정점"); if (att.page >= 0) Near(att.uv[j], L(want["uv"])[j], w + " uv"); }
        }
    }
}
foreach (var bad in new[] { "", "{", "[1,]", "{\"version\":4}", "{\"version\":3}", "{\"a\":\"\\u00\"}" })
{
    try { new Data(bad); } catch (FormatException) { continue; }
    throw new Exception("깨진 파일을 받아들였다: " + bad);
}
Console.WriteLine($"전부 통과: 비교 {checks}개, 이벤트 {events}개, 판정 {hits}개, 가장 큰 차이 {worst:E1}");
