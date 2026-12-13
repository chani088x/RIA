"""python test_layers.py : 자홍 배경 빼기, 레이어 순서, 손질 이어 하기 검사 (numpy, Pillow, opencv, psd-tools, Node.js 필요)"""
import glob, os, subprocess, sys, tempfile; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # 내장형 파이썬은 스크립트 폴더를 찾지 않는다
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from layers import drop_specks, gather, key_out

BG, HAIR, SHINE, DARK = (255, 0, 255), (235, 195, 158), (255, 243, 230), (25, 30, 28)
im = Image.new('RGB', (1200, 1600), BG); d = ImageDraw.Draw(im)
d.rectangle((200, 200, 600, 1000), fill=HAIR); d.rectangle((520, 300, 600, 900), fill=SHINE)  # 가장자리에 닿은 하이라이트
d.polygon([(380, 1000), (400, 700), (420, 1000)], fill=BG)  # 머리카락 사이 좁은 틈
d.rectangle((700, 200, 1000, 1000), fill=DARK); d.line((200, 1300, 1000, 1400), fill=HAIR, width=5)  # 짙은 옷, 가는 가닥
a = key_out(im.filter(ImageFilter.GaussianBlur(4)), None).astype(int)
seen = a[..., 3] > 40; tint = np.minimum(a[..., 0], a[..., 2]) - a[..., 1]
assert (seen & (tint > 50)).sum() == 0, '자홍이 남았다'
assert a[600, 570, 3] == 255 and abs(a[600, 570, :3] - SHINE).max() < 6, '하이라이트가 지워지거나 물들었다'
assert a[600, 400, 3] == 255 and a[600, 850, 3] == 255 and a[980, 400, 3] < 40 and a[100, 100, 3] == 0
assert seen[1300:1400, 600].any(), '가는 가닥이 사라졌다'

# 워터마크가 남은 희미한 자국은 레이어의 범위를 넓히므로 지우고, 볼터치처럼 원래 옅은 그림은 둔다
g = np.zeros((400, 400, 4), np.uint8); g[50:150, 50:150] = 255; g[360:380, 360:380] = (255, 255, 255, 60)
out = drop_specks(g.copy()); assert out[370, 370, 3] == 0 and (out[50:150, 50:150] == 255).all(), '자국이 남았거나 그림이 지워졌다'
blush = np.zeros((400, 400, 4), np.uint8); blush[100:200, 100:200] = (255, 120, 120, 70); assert (drop_specks(blush.copy()) == blush).all(), '원래 옅은 그림이 지워졌다'

# 앞자락이 따로 있는 신발과 안감은 다리 뒤, '뒤...'는 제 옷의 뒤
with tempfile.TemporaryDirectory() as tmp:
    for name, box in {'얼굴': (80, 20, 120, 60), '하의': (60, 100, 140, 150), '하의-안감': (60, 110, 140, 160), '하의-뒤자락': (50, 100, 150, 155), '하의-주머니': (70, 110, 90, 130),
                      '왼다리': (105, 150, 125, 280), '오른다리': (75, 150, 95, 280), '왼신발': (100, 240, 130, 295), '왼신발-앞': (100, 250, 130, 295), '오른신발': (70, 240, 100, 295)}.items():
        part = Image.new('RGBA', (200, 300)); ImageDraw.Draw(part).rectangle(box, fill=(90, 90, 90, 255)); part.save(os.path.join(tmp, name + '.png'))
    gather(tmp, tmp); from psd_tools import PSDImage
    at = [layer.name for layer in PSDImage.open(os.path.join(tmp, 'layers.psd'))].index  # 작은 수가 뒤
    assert at('왼신발') < at('왼다리') < at('왼신발-앞') and at('오른다리') < at('오른신발'), '신발 순서'
    assert at('하의-안감') < at('왼다리') < at('하의') < at('하의-주머니') and at('하의-뒤자락') < at('하의'), '옷 순서'

    # 손질(다듬기.js)은 필수: 없으면 초벌이라고 알리고, 있으면 다시 만들 때마다 이어서 실행한다. --keep은 이미 손질한 본이라 또 하지 않는다
    def rig(*opt): r = subprocess.run(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'i2a.js'), 'rig', tmp, *opt], capture_output=True, encoding='utf-8'); return r.returncode, r.stdout + r.stderr, open(glob.glob(os.path.join(tmp, '*.bones.json'))[0], encoding='utf-8').read()
    def touch(code): open(os.path.join(tmp, '다듬기.js'), 'w', encoding='utf-8').write("const [, , file, BONE] = process.argv, { Project } = require(BONE + '/project.js'), p = Project.open(file);" + code)
    code, out, doc = rig(); assert code == 0 and '아직 초벌입니다' in out and '손질한 본' not in doc, out
    touch("p.edit([{ op: 'remove', type: 'anim', names: Object.keys(p.doc.anims) }, { op: 'bone', name: '손질한 본', parent: '골반', from: [0, 0], to: [0, 9] }]); p.save(file);")
    for opt in [(), ('--keep',), ()]: code, out, doc = rig(*opt); assert code == 0 and '초벌' not in out and doc.count('"name":"손질한 본"') == 1 and ('손질: 다듬기.js' in out) == (not opt), out
    touch("throw new Error('고장')"); code, out, doc = rig(); assert code == 1 and '초벌입니다' in out and '손질한 본' not in doc, out
print('전부 통과')
