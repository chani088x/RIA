"""일러스트 한 장을 움직일 수 있는 레이어로 나눈다. GPU용 PyTorch가 있는 Python으로 실행한다.

  python layers.py cutout <그림> <결과.png>      배경 지우기 (BEN3)
  python layers.py gather <부위 그림 폴더> <결과 폴더>      부위별 그림을 모아 layers.psd로
  python layers.py split  <배경 없는 그림.png> <작업 폴더>   레이어 나누기 (See-through) → layers.psd, parts.json

모델 코드는 ~/.illust2anim 에 있다(setup.cmd가 받는다).
"""
import json, os, sys, types, warnings
os.environ.setdefault('TQDM_DISABLE', '1'); os.environ.setdefault('HF_HUB_DISABLE_SYMLINKS_WARNING', '1'); os.environ.setdefault('DIFFUSERS_VERBOSITY', 'error'); os.environ.setdefault('TRANSFORMERS_VERBOSITY', 'error')
warnings.filterwarnings('ignore')  # 진행 막대와 경고 수백 줄을 숨긴다. 오류는 그대로 나온다
import numpy as np
from PIL import Image

# See-through의 태그 → 레이어 이름. 왼쪽·오른쪽은 캐릭터 기준이다
NAMES = {'back hair': '뒷머리', 'front hair': '앞머리', 'headwear': '머리장식', 'face': '얼굴', 'irides': '눈동자', 'eyebrow': '눈썹', 'eyewhite': '흰자', 'eyelash': '속눈썹',
         'eyewear': '안경', 'ears': '귀', 'earwear': '귀걸이', 'nose': '코', 'mouth': '입', 'neck': '목', 'neckwear': '목장식', 'topwear': '상의', 'handwear': '팔',
         'bottomwear': '하의', 'legwear': '다리', 'footwear': '신발', 'tail': '꼬리', 'wings': '날개', 'objects': '소품'}
HOME = os.path.join(os.path.expanduser('~'), '.illust2anim')
Image.MAX_IMAGE_PIXELS = None  # 큰 일러스트도 연다


def cutout(src, out):
    sys.path.insert(0, os.path.join(HOME, 'ben3'))
    import torch
    from ben3 import BEN3
    im = Image.open(src)
    if im.mode in ('RGBA', 'LA') and np.asarray(im.getchannel('A')).min() < 250:  # 이미 배경이 없는 그림
        im.convert('RGBA').save(out); print('배경이 이미 투명해서 그대로 씁니다'); return
    rgb = im.convert('RGB')
    model = BEN3.from_pretrained('PramaLLC/BEN3', device='cuda' if torch.cuda.is_available() else 'cpu')
    _, mask = model.inference(rgb)
    a = np.asarray(mask.convert('L').resize(rgb.size, Image.LANCZOS)).astype(np.float32) / 255
    c = np.asarray(rgb).astype(np.float32)
    # 가장자리에 밴 배경색을 뺀다: 보이는 색 = 원래 색 * a + 배경 * (1 - a). 배경은 네 귀퉁이의 색으로 본다
    k = max(4, min(rgb.size) // 50)
    bg = np.median(np.concatenate([c[:k, :k].reshape(-1, 3), c[:k, -k:].reshape(-1, 3), c[-k:, :k].reshape(-1, 3), c[-k:, -k:].reshape(-1, 3)]), 0)
    edge = (a > .05) & (a < .98)
    c[edge] = np.clip((c[edge] - bg * (1 - a[edge, None])) / a[edge, None], 0, 255)
    Image.fromarray(np.dstack([c, a * 255]).round().astype(np.uint8), 'RGBA').save(out)
    print(f'배경을 지웠습니다: 캐릭터가 그림의 {a.mean() * 100:.0f}%')


def see_through(square_png, work, resolution, steps=30):
    root = os.path.join(HOME, 'see-through'); common = os.path.join(root, 'common')
    sys.path[:0] = [os.path.join(HOME, 'pylib'), common]
    for n in ('utils', 'modules'):  # ComfyUI의 같은 이름 패키지가 먼저 잡히지 않게 한다
        m = types.ModuleType(n); m.__path__ = [os.path.join(common, n)]; sys.modules[n] = m
    sys.path.insert(0, os.path.join(root, 'inference', 'scripts'))
    here = os.getcwd(); os.chdir(root)  # 설정 파일을 상대 경로로 읽는다
    try:
        # 블록 교체 방식: 그래픽 메모리를 8GB쯤만 쓴다. 다른 프로그램이 GPU를 같이 써도 돌아간다
        import argparse, torch
        import inference_psd_blockswap as B
        from inference_psd_quantized import build_marigold_pipeline, run_layerdiff, run_marigold
        from utils.inference_utils import further_extr
        repo = 'layerdifforg/seethroughv0.0.2_layerdiff3d'
        pipe = B.KDiffusionStableDiffusionXLPipelineBlockSwap.from_pretrained(repo, trans_vae=B.TransparentVAE.from_pretrained(repo, subfolder='trans_vae'),
            unet=B.UNetFrameConditionModel.from_pretrained(repo, subfolder='unet'), scheduler=None)
        pipe.enable_blockswap(device='cuda'); pipe.cache_tag_embeds()
        print('레이어를 그리는 중...', flush=True)
        run_layerdiff(pipe, square_png, work, 42, steps, resolution)
        del pipe; torch.cuda.empty_cache()
        print('앞뒤 순서를 재는 중...', flush=True)
        depth = build_marigold_pipeline(argparse.Namespace(quant_mode='none', cpu_offload=False, repo_id_depth='layerdifforg/seethroughv0.0.1_marigold'))
        run_marigold(depth, square_png, work, 42, 768)
        del depth; torch.cuda.empty_cache()
        further_extr(os.path.join(work, 'src'), rotate=False, save_to_psd=True, tblr_split=True)
    finally:
        os.chdir(here)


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
    apart = rows[~np.isnan(cut[rows])]
    if len(apart) < .3 * len(rows): return None  # 겹쳐 있거나 긴 치마 속: 가를 수 없다
    cut[rows] = np.interp(rows, apart, cut[apart])  # 붙어 있는 줄(허벅지 위)은 가까운 틈의 자리를 이어 쓴다
    left = np.arange(a.shape[1])[None, :] < cut[:, None]; one, two = img.copy(), img.copy()
    one[~left] = 0; two[left] = 0
    return one, two


def split(src, work, resolution=1280):
    import cv2
    os.makedirs(work, exist_ok=True)
    orig = np.asarray(Image.open(src).convert('RGBA'))
    H, W = orig.shape[:2]; S = max(W, H); ox, oy = (S - W) // 2, (S - H) // 2
    square = np.zeros((S, S, 4), np.uint8); square[oy:oy + H, ox:ox + W] = orig
    sq = os.path.join(work, 'src.png'); Image.fromarray(square).save(sq)
    if not os.path.exists(os.path.join(work, 'src.psd.json')):
        see_through(os.path.abspath(sq), os.path.abspath(work), resolution)
    sys.path.insert(0, os.path.join(HOME, 'pylib'))
    from psd_tools import PSDImage
    from psd_tools.constants import Tag
    info = json.load(open(os.path.join(work, 'src.psd.json'), encoding='utf8'))['parts']
    small = PSDImage.open(os.path.join(work, 'src.psd')); R = small.width; k = S / R
    layers = []  # 뒤에서 앞으로
    for l in small:
        im = np.asarray(l.topil().convert('RGBA')); a = im[..., 3]
        if (a > 25).sum() < 30: continue  # 빈 레이어
        full = np.zeros((R, R, 4), np.uint8); full[l.top:l.top + im.shape[0], l.left:l.left + im.shape[1]] = im
        tag, _, side = l.name.partition('-'); side = side if side in ('l', 'r') else ''
        if tag not in NAMES: tag, side = l.name, ''
        pair = halve(full) if tag in ('legwear', 'footwear') and not side else None  # 화면 왼쪽이 캐릭터의 오른쪽
        for side, full in ((('r', pair[0]), ('l', pair[1])) if pair else ((side, full),)):
            layers.append({'name': {'l': '왼', 'r': '오른', '': ''}[side] + NAMES.get(tag, tag), 'tag': tag, 'side': side, 'img': full, 'depth': info.get(l.name, {}).get('depth_median')})
    # 위에 아무것도 없는 곳은 원본 그림의 색을 그대로 쓴다. 생성 모델은 1280px로 그리기 때문에 원본보다 흐리다
    above = np.zeros((R, R), np.float32); out = []
    for L in reversed(layers):
        L['clear'] = 1 - above; a = L['img'][..., 3].astype(np.float32) / 255; above = above + a * (1 - above)
    psd = PSDImage.new(mode='RGBA', size=(W, H), depth=8); parts = []
    for L in layers:
        ys, xs = np.nonzero(L['img'][..., 3] > 8); x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
        X0, Y0, X1, Y1 = [int(v) for v in (max(ox, np.floor(x0 * k)), max(oy, np.floor(y0 * k)), min(ox + W, np.ceil(x1 * k)), min(oy + H, np.ceil(y1 * k)))]
        if X1 <= X0 or Y1 <= Y0: continue
        size = (X1 - X0, Y1 - Y0)
        # 전체를 키우면 메모리를 많이 쓰므로 이 레이어의 범위만 키운다
        src_box = (X0 / k, Y0 / k, X1 / k, Y1 / k)
        def crop_up(m, how):
            M = np.float32([[1 / k, 0, src_box[0] + .5 / k - .5], [0, 1 / k, src_box[1] + .5 / k - .5]])
            return cv2.warpAffine(m, M, size, flags=how | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)
        img = crop_up(L['img'], cv2.INTER_CUBIC if k > 1 else cv2.INTER_AREA).astype(np.float32)
        clear = crop_up(L['clear'], cv2.INTER_LINEAR)
        o = square[Y0:Y1, X0:X1].astype(np.float32)
        t = np.clip((clear - .7) / .25, 0, 1) * (o[..., 3] > 250) * (img[..., 3] > 250)  # 둘 다 불투명한 곳만
        img[..., :3] = img[..., :3] * (1 - t[..., None]) + o[..., :3] * t[..., None]
        # 맨 바깥 윤곽은 원본의 투명도를 따른다
        img[..., 3] = np.where(clear > .95, np.minimum(np.maximum(img[..., 3], o[..., 3] * (img[..., 3] > 128)), np.maximum(o[..., 3], img[..., 3] * (o[..., 3] > 250))), img[..., 3])
        pil = Image.fromarray(np.clip(img, 0, 255).round().astype(np.uint8), 'RGBA')
        made = psd.create_pixel_layer(pil, name=f'L{len(parts)}', top=Y0 - oy, left=X0 - ox, opacity=255)
        made._record.tagged_blocks.set_data(Tag.UNICODE_LAYER_NAME, L['name'])  # 옛 방식 이름 칸에는 한글이 안 들어간다
        parts.append({'name': L['name'], 'tag': L['tag'], 'side': L['side'], 'box': [X0 - ox, Y0 - oy, X1 - ox, Y1 - oy], 'depth': L['depth']})
    psd.save(os.path.join(work, 'layers.psd'))
    json.dump({'size': [W, H], 'parts': parts}, open(os.path.join(work, 'parts.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    print(f'레이어 {len(parts)}장: ' + ', '.join(p['name'] for p in parts))


# 앞뒤 순서를 모를 때 쓰는 기본 순서(뒤 → 앞)
ORDER = ['뒷머리', '날개', '꼬리', '다리', '신발', '목', '하의', '상의', '목장식', '팔', '귀', '얼굴', '입', '코', '흰자', '눈동자', '속눈썹', '눈썹', '안경', '귀걸이', '앞머리', '머리장식', '소품']


def key_out(im, model):
    """배경을 지운다. 테두리가 한 가지 색이면 그 색을 빼고(작은 부위도 정확하다), 아니면 BEN3를 쓴다."""
    import cv2
    if im.mode in ('RGBA', 'LA') and np.asarray(im.getchannel('A')).min() < 250: return np.asarray(im.convert('RGBA')).copy()
    c = np.asarray(im.convert('RGB')).astype(np.float32); h, w = c.shape[:2]; k = max(2, min(h, w) // 100)
    edge = np.concatenate([c[:k].reshape(-1, 3), c[-k:].reshape(-1, 3), c[:, :k].reshape(-1, 3), c[:, -k:].reshape(-1, 3)]); bg = np.median(edge, 0)
    if np.percentile(np.abs(edge - bg).max(1), 90) < 24:
        # 안쪽은 불투명. 가장자리 한 픽셀은 배경색과 섞여 있으니, 색이 0~255에 들어가는 가장 작은 투명도로 풀어낸다
        d = np.abs(c - bg).max(-1); inner = cv2.erode((d > 48).astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
        with np.errstate(divide='ignore', invalid='ignore'):
            a = np.nan_to_num(np.where(c < bg, 1 - c / bg, (c - bg) / (255 - bg)), nan=0, posinf=0).max(-1)
        a = np.where(inner, 1, np.where(d > 20, np.clip(a, 0, 1), 0))
        edge = (a > 0) & ~inner; c[edge] = np.clip((c[edge] - bg * (1 - a[edge, None])) / a[edge, None], 0, 255)
        return np.dstack([c, a * 255]).round().astype(np.uint8)
    _, mask = model().inference(im.convert('RGB'))
    return np.dstack([c, np.asarray(mask.convert('L').resize(im.size, Image.LANCZOS))]).astype(np.uint8)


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
    items = []
    for f in files:
        stem = os.path.splitext(f)[0]; num = re.match(r'(\d+)[\s_.-]+', stem); name = stem[num.end():] if num else stem
        tag, _, side = name.partition('-'); name = {'l': '왼', 'r': '오른'}.get(side, '') + NAMES[tag] if tag in NAMES else name.replace('_', ' ').strip()  # 영어 태그로 온 이름도 받는다
        im = Image.open(os.path.join(folder, f)); note = ''
        if im.size != (W, H):
            note = f'크기 {im.size[0]}×{im.size[1]} → {W}×{H}' + (', 가로세로 비율이 달라 찌그러집니다' if abs(im.width / im.height - W / H) > .02 * W / H else '')
            im = im.resize((W, H), Image.LANCZOS)
        rgba = key_out(im, model)
        base = re.sub(r'^(왼|오른)', '', name); base = re.sub(r'[\s\d]+$', '', base)
        pair = halve(rgba) if name in ('다리', '신발') else None  # 한 장으로 왔으면 좌우로 가른다
        for name, rgba in ((('오른' + name, pair[0]), ('왼' + name, pair[1])) if pair else ((name, rgba),)):
            items.append({'name': name, 'rgba': rgba, 'num': int(num.group(1)) if num else None, 'rank': ORDER.index(base) if base in ORDER else len(ORDER), 'note': note})
    # 파일 이름 앞에 번호가 다 있으면 그 순서(작은 수가 뒤), 아니면 기본 순서
    items.sort(key=(lambda i: i['num']) if all(i['num'] is not None for i in items) else (lambda i: i['rank']))
    psd = PSDImage.new(mode='RGBA', size=(W, H), depth=8); said = []
    # 원본이 있으면 겹쳐 보고 어긋난 부위를 알려 준다 (고치지는 않는다: 가려진 부위는 원본과 달라야 정상이라 자동으로는 구분이 안 된다)
    body = key_out(Image.open(os.path.join(folder, origs[0])), model)[..., 3] > 128 if origs else None
    if body is not None:
        near = cv2.dilate(body.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0; seen = np.zeros_like(body)
        for it in items:
            on = it['rgba'][..., 3] > 128; seen |= on; out_of = (on & ~near).sum() / max(on.sum(), 1)
            if out_of > .08: it['note'] = ', '.join(v for v in (it['note'], f'원본 밖으로 {out_of:.0%} 나감: 위치나 크기가 어긋났거나 배경이 남았습니다') if v)
        missing = (body & ~seen).sum() / max(body.sum(), 1)
    for i, it in enumerate(items):
        ys, xs = np.nonzero(it['rgba'][..., 3] > 8)
        if len(xs) < 20: said.append(f"{it['name']}: 비어 있어서 뺐습니다"); continue
        x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
        made = psd.create_pixel_layer(Image.fromarray(it['rgba'][y0:y1, x0:x1], 'RGBA'), name=f'L{i}', top=int(y0), left=int(x0), opacity=255)
        made._record.tagged_blocks.set_data(Tag.UNICODE_LAYER_NAME, it['name'])
        said.append(it['name'] + (f" ({it['note']})" if it['note'] else ''))
    os.makedirs(out, exist_ok=True); psd.save(os.path.join(out, 'layers.psd'))
    print(f'레이어 {len(said)}장, 뒤에서 앞으로: ' + ', '.join(said))
    if body is not None and missing > .03: print(f'원본의 {missing:.0%}가 어느 부위에도 없습니다. 빠진 부위가 있는지 확인해 주세요')


if __name__ == '__main__':
    cmd, *rest = sys.argv[1:] or ['']
    if cmd == 'cutout' and len(rest) == 2: cutout(*rest)
    elif cmd == 'gather' and len(rest) == 2: gather(*rest)
    elif cmd == 'split' and len(rest) >= 2: split(rest[0], rest[1], *[int(v) for v in rest[2:3]])
    else: sys.exit(__doc__)
