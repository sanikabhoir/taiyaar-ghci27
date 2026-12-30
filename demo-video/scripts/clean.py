# python3 scripts/clean.py [sceneId ...] : marks frames that show grey loading blocks, so build.mjs leaves them out (the frame before stays on screen)
import json, os, sys, glob
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '.work', 'frames')
def grey(p):
    im = Image.open(p); im.draft('RGB', (480, 270)); a = np.asarray(im.convert('RGB')).astype(int)
    return float(((a.max(2) - a.min(2) < 8) & (a[:, :, 0] > 215) & (a[:, :, 0] < 242)).mean()) > 0.04
if __name__ == '__main__':
    ids = sys.argv[1:] or sorted(d for d in os.listdir(R) if d.startswith('scene-') and d[6:8] not in ('01', '02', '12', '13'))
    with ProcessPoolExecutor(6) as ex:
        for i in ids:
            f = os.path.join(R, i, 'meta.json'); m = json.load(open(f))
            for fr, g in zip(m['frames'], ex.map(grey, [os.path.join(R, i, x['n']) for x in m['frames']], chunksize=16)): fr['skip'] = g
            m['frames'][0]['skip'] = False; json.dump(m, open(f, 'w'))
            s = [x for x in m['frames'] if x['skip']]; print(i, len(s), 'of', len(m['frames']), sorted({round((x['t'] - m['t0']) / 1000, 1) for x in s}))
