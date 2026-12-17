// 뼈대 에디터에서 만든 캐릭터를 Unity에서 재생한다.
//
// 만들기: 에디터에서 '게임용으로 내보내기'로 받은 json과 png를 Assets 아래 같은 폴더에 넣고,
//         json을 오른쪽 클릭해서 '뼈대 캐릭터 만들기'를 누른다.
// 쓰기:   using Bone2D;
//         var c = GetComponent<BoneCharacter>();
//         c.Play("walk", 0.2f);                       // 0.2초 동안 섞으며 전환
//         c.Play("attack", 0.1f, false);              // 한 번만. 끝나면 c.Finished가 true
//         c.Play("blink", 0.1f, true, 1);             // 1번 트랙: 키가 있는 값만 지금 동작 위에 겹친다
//         c.Play(null, 0.2f, true, 1);                // 1번 트랙을 0.2초 동안 걷어 낸다
//         c.Set("각도X", x);                          // 파라미터를 직접 정한다(마우스 따라보기, 마이크 입 모양)
//         c.Set("각도X", x, 0.5f);                    // 동작이 정한 값과 반씩 섞는다
//         c.Set("각도X", null);                       // 놓아 주면 동작의 값으로 돌아간다
//         foreach (string slot in c.Hit(worldPoint)) { } // 이 점이 들어 있는 판정 영역, 앞에 있는 것부터
//         c.skin = "밤고양이";
//         c.onEvent += (name, text) => { };           // 이벤트 키를 지날 때
//         sword.position = c.BonePosition("손");
// 그리는 순서는 같이 붙는 Sorting Group에서 정한다.
using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace Bone2D
{
    [ExecuteAlways, DisallowMultipleComponent, RequireComponent(typeof(MeshFilter), typeof(MeshRenderer), typeof(SortingGroup))]
    public sealed class BoneCharacter : MonoBehaviour
    {
        [Tooltip("'게임용으로 내보내기'로 만든 json")] public TextAsset json;
        [Tooltip("같이 나온 아틀라스 PNG. 여러 장이면 번호 순서대로")] public Texture2D[] pages = new Texture2D[0];
        public string skin = "default";
        [Tooltip("재생할 애니메이션. 비우면 셋업 포즈")] public string animationName = "";
        public bool loop = true;
        [Min(0)] public float speed = 1;
        [Min(.001f), Tooltip("Unity의 1칸에 들어가는 픽셀 수")] public float pixelsPerUnit = 100;

        public event Action<string, string> onEvent;
        // 본의 행렬이나 포즈가 직접 필요할 때 쓴다. json이 잘못됐으면 null
        public Player Player { get { Prepare(); return player; } }
        public bool Finished => player != null && player.Finished;

        Player player;
        TextAsset loaded;
        string playing;
        Vector3 lastPosition;

        // json을 읽지 못했으면 null을 돌려준다
        public Entry Play(string name, float fade = 0, bool loop = true, int track = 0)
        {
            Prepare();
            if (player == null) return null;
            var entry = player.Play(name, fade, loop, track);
            if (track == 0) { playing = animationName = name ?? ""; this.loop = loop; }
            return entry;
        }
        public void Set(string param, float? value, float weight = 1) => Player?.Set(param, value, weight);
        public List<string> Hit(Vector3 worldPoint)
        {
            var p = transform.InverseTransformPoint(worldPoint) * pixelsPerUnit;
            return Player.Hit(p.x, p.y);
        }
        public Vector3 BonePosition(string bone)
        {
            var m = Player.world[player.data.BoneIndex(bone)];
            return transform.TransformPoint((float)m.x / pixelsPerUnit, (float)m.y / pixelsPerUnit, 0);
        }
        // json 내용이 바뀌었을 때
        public void Reload() { if (json != null) cache.Remove(json); loaded = null; }

        // 같은 캐릭터를 여럿 만들 때 json을 한 번만 읽는다
        static readonly Dictionary<TextAsset, Data> cache = new Dictionary<TextAsset, Data>();
        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)] static void ClearCache() => cache.Clear();

        void Prepare()
        {
            if (loaded != json || json == null)
            {
                loaded = json; player = null; playing = null;
                if (json == null) return;
                try
                {
                    if (!cache.TryGetValue(json, out var data)) cache[json] = data = new Data(json.text);
                    for (int i = 0; i < data.pages.Length; i++)
                        if (i >= pages.Length || pages[i] == null) throw new FormatException($"Pages의 {i}번에 {data.pages[i].file}을(를) 넣어 주세요");
                    player = new Player(data) { onEvent = (name, text) => onEvent?.Invoke(name, text) };
                }
                catch (Exception e) { Debug.LogError($"'{json.name}'을(를) 읽지 못했습니다: {e.Message}", this); return; }
            }
            // 인스펙터에서 이름을 바꿔도 재생한다
            if (player == null || playing == animationName) return;
            playing = animationName;
            if (string.IsNullOrEmpty(animationName)) player.Stop();
            else try { player.Play(animationName, 0, loop); } catch (ArgumentException e) { Debug.LogError(e.Message, this); }
        }

        void OnValidate() => loaded = null;
        void OnEnable()
        {
            mesh = new Mesh { name = "BoneCharacter", hideFlags = HideFlags.DontSave };
            mesh.MarkDynamic();
            GetComponent<MeshFilter>().sharedMesh = mesh;
            lastPosition = transform.position;
            player?.ResetPhysics();
        }
        void OnDisable()
        {
            foreach (var m in materials.Values) Discard(m);
            materials.Clear(); shown.Clear();
            Discard(mesh);
        }
        static void Discard(UnityEngine.Object o) { if (Application.isPlaying) Destroy(o); else DestroyImmediate(o); }

        void LateUpdate()
        {
            Prepare();
            if (player == null) { mesh.Clear(); return; }
            player.skin = skin;
            Vector3 moved = transform.InverseTransformVector(transform.position - lastPosition) * pixelsPerUnit;
            lastPosition = transform.position;
            if (Application.isPlaying) player.Move(moved.x, moved.y);
            player.Update(Application.isPlaying ? Time.deltaTime * speed : 0);
            Draw();
        }

        // ── 그리기: 텍스처, 합성, 클리핑이 같은 슬롯끼리 묶어 서브메시 하나로 그린다 ──
        Mesh mesh;
        readonly List<Vector3> vertices = new List<Vector3>();
        readonly List<Vector2> uvs = new List<Vector2>();
        readonly List<Color32> colors = new List<Color32>();
        readonly List<List<int>> triangles = new List<List<int>>();
        readonly List<Material> batches = new List<Material>(), shown = new List<Material>();
        readonly Dictionary<(Texture2D, string, int), Material> materials = new Dictionary<(Texture2D, string, int), Material>();

        // 클리핑은 스텐실 비트 하나로 한다: 모양을 1로 칠하고, 1인 곳에만 그리고, 끝나면 같은 모양을 0으로 지운다
        const int Free = 0, Inside = 1, Open = 2, Close = 3;

        void Draw()
        {
            vertices.Clear(); uvs.Clear(); colors.Clear(); batches.Clear();
            var pose = player.pose;
            Attachment clip = null;
            int clipStart = 0;
            void EndClip() { if (clip != null) Triangles(MaterialFor(null, "normal", Close), clip.tris, clipStart); clip = null; }

            for (int i = 0; i < pose.att.Length; i++)
            {
                int s = pose.order == null ? i : pose.order[i];
                var att = player.data.Find(skin, s, pose.att[s]);
                if (att != null && att.clip)
                {
                    EndClip();
                    clip = att; clipStart = Vertices(s, att, Color.white);
                    Triangles(MaterialFor(null, "normal", Open), att.tris, clipStart);
                }
                else if (att != null && att.page >= 0 && pose.color[s][3] > 0)
                {
                    var c = pose.color[s];
                    var material = MaterialFor(pages[att.page], player.data.slots[s].blend, clip == null ? Free : Inside);
                    Triangles(material, att.tris, Vertices(s, att, new Color((float)c[0], (float)c[1], (float)c[2], (float)c[3])));
                }
                if (clip != null && clip.end == s) EndClip();
            }
            EndClip();

            mesh.Clear();
            mesh.indexFormat = vertices.Count > 65535 ? IndexFormat.UInt32 : IndexFormat.UInt16;
            mesh.SetVertices(vertices); mesh.SetUVs(0, uvs); mesh.SetColors(colors);
            mesh.subMeshCount = batches.Count;
            for (int i = 0; i < batches.Count; i++) mesh.SetTriangles(triangles[i], i, false);
            mesh.RecalculateBounds();
            bool same = shown.Count == batches.Count;
            for (int i = 0; same && i < shown.Count; i++) same = shown[i] == batches[i];
            if (same) return;
            shown.Clear(); shown.AddRange(batches);
            GetComponent<MeshRenderer>().SetSharedMaterials(shown);
        }
        int Vertices(int slot, Attachment att, Color32 color)
        {
            int start = vertices.Count;
            var v = player.WorldVerts(slot, att);
            for (int i = 0; i < att.bind.Length; i += 2)
            {
                vertices.Add(new Vector3((float)v[i] / pixelsPerUnit, (float)v[i + 1] / pixelsPerUnit, 0));
                uvs.Add(new Vector2(att.uv[i], att.uv[i + 1]));
                colors.Add(color);
            }
            return start;
        }
        void Triangles(Material material, int[] tris, int start)
        {
            if (batches.Count == 0 || batches[batches.Count - 1] != material)
            {
                batches.Add(material);
                if (triangles.Count < batches.Count) triangles.Add(new List<int>());
                triangles[batches.Count - 1].Clear();
            }
            var list = triangles[batches.Count - 1];
            foreach (int i in tris) list.Add(start + i);
        }
        Material MaterialFor(Texture2D page, string blend, int clip)
        {
            if (materials.TryGetValue((page, blend, clip), out var m)) return m;
            m = new Material(Resources.Load<Shader>("BoneCharacter")) { hideFlags = HideFlags.DontSave, mainTexture = page };
            bool over = blend == "overlay"; // 2*밑그림*색으로 근사한다. 투명한 곳은 '바꾸지 않음'인 회색이 된다
            float src = (float)(blend == "multiply" || over ? BlendMode.DstColor : BlendMode.One);
            float dst = (float)(blend == "add" ? BlendMode.One : over ? BlendMode.SrcColor : blend == "screen" ? BlendMode.OneMinusSrcColor : BlendMode.OneMinusSrcAlpha);
            m.SetFloat("_Src", src); m.SetFloat("_SrcA", over ? (float)BlendMode.Zero : src);
            m.SetFloat("_Dst", dst); m.SetFloat("_DstA", over ? (float)BlendMode.One : dst);
            m.SetFloat("_Half", over ? .5f : 0);
            m.SetFloat("_Mask", clip >= Open ? 0 : 15);
            m.SetFloat("_Ref", clip == Close ? 0 : 128);
            m.SetFloat("_Comp", (float)(clip == Inside ? CompareFunction.Equal : CompareFunction.Always));
            m.SetFloat("_Pass", (float)(clip >= Open ? StencilOp.Replace : StencilOp.Keep));
            return materials[(page, blend, clip)] = m;
        }
    }
}
