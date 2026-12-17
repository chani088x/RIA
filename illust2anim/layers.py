"""부위별 그림(나노바나나, GPT Image로 나눈 것)을 모아 layers.psd로 만든다.

  python layers.py gather <부위 그림 폴더> <결과 폴더>

배경이 단색이 아닌 그림만 BEN3로 지운다(그때는 GPU용 PyTorch가 있으면 빠르다). BEN3 코드는 ~/.illust2anim 에 있다(i2a setup이 받는다).
"""
import os, sys, warnings
os.environ.setdefault('TQDM_DISABLE', '1'); os.environ.setdefault('HF_HUB_DISABLE_SYMLINKS_WARNING', '1'); os.environ.setdefault('TRANSFORMERS_VERBOSITY', 'error')
warnings.filterwarnings('ignore')  # 진행 막대와 경고 수백 줄을 숨긴다. 오류는 그대로 나온다
import numpy as np
from PIL import Image

# 영어 태그 → 레이어 이름. 왼쪽·오른쪽은 캐릭터 기준이다
NAMES = {'back hair': '뒷머리', 'front hair': '앞머리', 'headwear': '머리장식', 'face': '얼굴', 'irides': '눈동자', 'eyebrow': '눈썹', 'eyewhite': '흰자', 'eyelash': '속눈썹', 'lower lash': '아래속눈썹',
         'eyewear': '안경', 'ears': '귀', 'earwear': '귀걸이', 'nose': '코', 'mouth': '입', 'neck': '목', 'neckwear': '목장식', 'topwear': '상의', 'handwear': '팔',
         'bottomwear': '하의', 'legwear': '다리', 'footwear': '신발', 'tail': '꼬리', 'wings': '날개', 'objects': '소품'}
HOME = os.path.join(os.path.expanduser('~'), '.illust2anim')
Image.MAX_IMAGE_PIXELS = None  # 큰 일러스트도 연다


def halve(img):
    """두 다리(또는 신발 한 켤레)가 한 장이면 좌우로 가른다. (화면 왼쪽, 화면 오른쪽) 또는 None."""
    a = img[..., 3] > 60; rows = np.nonzero(a.any(1))[0]
    if len(rows) < 8: return None
    cut = np.full(a.shape[0], np.nan)
    for y in rows:  # 줄마다 가장 큰 두 덩어리 사이의 틈
        x = np.nonzero(a[y])[0]; gaps = np.nonzero(np.diff(x) > 1)[0]
        if len(gaps):
            g = gaps[np.argmax(x[gaps + 1] - x[gaps])]
            if min(g + 1, len(x) - g - 1) > .15 * len(x): cut[y] = (x[g] + x[g + 1]) / 2
    span = np.nonzero(a.any(0))[0]; cut[np.abs(cut - np.nanmedian(cut)) > .3 * (span[-1] - span[0])] = np.nan  # 신발 입구 같은 한쪽 안의 틈은 두 짝 사이가 아니다
    apart = rows[~np.isnan(cut[rows])]
    if len(apart) < .3 * len(rows): return None  # 겹쳐 있거나 긴 치마 속: 가를 수 없다
    cut = np.interp(np.arange(a.shape[0]), apart, cut[apart])  # 붙어 있는 줄(허벅지 위)은 가까운 틈의 자리를 이어 쓴다
    left = np.arange(a.shape[1])[None, :] < cut[:, None]; one, two = img.copy(), img.copy()
    one[~left] = 0; two[left] = 0
    return one, two


# 앞뒤 순서를 모를 때 쓰는 기본 순서(뒤 → 앞)
ORDER = ['묶은머리', '뒷머리', '날개', '꼬리', '다리', '신발', '목', '몸통', '하의', '상의', '옆머리', '목장식', '팔', '귀', '얼굴', '입', '코', '흰자', '눈동자', '눈테두리', '아래속눈썹', '속눈썹', '눈썹', '안경', '귀걸이', '앞머리', '머리장식', '소품']


def clear(im):
    """투명한 곳이 정말 있는 그림인가"""
    return im.mode in ('RGBA', 'LA') and np.asarray(im.getchannel('A')).min() < 250


def checkered(im):
    """투명한 척 그려 넣은 회색 바둑판 무늬인가: 테두리가 두 가지 밝은 회색으로만 되어 있다"""
    if clear(im): return False
    c = np.asarray(im.convert('RGB')).astype(int); k = max(2, min(c.shape[:2]) // 100)
    edge = np.concatenate([c[:k].reshape(-1, 3), c[-k:].reshape(-1, 3), c[:, :k].reshape(-1, 3), c[:, -k:].reshape(-1, 3)]); v = edge.mean(1); lo, hi = np.percentile(v, [10, 90])
    return bool(12 <= hi - lo < 120 and (np.ptp(edge, 1) < 16).mean() > .95 and (np.minimum(abs(v - lo), abs(v - hi)) < (hi - lo) / 4).mean() > .9)


def mark(on):
    """Gemini는 오른쪽 아래 구석에 작은 ✦ 표시를 찍는다. 그 구석에만 있는 작은 덩어리는 부위가 아니다"""
    import cv2
    h, w = on.shape; n, lab, stat, _ = cv2.connectedComponentsWithStats(on.astype(np.uint8)); out = np.zeros_like(on)
    for i in range(1, n):
        x, y, _, _, area = stat[i]
        if x > w * .82 and y > h * .85 and area < w * h * .004 and area < stat[1:, cv2.CC_STAT_AREA].max(): out |= lab == i
    return out


def key_out(im, model):
    """배경을 지운다. 테두리가 한 가지 색이면 그 색을 빼고(작은 부위도 정확하다), 아니면 BEN3를 쓴다."""
    import cv2
    if clear(im): rgba = np.array(im.convert('RGBA')); rgba[mark(rgba[..., 3] > 25)] = 0; return rgba
    c = np.asarray(im.convert('RGB')).astype(np.float32); h, w = c.shape[:2]; k = max(2, min(h, w) // 100)
    edge = np.concatenate([c[:k].reshape(-1, 3), c[-k:].reshape(-1, 3), c[:, :k].reshape(-1, 3), c[:, -k:].reshape(-1, 3)]); bg = np.median(edge, 0)
    if np.percentile(np.abs(edge - bg).max(1), 90) < 24:
        # 안쪽은 불투명. 가장자리 한 픽셀은 배경색과 섞여 있으니, 색이 0~255에 들어가는 가장 작은 투명도로 풀어낸다
        d = np.abs(c - bg).max(-1); inner = cv2.erode((d > 48).astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
        with np.errstate(divide='ignore', invalid='ignore'):
            a = np.nan_to_num(np.where(c < bg, 1 - c / bg, (c - bg) / (255 - bg)), nan=0, posinf=0).max(-1)
        a = np.where(inner, 1, np.where(d > 20, np.clip(a, 0, 1), 0))
        hi = bg > 128; key = bg[hi].min() - bg[~hi].max() if hi.any() and not hi.all() else 0
        if key > 80:
            # 초록·자홍 같은 원색 배경: 큰 그림은 가장자리가 열 픽셀 넘게 배경색과 섞여 나온다.
            # 배경 가까운 띠에서는 배경색이 섞인 만큼만 투명하게 한다 (회색·검정 선은 그대로 불투명)
            tint = c[..., hi].min(-1) - c[..., ~hi].max(-1); low = c[..., ~hi].max(-1); far = lambda on: cv2.distanceTransform(on.astype(np.uint8), cv2.DIST_L2, 3)
            band = max(4, min(h, w) // 50)
            # 머리카락 사이 좁은 틈은 순수한 배경색까지 가지 못한다. 배경에서 이어진 가늘고 많이 섞인 곳도 배경으로 쳐야 틈 둘레가 가장자리로 잡힌다. 넓으면 원래 그런 색의 옷이니 둔다
            mix = ((tint > .2 * key) & (d > 20)).astype(np.uint8); mix &= 1 - cv2.morphologyEx(mix, cv2.MORPH_OPEN, np.ones((band, band), np.uint8))
            _, lab = cv2.connectedComponents((mix | (d <= 20)).astype(np.uint8)); joined = np.isin(lab, np.unique(lab[d <= 20])) & (mix > 0)
            depth = far((d > 20) & ~joined); near = depth <= band
            # 부위가 원래 가진 색조(금발은 음수)를 근처 안쪽에서 재서 뺀다. 0으로 치면 배경색이 덜 빠져 테두리에 분홍빛이 남는다. 안쪽이 없는 가는 가닥은 부위 전체의 값을 쓴다
            core = (depth > 5).astype(np.float32); size = (2 * band + 1,) * 2; n = cv2.blur(core, size)
            own = np.minimum(np.where(n > .02, cv2.blur(tint * core, size) / np.maximum(n, 1e-6), np.median(tint[core > 0]) if core.any() else 0), 0) * np.clip((18 - depth) / 8, 0, 1)  # 깊은 안쪽의 흰 하이라이트를 섞인 색으로 보지 않게 가장자리에서만 쓴다
            # 분홍 피부처럼 원래 배경색 쪽인 그림도 있다. 배경색이 닿지 못하는 깊은 안쪽에서 잰 색조까지는 섞인 것이 아니다
            deep = cv2.dilate(np.where(depth > band, cv2.blur(tint, (5, 5)), -255).astype(np.float32), np.ones((4 * band + 1,) * 2, np.uint8)); own = np.where(deep > 0, np.minimum(deep, .5 * key), own)
            spill = np.minimum(np.clip((tint - own) / (key - own), 0, 1), c[..., hi].min(-1) / bg[hi].min())  # 섞인 만큼은 배경의 밝은 색이 있어야 한다. 짙은 외곽선은 그 색이 거의 없으니 불투명하다
            # 배경색이 섞이면 배경에 없는 색(자홍이면 초록)이 둘레보다 줄어든다. 줄지 않았으면 섞인 것이 아니라 원래 밝은 하이라이트다. 맨 가장자리는 둘레의 가장 밝은 값과, 안쪽은 평균과 견준다
            if core.any():
                top = cv2.dilate(np.where(core > 0, low, 0), np.ones(size, np.uint8)); mean = np.where(n > .02, cv2.blur(low * core, size) / np.maximum(n, 1e-6), top)
                ref = top + (mean - top) * np.clip((depth - 3) / 4, 0, 1)
                spill = np.minimum(spill, np.maximum(np.clip(1 - low / np.maximum(ref, 1), 0, 1), 1 - np.clip((ref - 140) / 50, 0, 1)))  # 견줄 안쪽이 없거나(가는 가닥) 어두우면(속눈썹, 짙은 옷) 이 판단은 쓰지 않는다
            a = np.where(d > 20, np.where(near, 1 - spill, 1), 0); inner = a >= 1
        edge = (a > 0) & ~inner; c[edge] = np.clip((c[edge] - bg * (1 - a[edge, None])) / a[edge, None], 0, 255)
        a[mark(a > .1)] = 0; a[a <= .1] = 0  # 구석의 표시와, 덩어리에 못 든 옅은 찌꺼기
        return np.dstack([c, a * 255]).round().astype(np.uint8)
    _, mask = model().inference(im.convert('RGB'))
    return np.dstack([c, np.asarray(mask.convert('L').resize(im.size, Image.LANCZOS))]).astype(np.uint8)


def drop_specks(rgba):
    """그림과 떨어진 희미한 자국(워터마크가 남은 것 등)을 지운다. 눈에 안 보여도 레이어의 범위를 넓혀서 본이 엉뚱한 곳에 심긴다."""
    import cv2
    a = rgba[..., 3]; n, lab, stat, _ = cv2.connectedComponentsWithStats((a > 8).astype(np.uint8), connectivity=8)
    faint = np.ones(n, bool); faint[np.unique(lab[a > 100])] = False; faint[0] = False
    faint &= stat[:, cv2.CC_STAT_AREA] < .5 * max((a > 100).sum(), 1)  # 볼터치처럼 원래 옅은 그림은 둔다
    if not faint.all() and faint.any(): rgba[faint[lab]] = 0
    return rgba


def gather(folder, out):
    """부위별 그림(나노바나나 등으로 만든 것)을 모아 layers.psd로 만든다."""
    import re, cv2
    sys.path[:0] = [os.path.join(HOME, 'pylib'), os.path.join(HOME, 'ben3')]
    from psd_tools import PSDImage
    from psd_tools.constants import Tag
    ben = []
    def model():
        if not ben:
            import torch
            from ben3 import BEN3
            ben.append(BEN3.from_pretrained('PramaLLC/BEN3', device='cuda' if torch.cuda.is_available() else 'cpu'))
        return ben[0]
    files = sorted(f for f in os.listdir(folder) if re.search(r'\.(png|jpe?g|webp)$', f, re.I) and not f.startswith('확인-'))
    is_orig = lambda f: re.match(r'(원본|original|source)\.', f, re.I)
    origs = [f for f in files if is_orig(f)]; files = [f for f in files if not is_orig(f)]
    if not files: sys.exit(f'{folder}에 부위 그림이 없습니다')
    sizes = [Image.open(os.path.join(folder, f)).size for f in files]
    W, H = Image.open(os.path.join(folder, origs[0])).size if origs else max(set(sizes), key=sizes.count)  # 원본이 있으면 그 크기가 캔버스
    items = []; solid = []
    for f in files:
        stem = os.path.splitext(f)[0]; num = re.match(r'(\d+)[\s_.-]+', stem); name = stem[num.end():] if num else stem
        tag, _, side = name.partition('-'); name = {'l': '왼', 'r': '오른'}.get(side, '') + NAMES[tag] if tag in NAMES else name.replace('_', ' ').strip()  # 영어 태그로 온 이름도 받는다
        im = Image.open(os.path.join(folder, f)); note = ''
        if name != '배경' and checkered(im): sys.exit(f'{f}: 투명 배경 대신 바둑판 무늬가 그려져 있습니다. 다시 뽑아 주세요')
        if name != '배경' and not clear(im): solid.append(stem)
        if im.size != (W, H):
            note = f'크기 {im.size[0]}×{im.size[1]} → {W}×{H}' + (', 가로세로 비율이 달라 찌그러집니다' if abs(im.width / im.height - W / H) > .02 * W / H else '')
            im = im.resize((W, H), Image.LANCZOS)
        rgba = np.array(im.convert('RGBA')) if name == '배경' else drop_specks(key_out(im, model))  # '배경'은 지울 것이 없는 빈 배경 그림이다
        body, _, wear = name.partition('-')  # '왼팔-소매': 팔 위에 입히는 옷. 번호가 없으면 팔 바로 앞에 둔다
        base = re.sub(r'^(왼|오른)', '', body); base = re.sub(r'[\s\d]+$', '', base)
        pair = halve(rgba) if name in ('다리', '신발', '신발-앞') else None  # 한 장으로 왔으면 좌우로 가른다
        for name, rgba in ((('오른' + name, pair[0]), ('왼' + name, pair[1])) if pair else ((name, rgba),)):
            items.append({'name': name, 'rgba': rgba, 'num': int(num.group(1)) if num else None, 'rank': -1 if name == '배경' else ORDER.index('다리') - .5 if wear == '안감' else (ORDER.index(base) if base in ORDER else len(ORDER)) + (-.5 if wear.startswith('뒤') else .5 if wear else 0), 'note': note})
    fronts = {i['name'][:-2] for i in items if i['name'].endswith('신발-앞')}
    for i in items:
        if i['name'] in fronts: i['rank'] = ORDER.index('다리') - .5  # 앞자락이 따로 있으면 신발은 다리 뒤로: 다리가 신발 속으로 들어간다
    # 파일 이름 앞에 번호가 다 있으면 그 순서(작은 수가 뒤), 아니면 기본 순서
    items.sort(key=(lambda i: i['num']) if all(i['num'] is not None for i in items) else (lambda i: i['rank']))
    psd = PSDImage.new(mode='RGBA', size=(W, H), depth=8); said = []
    # 원본이 있으면 겹쳐 보고 어긋난 부위를 알려 준다 (고치지는 않는다: 가려진 부위는 원본과 달라야 정상이라 자동으로는 구분이 안 된다)
    body = key_out(Image.open(os.path.join(folder, origs[0])), model)[..., 3] > 128 if origs and all(i['name'] != '배경' for i in items) else None  # 배경 폴더는 원본 전체가 배경이라 견줄 윤곽이 없다
    if body is not None:
        near = cv2.dilate(body.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0; seen = np.zeros_like(body)
        for it in items:
            on = it['rgba'][..., 3] > 128; seen |= on; out_of = (on & ~near).sum() / max(on.sum(), 1)
            if out_of > .08: it['note'] = ', '.join(v for v in (it['note'], f'원본 밖으로 {out_of:.0%} 나감: 위치나 크기가 어긋났거나 배경이 남았습니다') if v)
        missing = (body & ~seen).sum() / max(body.sum(), 1)
    for i, it in enumerate(items):
        ys, xs = np.nonzero(it['rgba'][..., 3] > 8)
        if len(xs) < 8: said.append(f"{it['name']}: 비어 있어서 뺐습니다"); continue
        x0, x1, y0, y1 = max(0, xs.min() - 2), min(W, xs.max() + 3), max(0, ys.min() - 2), min(H, ys.max() + 3)  # 투명한 테를 두 픽셀 남긴다: 딱 맞게 자르면 휘거나 돌았을 때 가는 선의 끝이 칼로 자른 듯 보인다
        made = psd.create_pixel_layer(Image.fromarray(it['rgba'][y0:y1, x0:x1], 'RGBA'), name=f'L{i}', top=int(y0), left=int(x0), opacity=255)
        made._record.tagged_blocks.set_data(Tag.UNICODE_LAYER_NAME, it['name'])
        said.append(it['name'] + (f" ({it['note']})" if it['note'] else ''))
    os.makedirs(out, exist_ok=True); psd.save(os.path.join(out, 'layers.psd'))
    print(f'레이어 {len(said)}장, 뒤에서 앞으로: ' + ', '.join(said))
    if solid: print(f'투명하지 않은 그림 {len(solid)}장은 배경색을 지웠습니다: ' + ', '.join(solid))
    if body is not None and missing > .03: print(f'원본의 {missing:.0%}가 어느 부위에도 없습니다. 빠진 부위가 있는지 확인해 주세요')


if __name__ == '__main__':
    if len(sys.argv) == 4 and sys.argv[1] == 'gather': gather(*sys.argv[2:])
    else: sys.exit(__doc__)
