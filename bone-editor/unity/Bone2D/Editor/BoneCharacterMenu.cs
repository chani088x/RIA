// json을 오른쪽 클릭해서 캐릭터를 만들고, json을 다시 내보내면 씬에 있는 캐릭터를 새로 읽게 한다.
using System;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEngine;

namespace Bone2D
{
    sealed class BoneCharacterMenu : AssetPostprocessor
    {
        const string Menu = "Assets/뼈대 캐릭터 만들기";

        [MenuItem(Menu, true)]
        static bool CanCreate() => Selection.activeObject is TextAsset t && AssetDatabase.GetAssetPath(t).EndsWith(".json", StringComparison.OrdinalIgnoreCase);

        [MenuItem(Menu, false, 20)]
        static void CreateSelected()
        {
            try { Selection.activeObject = Create((TextAsset)Selection.activeObject).gameObject; }
            catch (Exception e) { EditorUtility.DisplayDialog("뼈대 캐릭터를 만들지 못했습니다", e.Message, "확인"); }
        }

        public static BoneCharacter Create(TextAsset json)
        {
            var data = new Data(json.text);
            var pages = LoadPages(json, data);
            var go = new GameObject(json.name);
            Undo.RegisterCreatedObjectUndo(go, "뼈대 캐릭터 만들기");
            var c = go.AddComponent<BoneCharacter>();
            c.json = json;
            c.pages = pages;
            c.animationName = data.anims.Keys.FirstOrDefault() ?? "";
            return c;
        }
        static Texture2D[] LoadPages(TextAsset json, Data data)
        {
            string folder = Path.GetDirectoryName(AssetDatabase.GetAssetPath(json));
            return data.pages.Select(p => LoadPage(Path.Combine(folder, p.file).Replace('\\', '/'))).ToArray();
        }
        static Texture2D LoadPage(string path)
        {
            if (!(AssetImporter.GetAtPath(path) is TextureImporter importer)) throw new FileNotFoundException($"json과 같은 폴더에 {Path.GetFileName(path)}이(가) 있어야 합니다");
            importer.textureType = TextureImporterType.Default;
            importer.alphaIsTransparency = true; // 투명한 곳의 검은색이 가장자리로 번지지 않게 한다
            importer.mipmapEnabled = true; // 큰 일러스트를 줄여 그려도 선이 지글거리지 않게 한다
            importer.filterMode = FilterMode.Trilinear;
            importer.npotScale = TextureImporterNPOTScale.None;
            importer.wrapMode = TextureWrapMode.Clamp;
            importer.textureCompression = TextureImporterCompression.Uncompressed;
            importer.userData = Mark;
            Grow(importer);
            importer.SaveAndReimport();
            return AssetDatabase.LoadAssetAtPath<Texture2D>(path);
        }

        const string Mark = "Bone2D"; // 여기서 설정한 텍스처라는 표시
        static bool Grow(TextureImporter importer) // 작게 두면 그림이 흐려진다
        {
            importer.GetSourceTextureWidthAndHeight(out int w, out int h);
            int size = Mathf.Clamp(Mathf.NextPowerOfTwo(Mathf.Max(w, h)), 2048, 16384);
            if (importer.maxTextureSize == size) return false;
            importer.maxTextureSize = size;
            return true;
        }

        static void OnPostprocessAllAssets(string[] imported, string[] deleted, string[] moved, string[] movedFrom)
        {
            // 다시 내보낸 페이지가 커졌으면 크기 제한도 올린다. OnPreprocessTexture로 하면 프로젝트의 모든 텍스처가 다시 임포트된다
            foreach (var p in imported)
                if (AssetImporter.GetAtPath(p) is TextureImporter t && t.userData == Mark && Grow(t)) t.SaveAndReimport();
            if (!imported.Any(p => p.EndsWith(".json", StringComparison.OrdinalIgnoreCase))) return;
            foreach (var c in UnityEngine.Object.FindObjectsByType<BoneCharacter>(FindObjectsSortMode.None))
                if (c.json != null && imported.Contains(AssetDatabase.GetAssetPath(c.json))) { AddPages(c); c.Reload(); }
            EditorApplication.QueuePlayerLoopUpdate();
        }
        static void AddPages(BoneCharacter c) // 그림이 늘어 새로 생긴 페이지를 이어 준다
        {
            try
            {
                var data = new Data(c.json.text);
                if (c.pages.Length >= data.pages.Length && c.pages.Take(data.pages.Length).All(p => p != null)) return;
                var pages = LoadPages(c.json, data);
                Undo.RecordObject(c, "새 페이지 잇기");
                c.pages = pages;
            }
            catch (Exception) { } // json이나 페이지가 잘못됐으면 캐릭터가 다시 읽으면서 알린다
        }
    }
}
