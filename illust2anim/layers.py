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


def match(items, origs, out):
    """놓은 자리와 쌓은 순서를 원본과 견준다. origs: [(이름, rgba)], 첫째가 원본.png, 나머지는 다른 상태(원본-글리치.png, 원본-웃음.png 등)
    맨 위에 보이는 그림이 원본과 다른데 그 밑의 그림이 원본과 같으면 밑의 것이 앞이어야 한다(빨강: 옷 속에 있어야 할 팔이 옷 위로 나온 것 등).
    어느 그림도 원본과 같지 않은 곳은 노랑: 그 자리에 드러난 그림이 어긋났거나 원본에서는 안 보여야 할 것이다.
    확인-원본대조.png: 상태마다 한 줄, 원본 | 다시 겹친 것 | 빨강과 노랑. 돌려주는 것은 알릴 말들"""
    import cv2
    H, W = origs[0][1].shape[:2]; said = []; limit = max(200, W * H * .0004); rows = []
    diff = lambda rgba, o: np.abs(rgba[..., :3].astype(np.int16) - o[..., :3].astype(np.int16)).mean(-1) * (o[..., 3] > 128)  # 원본이 투명한 곳은 견주지 않는다(원본 밖은 gather가 따로 알린다)
    opaque = [it['rgba'][..., 3] > 230 for it in items]
    D = [[diff(it['rgba'], o) for it in items] for _, o in origs]
    fit = lambda k, s: (D[s][k][opaque[k]] < 40).mean() if opaque[k].any() else 0
    # 다른 상태에만 있는 그림: 두 원본이 서로 다른 곳에서 그 원본과 더 닮았고, 원본.png와는 절반도 안 닮은 것(덧그린 글리치, 바뀐 표정)
    gray = lambda a: a[..., :3].astype(np.int16)
    raw = lambda rgba, o: np.where(o[..., 3] > 128, np.abs(gray(rgba) - gray(o)).mean(-1), 255)
    other = set()
    for _, ot in origs[1:]:
        o0 = origs[0][1]; differ = (np.abs(gray(o0) - gray(ot)).mean(-1) > 40) | ((o0[..., 3] > 128) != (ot[..., 3] > 128))
        for k, it in enumerate(items):
            P = opaque[k] & differ
            if P.sum() >= 50 and fit(k, 0) < .5 and raw(it['rgba'], ot)[P].mean() + 15 < raw(it['rgba'], o0)[P].mean(): other.add(k)
    for s, (oname, o) in enumerate(origs):
        # 원본.png는 다른 상태의 원본과 더 닮은 그림(덧그린 글리치, 다른 표정)을 빼고 견준다. 다른 상태는 모든 그림을 겹쳐 견준다. 바꿔 끼울 입(입-다문 등)은 늘 뺀다
        lays = [k for k, it in enumerate(items) if not it['name'].startswith('입-') and (s or k not in other)]
        top = np.full((H, W), -1); dtop = np.zeros((H, W)); best = np.full((H, W), -1); bestd = np.full((H, W), 1e9)
        for k in lays: a = opaque[k]; top[a] = k; dtop[a] = D[s][k][a]
        for k in lays:
            ok = opaque[k] & (k < top) & (D[s][k] < bestd); best[ok] = k; bestd[ok] = D[s][k][ok]
        bad = (top >= 0) & (dtop > 45)
        blob = lambda m: cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8)) > 0  # 1~2픽셀 테두리는 빼고 덩어리만
        fix = blob(bad & (best >= 0) & (bestd < 30) & (bestd + 20 < dtop)); lost = blob(bad) & ~fix
        tag = f'[{oname}] ' if len(origs) > 1 else ''
        keys, counts = np.unique(top[fix] * 1000 + best[fix], return_counts=True)
        for key, n in sorted(zip(keys, counts), key=lambda x: -x[1]):
            if n >= limit: up, down = items[key // 1000]['name'], items[key % 1000]['name']; said.append(f'{tag}앞뒤: {up}이(가) {down}을(를) {n}px 가립니다. 원본은 그 자리에서 {down}이(가) 보입니다. {down}을(를) 앞으로 보내거나 {up}의 그 부분을 지우세요')
        if True:  # 노랑은 드러난 그림마다 알린다. 다른 폴더의 그림(앞에 놓일 조각, 배경)이 원본에 있으면 그 자리도 노랑이 되니 그림을 보고 가린다
            keys, counts = np.unique(top[lost], return_counts=True)
            for k, n in sorted(zip(keys, counts), key=lambda x: -x[1]):
                if n >= 3 * limit: said.append(f"{tag}다름: {items[k]['name']}이(가) 원본과 다른 모습으로 {n}px 드러납니다. 자리가 어긋났거나, 원본에서는 다른 것에 가려져야 할 부분입니다(옷 속의 팔 등)")
        comp = np.zeros((H, W, 3), np.float32)
        for k in lays: al = items[k]['rgba'][..., 3:] / 255.; comp = comp * (1 - al) + items[k]['rgba'][..., :3] * al
        mk = comp.copy(); mk[fix] = (255, 40, 40); mk[lost] = (255, 220, 0)
        rows.append(np.concatenate([o[..., :3].astype(np.float32), comp, comp * .35 + mk * .65], 1))
    sheet = np.concatenate(rows, 0).clip(0, 255).astype(np.uint8); sc = min(1, 700 * len(rows) / sheet.shape[0])
    Image.fromarray(sheet).resize((int(sheet.shape[1] * sc), int(sheet.shape[0] * sc)), Image.LANCZOS).save(os.path.join(out, '확인-원본대조.png'))
    return said


def face_shaped(items):
    """뒷머리가 얼굴을 지운 구멍을 머리카락으로 메운 모양이면 알린다: 얼굴 가운데 아래에서 뒷머리 끝이 턱선을 그대로 따라간다.
    제대로 된 뒷머리는 턱보다 위(목덜미)에서 끝나거나 턱 아래로 곧게 이어진다."""
    face = next((i['rgba'][..., 3] > 128 for i in items if i['name'] == '얼굴'), None)
    if face is None or not face.any(): return []
    ys, xs = np.nonzero(face); x0, x1, d = xs.min(), xs.max(), max(3, int(.06 * (ys.max() - ys.min())))
    lines = []
    for it in items:
        if '뒷머리' not in it['name']: continue
        back = it['rgba'][..., 3] > 128; hit = n = 0
        for x in range(x0 + (x1 - x0) // 5, x1 - (x1 - x0) // 5):  # 볼 가장자리는 빼고 턱 쪽만
            col = np.nonzero(face[:, x])[0]
            if not len(col): continue
            jaw = col.max(); n += 1
            hit += back[max(0, jaw - d):jaw, x].mean() > .8 and back[jaw + 2:jaw + 2 + d, x].mean() < .2
        if n and hit / n > .5: lines.append(f"{it['name']}: 아래 끝이 얼굴의 턱선을 그대로 따라갑니다({hit / n:.0%}). 얼굴을 지운 구멍을 머리카락으로 메운 그림이라 고개를 돌리면 머리카락으로 된 턱이 삐져나옵니다. 얼굴 자리는 둥근 뒤통수의 안쪽(그늘진 머리, 가닥 끝 없음)으로 그리고, 아래 끝은 목덜미에서 끝내거나 등 뒤로 곧게 내려오게 다시 뽑으세요")
    return lines


def doubled(items):
    """위 그림에 그려진 선과 무늬가 밑의 그림에도 같은 자리에 그려져 있으면 알린다: 위의 것이 움직이면 밑의 같은 그림이 드러난다.
    가장자리를 조금 겹쳐 둔 것은 정상이라 빼고, 넓게 겹친 곳만 본다. 같은 부위의 덧그림(왼팔과 왼팔-소매, 신발과 신발-앞)은 함께 움직이니 뺀다."""
    import cv2
    if not items: return []
    H, W = items[0]['rgba'].shape[:2]; s = 900 / max(W, H); w, h = max(1, round(W * s)), max(1, round(H * s)); k = max(3, round(.04 * min(w, h))) | 1
    grow = lambda m, n: cv2.erode(m.astype(np.uint8), np.ones((n, n), np.uint8)) > 0; seen = []; lines = []
    for it in items:
        a = np.asarray(Image.fromarray(it['rgba']).resize((w, h), Image.BOX)).astype(np.int16); on = a[..., 3] > 230; g = cv2.cvtColor(a[..., :3].astype(np.uint8), cv2.COLOR_RGB2GRAY)
        drawn = grow(on, 5) & (np.hypot(cv2.Sobel(g, cv2.CV_32F, 1, 0), cv2.Sobel(g, cv2.CV_32F, 0, 1)) > 90)  # 그려진 선과 무늬
        for low, c, under, lines_under in seen:
            if low.partition('-')[0] == it['name'].partition('-')[0]: continue
            both = on & under
            if both.sum() < k * k: continue
            wide = cv2.morphologyEx(both.astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))) > 0; wide &= grow(both, 5)
            same = wide & drawn & lines_under & (np.abs(a[..., :3] - c).max(-1) < 40); n = same.sum()
            if n < .0003 * w * h or n < .5 * min((wide & drawn).sum(), (wide & lines_under).sum()): continue
            y, x = np.nonzero(same); x0, x1, y0, y1 = [int(v / s) for v in (*np.percentile(x, [2, 98]), *np.percentile(y, [2, 98]))]
            lines.append((n, f"겹친 그림: {it['name']}에 그려진 것이 밑의 {low}에도 그려져 있습니다(x {x0}~{x1}, y {y0}~{y1}). {it['name']}이(가) 움직이면 밑의 같은 그림이 드러납니다. {low}을(를) 그 부분 없이 다시 뽑거나, 한쪽에만 남기고 지우세요(가장자리는 조금 겹쳐 둡니다). 둘이 늘 함께 움직이면 그대로 둡니다"))
        seen.append((it['name'], a[..., :3], on, drawn))
    return [line for _, line in sorted(lines, key=lambda v: -v[0])]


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
    is_orig = lambda f: re.match(r'(원본|original|source)(-[^.]+)?\.', f, re.I)  # 원본-글리치.png처럼 붙은 것은 같은 그림의 다른 상태
    origs = sorted((f for f in files if is_orig(f)), key=lambda f: '-' in f.split('.')[0]); files = [f for f in files if not is_orig(f)]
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
    for line in face_shaped(items) + doubled(items): print(line)
    if origs:
        for line in match(items, [(os.path.splitext(f)[0], np.array(Image.open(os.path.join(folder, f)).convert('RGBA').resize((W, H)))) for f in origs], out): print(line)
        print('원본 대조: 확인-원본대조.png (원본 | 다시 겹친 것 | 빨강=앞뒤가 바뀐 곳, 노랑=원본과 다른 곳). 앞뒤와 다름을 고치고, 그림을 직접 보고 나서 리깅으로 넘어갑니다')


if __name__ == '__main__':
    if len(sys.argv) == 4 and sys.argv[1] == 'gather': gather(*sys.argv[2:])
    else: sys.exit(__doc__)
