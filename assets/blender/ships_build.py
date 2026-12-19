"""Builds the ubatssim ships in Blender (fartyg.blend → fartyg.glb). Blender X = starboard, Y = forward, Z = up; metres.

Every kind is built at a reference size and laid out beside the others along X. Per kind:
  <kind>Hull   origin on the waterline amidships. Follows the collision prism of src/sim/vesselHull.ts: parallel
               sides and a wedge bow over the forward 15 % of the length at the waterline (the yacht stays inside it).
  <kind>Top    everything above the deck; origin on the centre line at deck height.
  <kind>Light… empties where the navigation lights sit: Mast, Port, Starboard, Stern.
The game scales the hull by beam, draught and length, and the top by beam and length.
"""
import bpy, bmesh, importlib.util, os
from math import sin, cos, pi
from mathutils import Vector

_p = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'ubat_build.py')
_spec = importlib.util.spec_from_file_location('ubat_build', _p)
ub = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ub)

COLL = 'fartyg'
BOW = 0.15  # COLLISION.bowFraction


def rgb(h):
    return tuple(ub.srgb(h)[:3])


GLASS = rgb(0x1a2630)
KINDS = {}  # kind → dict(x0, L, B, T, F)


def setup():
    """Clears the scene of the submarine (saved in ubat.blend) and prepares the ships' collection and material."""
    for name in ('ubat',):
        c = bpy.data.collections.get(name)
        if c:
            for o in list(c.objects):
                me = o.data
                bpy.data.objects.remove(o)
                if me and me.users == 0:
                    bpy.data.meshes.remove(me)
            bpy.data.collections.remove(c)
    for name in ('outerHull', 'pressureHull', 'sail', 'fins', 'propeller'):
        m = bpy.data.materials.get(name)
        if m:
            bpy.data.materials.remove(m)
    if COLL not in bpy.data.collections:
        c = bpy.data.collections.new(COLL)
        bpy.context.scene.collection.children.link(c)
    ub.make_mat('ship', 0xffffff, 0.8, 0.0)
    ub.COLL = COLL


def finish(name, bm, origin, paint, base=1.0):
    return ub.finalize(name, bm, origin, 'ship', paint, base=base)


def empty(name, at):
    old = bpy.data.objects.get(name)
    if old:
        bpy.data.objects.remove(old)
    o = bpy.data.objects.new(name, None)
    o.empty_display_size = 1.0
    o.location = at
    bpy.data.collections[COLL].objects.link(o)
    return o


# ---------------------------------------------------------------- pieces

def house(bm, paint, x0, x1, y0, y1, z0, z1, color, roof=None, wins=None, cols=None):
    """A closed box with shared corners. cols: side → columns; wins: side → (u0, u1, v0, v1) of a window per column."""
    cols = cols or {}
    wins = wins or {}
    corners = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    names = ['aft', 'stbd', 'fwd', 'port']
    ring, seg = [], []
    for s in range(4):
        p, q = Vector(corners[s]), Vector(corners[(s + 1) % 4])
        n = cols.get(names[s], 1)
        for i in range(n):
            ring.append(p.lerp(q, i / n))
            seg.append(names[s])
    bot = [bm.verts.new((p.x, p.y, z0)) for p in ring]
    top = [bm.verts.new((p.x, p.y, z1)) for p in ring]
    n = len(ring)
    for i in range(n):
        j = (i + 1) % n
        q = (bot[i], bot[j], top[j], top[i])
        f = bm.faces.new(q)
        paint[f] = color
        w = wins.get(seg[i])
        if w:
            ub.inset(bm, paint, f, q, w[0], w[1], w[2], w[3], GLASS)
    paint[bm.faces.new(top)] = roof or color
    paint[bm.faces.new(bot[::-1])] = color


def beam(bm, paint, p0, p1, w, color):
    """A square bar between two points."""
    p0, p1 = Vector(p0), Vector(p1)
    d = (p1 - p0).normalized()
    a = d.orthogonal().normalized()
    b = d.cross(a)
    r0 = [bm.verts.new(p0 + (a * sx + b * sy) * w / 2) for sx, sy in ((1, 1), (-1, 1), (-1, -1), (1, -1))]
    r1 = [bm.verts.new(p1 + (a * sx + b * sy) * w / 2) for sx, sy in ((1, 1), (-1, 1), (-1, -1), (1, -1))]
    for k in range(4):
        k1 = (k + 1) % 4
        paint[bm.faces.new((r0[k], r0[k1], r1[k1], r1[k]))] = color
    paint[bm.faces.new(r0[::-1])] = color
    paint[bm.faces.new(r1)] = color


def funnel(bm, paint, x, y, z0, z1, r, body, band, top, n=10):
    h = z1 - z0
    faces, cap = ub.lathe_z(bm, x, y, [(z0, r * 1.08), (z0 + 0.55 * h, r), (z0 + 0.75 * h, r * 0.98), (z1, r * 0.95)], n, cap_top=True, cap_bot=True)
    for (i, k), f in faces.items():
        paint[f] = (body, band, top)[i]
    paint[cap] = rgb(0x151515)


def sail(bm, paint, a, b, c, color, t=0.04):
    """A triangular sail as a thin closed prism (seen from both sides)."""
    a, b, c = Vector(a), Vector(b), Vector(c)
    n = (b - a).cross(c - a).normalized() * t
    f0 = [bm.verts.new(p) for p in (a, b, c)]
    f1 = [bm.verts.new(p + n) for p in (a, b, c)]
    paint[bm.faces.new(f0)] = color
    paint[bm.faces.new(f1[::-1])] = color
    for k in range(3):
        k1 = (k + 1) % 3
        paint[bm.faces.new((f0[k], f1[k], f1[k1], f0[k1]))] = color


def hull(bm, paint, x0, L, B, T, F, side, boot, bottom, deck, sheer=0.25, stern_rise=0.35, yacht=False):
    """The hull from stations along the length; each station: deck edge, boot top, waterline, bilge, keel."""
    bow_start = 0.5 - BOW
    ts = [-0.5, -0.47, -0.42, -0.36, -0.2, 0.0, 0.2, 0.35, 0.38, 0.41, 0.44, 0.47, 0.49, 0.5]
    if yacht:
        ts = [-0.5, -0.44, -0.32, -0.16, 0.0, 0.15, 0.28, 0.38, 0.45, 0.5]
    rings = []
    for t in ts:
        if yacht:
            # Inside the prism: full beam amidships, fine ends.
            hbw = B / 2 * ((1 - 0.4 * (-t / 0.5) ** 1.6) if t <= 0 else (1 - (t / 0.5) ** 2) ** 0.85)
            hbd = hbw + (0.04 * B if t > 0.2 else 0.0) * (1 - t / 0.5)
            hbd = min(hbd, B / 2)
            fz = F * (1 + sheer * (max(0.0, t) / 0.5) ** 2)
            tk = 0.08 + 0.42 * (1 - (abs(t) / 0.5) ** 2)
            bil = min(0.55 * hbw, 0.8 * tk)
        else:
            hbw = B / 2 if t <= bow_start else B / 2 * (0.5 - t) / BOW
            if t < -0.46:
                hbw *= 0.86 + (t + 0.5) / 0.04 * 0.14  # the quarters rounded in, inside the prism
            u = max(0.0, (t - bow_start) / BOW)
            hbd = max(hbw, B / 2 * (1 - u ** 1.9)) if t > bow_start else hbw  # flare at the bow, never beyond the beam
            fz = F * (1 + sheer * max(0.0, (t - 0.1) / 0.4) ** 2)
            tk = T
            if t < -0.36:
                tk = T * (stern_rise + (1 - stern_rise) * (t + 0.5) / 0.14)  # the run rises to the stern
            if t > 0.47:
                tk = T * (1 - 0.6 * (t - 0.47) / 0.03)  # forefoot
            bil = min(0.12 * B, 0.4 * tk)
        hbw = max(hbw, 0.02)
        hbd = max(hbd, 0.03)
        bil = min(bil, hbw * 0.9)
        zs = min(0.14 * T if not yacht else 0.12, 0.5 * fz)
        hbs = hbw + (hbd - hbw) * zs / fz
        half = [(hbd, fz), (hbs, zs), (hbw, 0.0), (hbw, -tk + bil), (hbw - bil, -tk)]
        pts = half + [(0.0, -tk)] + [(-x, z) for x, z in reversed(half)]
        rings.append([bm.verts.new((x0 + px, t * L, pz)) for px, pz in pts])
    n = len(rings[0])
    for i in range(len(rings) - 1):
        for k in range(n - 1):
            f = bm.faces.new((rings[i][k], rings[i][k + 1], rings[i + 1][k + 1], rings[i + 1][k]))
            paint[f] = side if k in (0, n - 2) else boot if k in (1, n - 3) else bottom
        paint[bm.faces.new((rings[i][n - 1], rings[i][0], rings[i + 1][0], rings[i + 1][n - 1]))] = deck
    paint[bm.faces.new(rings[0])] = side
    paint[bm.faces.new(rings[-1][::-1])] = side


def lights(kind, x0, mast, port, stbd, stern):
    for name, p in (('Mast', mast), ('Port', port), ('Starboard', stbd), ('Stern', stern)):
        empty(f'{kind}Light{name}', (x0 + p[0], p[1], p[2]))


# ---------------------------------------------------------------- the four kinds

def build_freighter(x0=0.0):
    L, B, T = 130.0, 130 * 0.155, 130 * 0.06
    F = max(1.5, 0.8 * T)
    KINDS['freighter'] = dict(x0=x0, L=L, B=B, T=T, F=F)
    red, cream, buff = rgb(0x5a2420), rgb(0xe8e4da), rgb(0xc9a45c)
    bm, paint = ub.new_bm()
    hull(bm, paint, x0, L, B, T, F, red, rgb(0x1c1c1c), rgb(0x7a2a22), rgb(0x6b4034), sheer=0.3)
    finish('freighterHull', bm, (x0, 0, 0), paint)
    bm, paint = ub.new_bm()
    hatch = rgb(0x3d4a3a)
    for yc in (0.27, 0.13, -0.01, -0.15):
        house(bm, paint, x0 - 0.31 * B, x0 + 0.31 * B, (yc - 0.05) * L, (yc + 0.05) * L, F - 0.3, F + 1.5, hatch, roof=rgb(0x4a5a46))
    for yp in (0.20, -0.08):
        y = yp * L
        beam(bm, paint, (x0, y, F - 0.2), (x0, y, F + 16), 0.9, buff)
        beam(bm, paint, (x0 - 4, y, F + 13), (x0 + 4, y, F + 13), 0.5, buff)
        for sx in (-1, 1):
            for sy in (-1, 1):
                beam(bm, paint, (x0 + sx * 1.6, y + sy * 0.6, F + 2.5), (x0 + sx * 3.2, y + sy * 0.055 * L, F + 10.5), 0.4, buff)
    beam(bm, paint, (x0, 0.37 * L, F), (x0, 0.37 * L, F + 12), 0.6, buff)  # foremast
    port = (0.25, 0.75, 0.45, 0.78)
    house(bm, paint, x0 - 0.47 * B, x0 + 0.47 * B, -0.455 * L, -0.265 * L, F - 0.2, F + 2.7, cream,
          wins=dict(stbd=port, port=port, fwd=port, aft=port), cols=dict(stbd=9, port=9, fwd=6, aft=6))
    house(bm, paint, x0 - 0.42 * B, x0 + 0.42 * B, -0.45 * L, -0.275 * L, F + 2.7, F + 5.4, cream,
          wins=dict(stbd=port, port=port, fwd=port, aft=port), cols=dict(stbd=8, port=8, fwd=5, aft=5))
    house(bm, paint, x0 - 0.36 * B, x0 + 0.36 * B, -0.44 * L, -0.335 * L, F + 5.4, F + 8.1, cream,
          wins=dict(stbd=port, port=port, aft=port), cols=dict(stbd=5, port=5, aft=4))
    bridge = (0.1, 0.9, 0.4, 0.85)
    house(bm, paint, x0 - 0.5 * B, x0 + 0.5 * B, -0.335 * L, -0.285 * L, F + 5.4, F + 8.1, cream, roof=rgb(0xbdb9ae),
          wins=dict(fwd=bridge, stbd=bridge, port=bridge), cols=dict(fwd=9, stbd=2, port=2))
    funnel(bm, paint, x0, -0.40 * L, F + 8.1, F + 15, 2.3, red, cream, rgb(0x151515))
    ym = -0.31 * L
    beam(bm, paint, (x0, ym, F + 8.1), (x0, ym, F + 15.5), 0.35, buff)
    beam(bm, paint, (x0 - 2.5, ym, F + 13), (x0 + 2.5, ym, F + 13), 0.2, buff)
    finish('freighterTop', bm, (x0, 0, F), paint)
    lights('freighter', x0, (0, ym, F + 15.7), (-0.5 * B, ym, F + 7.2), (0.5 * B, ym, F + 7.2), (0, -0.5 * L, F + 1.2))


def build_ferry(x0=40.0):
    L, B, T = 100.0, 100 * 0.17, 100 * 0.045
    F = max(1.5, 0.8 * T)
    KINDS['ferry'] = dict(x0=x0, L=L, B=B, T=T, F=F)
    white, blue = rgb(0xf0f0ea), rgb(0x1f5fa8)
    bm, paint = ub.new_bm()
    hull(bm, paint, x0, L, B, T, F, white, blue, rgb(0x7a2a22), rgb(0x8a8f8c), sheer=0.12, stern_rise=0.5)
    finish('ferryHull', bm, (x0, 0, 0), paint)
    bm, paint = ub.new_bm()
    win = (0.2, 0.8, 0.4, 0.8)
    house(bm, paint, x0 - 0.49 * B, x0 + 0.49 * B, -0.46 * L, 0.33 * L, F - 0.2, F + 4.6, blue, roof=rgb(0x8a8f8c))
    house(bm, paint, x0 - 0.47 * B, x0 + 0.47 * B, -0.42 * L, 0.30 * L, F + 4.6, F + 7.3, white, roof=rgb(0x8a8f8c),
          wins=dict(stbd=win, port=win, fwd=win, aft=win), cols=dict(stbd=22, port=22, fwd=6, aft=6))
    house(bm, paint, x0 - 0.43 * B, x0 + 0.43 * B, -0.36 * L, 0.24 * L, F + 7.3, F + 10.0, white, roof=rgb(0xb9bdb9),
          wins=dict(stbd=win, port=win, aft=win), cols=dict(stbd=18, port=18, aft=5))
    bridge = (0.08, 0.92, 0.4, 0.88)
    house(bm, paint, x0 - 0.5 * B, x0 + 0.5 * B, 0.16 * L, 0.235 * L, F + 10.0, F + 12.6, white, roof=rgb(0xb9bdb9),
          wins=dict(fwd=bridge, stbd=bridge, port=bridge), cols=dict(fwd=10, stbd=2, port=2))
    funnel(bm, paint, x0, -0.2 * L, F + 10.0, F + 17, 2.6, blue, white, rgb(0x151515))
    orange = rgb(0xe0661f)
    for yc in (0.0, -0.15):
        for sx in (-1, 1):
            a, b = sx * 0.40 * B, sx * 0.49 * B
            house(bm, paint, x0 + min(a, b), x0 + max(a, b), yc * L - 3.5, yc * L + 3.5, F + 7.7, F + 9.0, orange)
    ym = 0.19 * L
    beam(bm, paint, (x0, ym, F + 12.6), (x0, ym, F + 18), 0.35, white)
    beam(bm, paint, (x0 - 2.2, ym, F + 16), (x0 + 2.2, ym, F + 16), 0.2, white)
    finish('ferryTop', bm, (x0, 0, F), paint)
    lights('ferry', x0, (0, ym, F + 18.2), (-0.5 * B, 0.2 * L, F + 11.5), (0.5 * B, 0.2 * L, F + 11.5), (0, -0.5 * L, F + 1.5))


def build_fishing(x0=70.0):
    L, B, T = 18.0, 6.0, 3.0
    F = max(1.5, 0.8 * T)
    KINDS['fishing'] = dict(x0=x0, L=L, B=B, T=T, F=F)
    blue, white = rgb(0x1f4f7a), rgb(0xf2f2ee)
    bm, paint = ub.new_bm()
    hull(bm, paint, x0, L, B, T, F, blue, white, rgb(0x5a2420), rgb(0x7a6a50), sheer=0.35, stern_rise=0.45)
    finish('fishingHull', bm, (x0, 0, 0), paint)
    bm, paint = ub.new_bm()
    win = (0.12, 0.88, 0.45, 0.85)
    house(bm, paint, x0 - 0.3 * B, x0 + 0.3 * B, 0.05 * L, 0.3 * L, F - 0.1, F + 2.5, white, roof=rgb(0xc9c4b8),
          wins=dict(fwd=win, stbd=win, port=win, aft=win), cols=dict(fwd=3, stbd=3, port=3, aft=2))
    ym = 0.15 * L
    beam(bm, paint, (x0, ym, F + 2.5), (x0, ym, F + 6.0), 0.15, white)
    beam(bm, paint, (x0 - 0.7, ym, F + 3.3), (x0 + 0.7, ym, F + 3.3), 0.14, rgb(0x303030))  # radar scanner
    orange = rgb(0xd9822b)
    yg = -0.42 * L
    for sx in (-1, 1):
        beam(bm, paint, (x0 + sx * 0.38 * B, yg, F - 0.1), (x0 + sx * 0.3 * B, yg, F + 4.0), 0.22, orange)
    beam(bm, paint, (x0 - 0.32 * B, yg, F + 4.0), (x0 + 0.32 * B, yg, F + 4.0), 0.22, orange)
    house(bm, paint, x0 - 1.5, x0 + 1.5, -0.33 * L, -0.22 * L, F - 0.1, F + 1.1, rgb(0x3a4a3c))  # net drum
    house(bm, paint, x0 - 1.0, x0 + 1.0, -0.15 * L, -0.02 * L, F - 0.1, F + 0.4, rgb(0x8a8f8c))  # fish hold hatch
    finish('fishingTop', bm, (x0, 0, F), paint)
    lights('fishing', x0, (0, ym, F + 6.1), (-0.3 * B, 0.2 * L, F + 2.2), (0.3 * B, 0.2 * L, F + 2.2), (0, -0.5 * L, F + 1.0))


def build_sail(x0=90.0):
    L, B, T = 11.0, 3.6, 1.9
    F = 1.0  # a yacht's deck, lower than the collision prism's freeboard
    KINDS['sail'] = dict(x0=x0, L=L, B=B, T=T, F=F)
    white, navy = rgb(0xf4f4f0), rgb(0x1b2f52)
    bm, paint = ub.new_bm()
    hull(bm, paint, x0, L, B, T, F, white, navy, rgb(0x23364f), rgb(0xd9d2c0), sheer=0.2, yacht=True)
    for f in ub.box(bm, x0 - 0.09, x0 + 0.09, -0.3, 1.3, -T, -0.35):  # fin keel
        paint[f] = rgb(0x23364f)
    for f in ub.box(bm, x0 - 0.04, x0 + 0.04, -4.7, -4.3, -1.3, -0.1):  # rudder
        paint[f] = rgb(0x23364f)
    finish('sailHull', bm, (x0, 0, 0), paint)
    bm, paint = ub.new_bm()
    win = (0.2, 0.8, 0.3, 0.7)
    house(bm, paint, x0 - 0.28 * B, x0 + 0.28 * B, -0.12 * L, 0.18 * L, F - 0.05, F + 0.5, rgb(0xeeeae0),
          wins=dict(stbd=win, port=win), cols=dict(stbd=3, port=3))
    ym = 0.08 * L
    grey = rgb(0xc8c8c8)
    beam(bm, paint, (x0, ym, F), (x0, ym, F + 14.5), 0.14, grey)
    a = 0.25  # the mainsail sheeted out to starboard
    clew = (x0 + sin(a) * 4.5, ym - cos(a) * 4.5, F + 1.6)
    beam(bm, paint, (x0, ym, F + 1.5), (clew[0], clew[1], F + 1.5), 0.1, grey)
    cloth = rgb(0xf6f3ea)
    sail(bm, paint, (x0, ym - 0.1, F + 1.6), (x0, ym - 0.1, F + 14.0), clew, cloth)
    sail(bm, paint, (x0, 0.1 * L, F + 11.6), (x0, 0.49 * L, F + 0.4), (x0 + 0.6, 0.12 * L, F + 0.8), cloth)
    finish('sailTop', bm, (x0, 0, F), paint)
    lights('sail', x0, (0, ym, F + 14.6), (-0.25, 0.47 * L, F + 0.7), (0.25, 0.47 * L, F + 0.7), (0, -0.5 * L, F + 0.8))


def build_all():
    setup()
    build_freighter()
    build_ferry()
    build_fishing()
    build_sail()


def stats():
    out = {}
    for ob in bpy.data.collections[COLL].objects:
        if ob.type != 'MESH':
            out[ob.name] = [round(c, 3) for c in ob.location]
            continue
        me = ob.data
        ws = [ob.matrix_world @ v.co for v in me.vertices]
        out[ob.name] = dict(tris=sum(len(p.vertices) - 2 for p in me.polygons), origin=[round(c, 3) for c in ob.location],
                            min=[round(min(w[i] for w in ws), 3) for i in range(3)], max=[round(max(w[i] for w in ws), 3) for i in range(3)])
    return out


def render(outdir, tag):
    """One picture per kind (the others hidden), from off the starboard bow, and one from the side."""
    sc = bpy.context.scene
    cam = bpy.data.objects.get('Camera')
    sc.camera = cam
    cam.rotation_mode = 'QUATERNION'
    cam.data.clip_end = 2000
    os.makedirs(outdir, exist_ok=True)
    paths = []
    objs = list(bpy.data.collections[COLL].objects)
    for kind, k in KINDS.items():
        for o in objs:
            o.hide_render = not o.name.startswith(kind)
        L, x0, F = k['L'], k['x0'], k['F']
        for view in ('snett', 'sida'):
            if view == 'snett':
                cam.data.type = 'PERSP'
                cam.data.lens = 50
                S = {'fishing': 1.7, 'sail': 2.6}.get(kind, 1.0) * L
                loc = Vector((x0 + 0.75 * S, 0.95 * S, 0.4 * S))
                tgt = Vector((x0, 0, F + (6.5 if kind == 'sail' else 2.0 if kind == 'fishing' else 0.04 * L)))
                sc.render.resolution_x, sc.render.resolution_y = 1400, 800
            else:
                cam.data.type = 'ORTHO'
                h = {'sail': 19.0, 'fishing': 13.0}.get(kind, 0.36 * L)
                cam.data.ortho_scale = max(1.12 * L, h * 1800 / 700)
                zc = {'sail': 7.0, 'fishing': 2.8}.get(kind, F + 0.03 * L)
                loc = Vector((x0 + 3 * L, 0, zc))
                tgt = Vector((x0, 0, zc))
                sc.render.resolution_x, sc.render.resolution_y = 1800, 700
            cam.location = loc
            cam.rotation_quaternion = (tgt - loc).to_track_quat('-Z', 'Y')
            p = os.path.join(outdir, f'{tag}_{kind}_{view}.png')
            sc.render.filepath = p
            bpy.ops.render.render(write_still=True)
            paths.append(p)
    for o in objs:
        o.hide_render = False
    sc.render.filepath = '//render'
    return paths
