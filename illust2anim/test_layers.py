"""python test_layers.py : 자홍 배경 빼기, 레이어 순서, 손질 이어 하기 검사 (numpy, Pillow, opencv, psd-tools, Node.js 필요)"""
import json, glob, os, subprocess, sys, tempfile; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # 내장형 파이썬은 스크립트 폴더를 찾지 않는다
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from layers import checkered, drop_specks, gather, key_out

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

# 자홍과 가까운 분홍 피부, 배경색과 반대인 청록 머리의 짙은 외곽선: 둘레까지 불투명해야 한다
im = Image.new('RGB', (1200, 1600), BG); d = ImageDraw.Draw(im)
d.ellipse((100, 100, 560, 900), fill=(255, 190, 205)); d.rectangle((250, 100, 420, 300), fill=(240, 110, 150)); d.rectangle((690, 190, 1010, 1010), fill=(20, 40, 60)); d.rectangle((702, 202, 998, 998), fill=(60, 190, 205))
a = key_out(im.filter(ImageFilter.GaussianBlur(2)), None).astype(int)
assert a[500, 110:550, 3].min() > 235 and a[110:900:30, 330, 3].min() > 235, '분홍 피부의 둘레가 비친다'
assert a[600, 696:1004, 3].min() > 225, '짙은 외곽선이 비친다'
assert a[500, 90, 3] < 40 and ((a[..., 3] > 40) & (np.minimum(a[..., 0], a[..., 2]) - a[..., 1] > 90)).sum() == 0, '자홍이 남았다'

# 투명으로 받은 그림: 색은 그대로 두고 구석의 ✦ 표시만 지운다. 표시 자리에 있어도 그 그림의 전부면 부위다
g = np.zeros((1600, 1200, 4), np.uint8); g[200:900, 200:700] = (255, 0, 255, 255); star = g.copy(); star[1480:1520, 1080:1120] = (255, 255, 255, 200)
assert (key_out(Image.fromarray(star), None) == g).all(), '구석의 표시가 남았거나 그림이 바뀌었다'
only = np.zeros_like(g); only[1480:1520, 1080:1120] = 255; assert (key_out(Image.fromarray(only), None) == only).all(), '구석에 있는 부위가 지워졌다'
# 투명한 척 그린 바둑판 무늬를 알아본다. 단색, 옅은 그라데이션, 진짜 투명은 아니다
for lo, hi in ((239, 255), (204, 255), (190, 230)):
    y, x = np.mgrid[:1600, :1200]; board = np.repeat(np.where((x // 25 + y // 25) % 2, lo, hi)[..., None], 3, 2).astype(np.uint8); board[200:900, 200:700] = HAIR; assert checkered(Image.fromarray(board)), (lo, hi)
assert not checkered(im) and not checkered(Image.new('RGB', (1200, 1600), 'white')) and not checkered(Image.fromarray(star))
assert not checkered(Image.fromarray(np.repeat(np.linspace(215, 250, 1600).astype(np.uint8)[:, None, None], 1200, 1).repeat(3, 2))), '그라데이션을 바둑판으로 봤다'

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

    # 배경 폴더: 빈 배경은 지우지 않고 맨 뒤에 깔고, 물건만 배경색을 지운다
    room = os.path.join(tmp, '방'); os.mkdir(room); plate = Image.new('RGB', (200, 300), BG); ImageDraw.Draw(plate).ellipse((50, 50, 150, 250), fill=(40, 60, 90)); plate.save(os.path.join(room, '배경.png')); plate.save(os.path.join(room, '원본.png'))
    part = Image.new('RGB', (200, 300), BG); ImageDraw.Draw(part).rectangle((20, 20, 60, 90), fill=(90, 90, 90)); part.save(os.path.join(room, '랜턴.png')); gather(room, room)
    got = [(layer.name, layer.size) for layer in PSDImage.open(os.path.join(room, 'layers.psd'))]; assert got[0] == ('배경', (200, 300)) and got[1][0] == '랜턴' and got[1][1][0] < 50, got
    # 설계도: 처음에는 도구가 쓰고, 검토를 적기 전에는 초벌이다. 고친 줄은 다시 만들어도 그대로다
    def plan(at, edit=None):
        path = os.path.join(at, '설계도.json'); p = json.load(open(path, encoding='utf-8'))
        if edit: edit(p); json.dump(p, open(path, 'w', encoding='utf-8'), ensure_ascii=False)
        return p
    def make(): r = subprocess.run(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'i2a.js'), 'rig', room], capture_output=True, encoding='utf-8'); return r.returncode, r.stdout + r.stderr
    code, out = make(); assert code == 0 and '아직 초벌입니다' in out and plan(room)['부위']['랜턴']['움직임'] == '매달림' and os.path.exists(os.path.join(room, '확인-본.png')), out
    def edit(p): p['검토'] = '벽에 박힌 등이다'; p['부위']['랜턴']['움직임'] = '고정'
    plan(room, edit); code, out = make(); assert code == 0 and '초벌' not in out and plan(room)['부위']['랜턴']['움직임'] == '고정' and plan(room)['검토'] == '벽에 박힌 등이다', out
    # 단계별 검토: 얼굴이 없는 그림에는 얼굴 단계가 없고, 적지 않은 단계가 남아 있으면 초벌이다. 원본과 다시 겹친 것을 나란히 둔다
    plan(room, lambda p: p.pop('검토')); code, out = make(); steps = plan(room)['검토']; assert list(steps)[:3] == ['1 범위', '2 레이어', '3 본'] and '4 얼굴' not in steps and not any(steps.values()) and '아직 초벌입니다' in out and '움직임 범위가 없습니다' in out and os.path.exists(os.path.join(room, '확인-레이어.png')), out
    plan(room, lambda p: p.update(검토={k: '' if k == '5 동작' else '봤다' for k in p['검토']}, 범위={'랜턴': [-5, 5]})); code, out = make(); assert '아직 초벌입니다' in out and '5 동작:' in out and '3 본:' not in out and '움직임 범위가 없습니다' not in out, out
    plan(room, lambda p: p['검토'].update({'5 동작': '봤다'})); code, out = make(); assert code == 0 and '초벌' not in out and plan(room)['범위'] == {'랜턴': [-5, 5]}, out
    def wrong(p): p['부위']['랜턴']['움직임'] = '춤'
    plan(room, wrong); code, out = make(); assert code == 1 and '설계도: 랜턴' in out and plan(room)['부위']['랜턴']['움직임'] == '춤', out

    # 손질(다듬기.js)은 필수: 없으면 초벌이라고 알리고, 있으면 다시 만들 때마다 이어서 실행한다. --keep은 이미 손질한 본이라 또 하지 않는다
    def rig(*opt): r = subprocess.run(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'i2a.js'), 'rig', tmp, *opt], capture_output=True, encoding='utf-8'); return r.returncode, r.stdout + r.stderr, open(glob.glob(os.path.join(tmp, '*.bones.json'))[0], encoding='utf-8').read()
    def touch(code): open(os.path.join(tmp, '다듬기.js'), 'w', encoding='utf-8').write("const [, , file, BONE] = process.argv, { Project } = require(BONE + '/project.js'), p = Project.open(file);" + code)
    code, out, doc = rig(); assert code == 0 and '아직 초벌입니다' in out and '손질한 본' not in doc, out
    touch("p.edit([{ op: 'remove', type: 'anim', names: Object.keys(p.doc.anims) }, { op: 'bone', name: '손질한 본', parent: '골반', from: [0, 0], to: [0, 9] }]); p.save(file);"); plan(tmp, lambda p: p.update(검토='봤다'))
    for opt in [(), ('--keep',), ()]: code, out, doc = rig(*opt); assert code == 0 and '초벌' not in out and doc.count('"name":"손질한 본"') == 1 and ('손질: 다듬기.js' in out) == (not opt), out
    touch("throw new Error('고장')"); code, out, doc = rig(); assert code == 1 and '초벌입니다' in out and '손질한 본' not in doc, out
    touch(''); os.remove(os.path.join(tmp, '설계도.json')); code, out, doc = rig(); assert code == 0 and '설계도' not in out and not os.path.exists(os.path.join(tmp, '설계도.json')), out  # 설계도가 생기기 전의 폴더는 예전대로 만든다
# 뒷머리가 얼굴을 지운 구멍을 메운 모양(턱선을 따라 끝남)이면 알리고, 목덜미에서 끝나거나 턱 아래로 이어지면 두지 않는다
from layers import face_shaped
def mask(*shapes):
    m = Image.new('L', (400, 500)); d = ImageDraw.Draw(m)
    for kind, box in shapes: getattr(d, kind)(box, fill=255)
    a = np.zeros((500, 400, 4), np.uint8); a[..., 3] = np.array(m); return a
JAW = ('polygon', [(120, 150), (280, 150), (280, 260), (200, 330), (120, 260)]); SKULL = ('ellipse', (90, 60, 310, 280))
face = {'name': '얼굴', 'rgba': mask(JAW)}; back = lambda *s: [face, {'name': '뒷머리', 'rgba': mask(*s)}]
assert face_shaped(back(SKULL, JAW)), '얼굴 모양 뒷머리를 놓쳤다'
assert not face_shaped(back(SKULL)) and not face_shaped(back(('rectangle', (90, 60, 310, 480)))), '제대로 된 뒷머리를 잡았다'
# 밑의 그림에 위의 그림이 한 번 더 그려져 있으면 알린다. 가장자리만 겹친 것, 무늬가 다른 것, 같은 부위의 덧그림은 두지 않는다
from layers import doubled
def cloth(box, stripes=HAIR, base=SHINE):
    m = Image.new('RGBA', (800, 1000)); d = ImageDraw.Draw(m); d.rectangle(box, fill=base + (255,))
    for y in range(0, 1000, 40): d.line((box[0], y, box[2], y), fill=stripes + (255,), width=8) if box[1] < y < box[3] else None
    return np.array(m)
pair = lambda low, up, names=('뒷머리', '앞머리'): doubled([{'name': names[0], 'rgba': low}, {'name': names[1], 'rgba': up}])
lock = cloth((300, 200, 500, 600), DARK); found = pair(cloth((200, 100, 600, 900), DARK), lock)
assert len(found) == 1 and '앞머리에 그려진 것이 밑의 뒷머리에도' in found[0], '겹친 그림을 놓쳤다'
assert not pair(cloth((200, 100, 600, 900), SHINE), lock) and not pair(cloth((200, 575, 600, 900), DARK), lock), '겹치지 않은 그림을 잡았다'
assert not pair(cloth((200, 100, 600, 900), DARK), lock, ('왼팔', '왼팔-소매')) and not doubled([]), '함께 움직이는 덧그림을 잡았다'
print('전부 통과')
