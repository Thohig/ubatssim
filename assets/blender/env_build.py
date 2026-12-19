"""Builds what stands and swims in the sea of ubatssim in Blender (miljo.blend → miljo.glb).

Blender X = starboard, Y = forward, Z = up, metres. Every object has its origin where the game places it, and they
all lie at the scene's origin (the file is a parts box, not a scene). Colours are vertex colours on one white
material; the game multiplies them by the instance's colour where there is one (trees, houses).

  whale<Kind>Body, whale<Kind>Tail   Clicks (sperm whale), Song (humpback), Pulse (fin whale), Whistle (killer
                                     whale): one metre long, nose at Y +0.5, scaled by the animal's length; the tail's
                                     origin is the joint it beats about (X axis)
  lighthouse                         on its rock, 15 m; lighthouseLamp (empty) where the lamp shines
  buoyRed, buoyGreen, buoyYellow     origin at the waterline; buoyLamp (empty)
  wreck0, wreck1                     the wrecks of SHELF_TERRAIN, bow at +Y, origin on the bottom beside the keel
  tree, house, houseWindows          drawn in thousands: 12, 44 and 10 triangles
"""
import bpy, bmesh, importlib.util, os
from math import sin, cos, pi, sqrt
from mathutils import Vector

_p = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'room_build.py')
_spec = importlib.util.spec_from_file_location('room_build', _p)
rb = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(rb)
ub = rb.ub
rgb, mul = rb.rgb, rb.mul

COLL = 'miljo'
WHITE = (1.0, 1.0, 1.0)


def mix(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def hash01(*k):
    """A fixed pseudo-random number in 0…1 from integers (no random module: the build is repeatable)."""
    h = 2166136261
    for v in k:
        h = ((h ^ (int(v) & 0xffffffff)) * 16777619) & 0xffffffff
    h ^= h >> 15
    h = (h * 2246822519) & 0xffffffff
    h ^= h >> 13
    return h / 0xffffffff


def setup():
    for name in ('fartyg', 'ubat', 'manoverrum', COLL):
        c = bpy.data.collections.get(name)
        if c:
            for o in list(c.objects):
                me = o.data
                bpy.data.objects.remove(o)
                if me and getattr(me, 'users', 1) == 0:
                    bpy.data.meshes.remove(me)
            bpy.data.collections.remove(c)
    for m in list(bpy.data.materials):
        bpy.data.materials.remove(m)
    c = bpy.data.collections.new(COLL)
    bpy.context.scene.collection.children.link(c)
    ub.make_mat('paint', 0xffffff, 0.8, 0.0)
    ub.COLL = COLL
    rb.COLL = COLL
    rb.MAT = 'paint'


def empty(name, at):
    old = bpy.data.objects.get(name)
    if old:
        bpy.data.objects.remove(old)
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = 0.3
    e.location = at
    bpy.data.collections[COLL].objects.link(e)
    return e


# ---------------------------------------------------------------- helpers

def loft(b, rings, colour, cap0=True, cap1=True):
    """Skins rings of points (all the same count, closed); `colour(centre)` paints each face."""
    vs = [[b.bm.verts.new(p) for p in ring] for ring in rings]
    n = len(vs[0])
    for i in range(len(vs) - 1):
        for k in range(n):
            k1 = (k + 1) % n
            f = b.bm.faces.new((vs[i][k], vs[i][k1], vs[i + 1][k1], vs[i + 1][k]))
            b.paint[f] = colour(f.calc_center_median())
    for ring, on in ((vs[0][::-1], cap0), (vs[-1], cap1)):
        if on:
            f = b.bm.faces.new(ring)
            b.paint[f] = colour(f.calc_center_median())


def lathe(b, profile, colour, n=16, cap_top=True, cap_bottom=False):
    """Turns (radius, z) points round the Z axis."""
    rings = [[Vector((r * cos(2 * pi * k / n), r * sin(2 * pi * k / n), z)) for k in range(n)] for r, z in profile]
    loft(b, rings, colour, cap_bottom, cap_top)


def slab(b, pts, thick, col):
    """A flat fin: the outline `pts` (in order), `thick` across it (a vector)."""
    t = Vector(thick) / 2
    a = [b.bm.verts.new(Vector(p) - t) for p in pts]
    c = [b.bm.verts.new(Vector(p) + t) for p in pts]
    b.paint[b.bm.faces.new(a[::-1])] = col
    b.paint[b.bm.faces.new(c)] = col
    n = len(pts)
    for k in range(n):
        k1 = (k + 1) % n
        b.paint[b.bm.faces.new((a[k], a[k1], c[k1], c[k]))] = col


# ---------------------------------------------------------------- whales

def section(y, hw, hh, zc, n, power):
    """A body section at y: a superellipse (power 2 round, higher squarer)."""
    out = []
    for k in range(n):
        a = 2 * pi * k / n
        cx, sz = cos(a), sin(a)
        out.append(Vector((hw * abs(cx) ** (2 / power) * (1 if cx >= 0 else -1), y, zc + hh * abs(sz) ** (2 / power) * (1 if sz >= 0 else -1))))
    return out


JOINT = -0.40  # where the tail beats


def whale(kind, back, belly, profile, dorsal, pectoral, power=2.0, marks=None):
    """`profile`: (t, half width, half height, centre z, [power]) from the nose (t 0) to the tail's joint (t 1)."""
    n = 12
    b = rb.Build()

    def colour(c):
        # Counter-shaded: the belly paler than the back, by height on the section.
        hw_here = max(1e-4, max(p[2] for p in profile))
        k = min(1.0, max(0.0, 0.5 - c.z / (2 * hw_here) * 1.6))
        col = mix(back, belly, k ** 2)
        if marks:
            col = marks(c, col)
        return col

    rings = []
    for p in profile:
        t, hw, hh, zc = p[:4]
        y = 0.5 + (JOINT - 0.5) * t
        rings.append(section(y, hw, hh, zc, n, p[4] if len(p) > 4 else power))
    loft(b, rings, colour)
    # Dorsal fin: (t, height, chord, rake).
    t, h, chord, rake = dorsal
    y = 0.5 + (JOINT - 0.5) * t
    top = max(hh + zc for tt, hw, hh, zc, *_ in profile if abs(tt - t) < 0.2) if any(abs(p[0] - t) < 0.2 for p in profile) else 0.08
    z0 = top - 0.012
    slab(b, [(0, y + chord / 2, z0), (0, y - chord / 2, z0), (0, y - chord / 2 - rake * 0.3, z0 + h), (0, y - chord / 2 + chord * 0.25 - rake, z0 + h)], (0.012, 0, 0), back)
    # Pectoral fins: (t, length, chord), swept back and a little down.
    t, ln, chord = pectoral
    y = 0.5 + (JOINT - 0.5) * t
    hw = max(p[1] for p in profile if abs(p[0] - t) < 0.2) if any(abs(p[0] - t) < 0.2 for p in profile) else 0.08
    for s in (-1, 1):
        root = Vector((s * hw * 0.8, y, -0.03))
        tip = root + Vector((s * ln * 0.75, -ln * 0.6, -ln * 0.25))
        slab(b, [root + Vector((0, chord / 2, 0)), root - Vector((0, chord / 2, 0)), tip - Vector((0, chord * 0.3, 0)), tip + Vector((0, chord * 0.15, 0))], (0, 0, 0.01), mix(back, belly, 0.3 if kind == 'Song' else 0.0))
    if marks:
        marks(None, None, b)
    b.finish(f'whale{kind}Body')
    # The tail: the stock from the joint and the flukes, beating about the joint.
    tb = rb.Build()
    last = profile[-1]
    stock = [section(JOINT, last[1], last[2], last[3], 8, 2.0), section(-0.46, 0.008, 0.012, last[3], 8, 2.0)]
    loft(tb, stock, lambda c: back)
    z = last[3]
    span = 0.14
    for s in (-1, 1):
        slab(tb, [(0, -0.43, z), (s * span, -0.5, z), (s * span * 0.75, -0.515, z), (0, -0.485, z)], (0, 0, 0.008), back)
    tb.finish(f'whale{kind}Tail', (0, JOINT, z))


def orca_marks(c, col, b=None):
    white = (0.92, 0.92, 0.9)
    if b is not None:  # the eye patches, as marks on the skin
        for s in (-1, 1):
            b.plate((s * 0.068, 0.33, 0.035), (s, 0.25, 0.35), (0, 1, 0), 0.075, 0.03, white, 0.004)
        return None
    # The eye patch, the saddle behind the fin and the white belly.
    if -0.12 < c.y < -0.02 and c.z > 0.07:
        return (0.45, 0.46, 0.48)
    if c.z < -0.045 and c.y > -0.3:
        return white
    return col


def whales():
    # Sperm whale: the big square head, a low hump for a fin, small flippers.
    whale('Clicks', rgb(0x4a4744), rgb(0x6a6661),
          [(0.0, 0.06, 0.085, 0.01, 4.0), (0.03, 0.085, 0.105, 0.01, 4.0), (0.3, 0.095, 0.11, 0.005, 3.0), (0.5, 0.095, 0.1, 0.0), (0.72, 0.06, 0.07, 0.0), (0.9, 0.028, 0.04, 0.0), (1.0, 0.014, 0.024, 0.0)],
          (0.7, 0.025, 0.09, 0.03), (0.33, 0.07, 0.05))
    # Humpback: stout, with the long flippers.
    whale('Song', rgb(0x2b3036), rgb(0xb8bcc0),
          [(0.0, 0.012, 0.012, -0.01), (0.06, 0.055, 0.045, -0.01), (0.22, 0.09, 0.09, 0.0), (0.42, 0.105, 0.108, 0.0), (0.62, 0.085, 0.09, 0.0), (0.82, 0.04, 0.05, 0.0), (1.0, 0.014, 0.024, 0.0)],
          (0.68, 0.03, 0.07, 0.04), (0.32, 0.28, 0.06))
    # Fin whale: long and slender, a small fin far aft.
    whale('Pulse', rgb(0x3b434b), rgb(0xc8ccd0),
          [(0.0, 0.008, 0.008, -0.005), (0.08, 0.04, 0.03, -0.005), (0.25, 0.068, 0.062, 0.0), (0.45, 0.075, 0.075, 0.0), (0.68, 0.055, 0.06, 0.0), (0.86, 0.028, 0.036, 0.0), (1.0, 0.012, 0.02, 0.0)],
          (0.74, 0.03, 0.05, 0.04), (0.3, 0.1, 0.04))
    # Killer whale: black and white, the tall fin.
    whale('Whistle', rgb(0x0f1012), rgb(0x0f1012),
          [(0.0, 0.01, 0.012, -0.005), (0.06, 0.05, 0.045, 0.0), (0.22, 0.09, 0.09, 0.0), (0.42, 0.105, 0.105, 0.0), (0.64, 0.08, 0.085, 0.0), (0.84, 0.035, 0.045, 0.0), (1.0, 0.014, 0.024, 0.0)],
          (0.45, 0.2, 0.1, 0.07), (0.3, 0.13, 0.08), marks=orca_marks)


# ---------------------------------------------------------------- lighthouse and buoys

def lighthouse():
    b = rb.Build()
    white, red, dark, stone = rgb(0xf2f2ee), rgb(0xb02020), rgb(0x23282c), rgb(0x8a8880)

    def tower(c):
        if 7.0 < c.z < 9.0 and c.to_2d().length > 1.0:
            return red
        return white

    lathe(b, [(2.3, -1.5), (2.2, 0.0), (1.95, 0.5)], lambda c: stone, 16, cap_top=True)
    r_at = lambda z: 1.6 - (z - 0.5) / 11.5 * 0.5
    lathe(b, [(r_at(z), z) for z in (0.5, 4.0, 7.0, 9.0, 12.0)], tower, 16, cap_top=False)
    lathe(b, [(1.1, 12.0), (1.75, 12.0), (1.75, 12.18), (1.1, 12.18)], lambda c: dark, 16, cap_top=True)   # gallery
    for k in range(8):                                                                                   # rail
        a = 2 * pi * (k + 0.5) / 8
        b.tube((1.68 * cos(a), 1.68 * sin(a), 12.18), (1.68 * cos(a), 1.68 * sin(a), 13.0), 0.03, dark, 4)
    lathe(b, [(1.68, 12.96), (1.72, 12.96), (1.72, 13.02), (1.68, 13.02)], lambda c: dark, 16, cap_top=False)
    lathe(b, [(0.85, 12.18), (0.85, 12.5)], lambda c: white, 12, cap_top=True)                           # lantern's foot
    for k in range(6):                                                                                   # its bars
        a = 2 * pi * k / 6
        b.tube((0.8 * cos(a), 0.8 * sin(a), 12.5), (0.8 * cos(a), 0.8 * sin(a), 13.7), 0.035, dark, 4)
    lathe(b, [(0.95, 13.7), (0.9, 13.8), (0.12, 14.6), (0.0, 14.62)], lambda c: red, 12, cap_bottom=True, cap_top=False)
    b.tube((0, 0, 14.6), (0, 0, 15.0), 0.03, dark, 4)
    # A door and three windows up the tower.
    b.plate((0, -1.57, 1.5), (0, -1, 0.04), (1, 0, 0), 0.8, 1.9, rgb(0x3a2a20), 0.02)
    for z, a in ((4.5, 0.4), (7.9, 2.2), (10.6, 4.0)):
        r = 1.6 - (z - 0.5) / 11.5 * 0.5
        n = Vector((cos(a), sin(a), 0.04))
        b.plate((r * cos(a), r * sin(a), z), n, (-sin(a), cos(a), 0), 0.4, 0.7, dark, 0.02)
    b.finish('lighthouse')
    empty('lighthouseLamp', (0, 0, 13.1))


def buoy(name, colour, top):
    b = rb.Build()
    dark = rgb(0x22262a)
    c = lambda _c: colour
    # The float (most of it under water), the tower and the topmark.
    lathe(b, [(0.35, -1.6), (0.95, -0.9), (1.0, 0.25), (0.75, 0.5), (0.3, 0.6)], c, 12, cap_top=True, cap_bottom=True)
    for k in range(4):
        a = pi / 4 + pi / 2 * k
        b.tube((0.55 * cos(a), 0.55 * sin(a), 0.5), (0.2 * cos(a), 0.2 * sin(a), 2.7), 0.04, colour, 4)
    lathe(b, [(0.5, 1.3), (0.52, 1.3), (0.52, 1.36), (0.5, 1.36)], c, 8, cap_top=False)
    lathe(b, [(0.26, 2.7), (0.26, 2.78)], lambda _c: dark, 8, cap_top=True, cap_bottom=True)
    if top == 'can':
        lathe(b, [(0.42, 2.85), (0.42, 3.5)], c, 12, cap_top=True, cap_bottom=True)
    elif top == 'cone':
        lathe(b, [(0.5, 2.85), (0.0, 3.6)], c, 12, cap_top=False, cap_bottom=True)
    else:  # a cross for a special mark
        for s in (-1, 1):
            slab(b, [(-0.4, 0, 2.9 + (0.0 if s > 0 else 0.62)), (-0.32, 0, 2.9 + (0.0 if s > 0 else 0.62) - s * -0.0), (0.4, 0, 2.9 + (0.62 if s > 0 else 0.0)), (0.32, 0, 2.9 + (0.62 if s > 0 else 0.0))], (0, 0.06, 0), colour)
    b.tube((0, 0, 2.78), (0, 0, 3.75), 0.035, dark, 4)
    b.finish(name)


def buoys():
    buoy('buoyRed', rgb(0xd02a20), 'can')
    buoy('buoyGreen', rgb(0x1f8a3a), 'cone')
    buoy('buoyYellow', rgb(0xf2c21a), 'cross')
    empty('buoyLamp', (0, 0, 3.8))


# ---------------------------------------------------------------- wrecks

def wreck(i, L, B, H, trawler):
    """A ship on the bottom: bow at +Y, keel a little into the mud, the hull 0.75·H high (as the terrain has it)."""
    b = rb.Build()
    rust, growth, dark = rgb(0x4a3a2c), rgb(0x3f4a3a), rgb(0x0e1114)
    z0, z1 = -0.075 * H, 0.675 * H

    def colour(c):
        # Rust with growth in patches, thicker on what faces up.
        k = hash01(i, round(c.x * 0.7), round(c.y * 0.35), round(c.z * 0.9))
        up = 0.25 if c.z > z1 - 0.2 else 0.0
        return mul(mix(rust, growth, min(1.0, k * 0.9 + up)), 0.8 + 0.3 * hash01(i, round(c.y), 7))

    n = 10
    stations = [-0.5, -0.47, -0.4, -0.2, 0.0, 0.2, 0.34, 0.43, 0.48, 0.5]
    rings = []
    for s in stations:
        w = B / 2 * (1.0 if -0.42 < s < 0.3 else max(0.06, (0.5 - s) / 0.2) if s >= 0.3 else max(0.45, (s + 0.5) / 0.08 * 0.55 + 0.45))
        sheer = z1 + (0.06 * H if s > 0.34 else 0.0)
        ring = []
        for k in range(n):
            # A U section: up the port side, round the bilge, up the starboard side.
            a = pi * k / (n - 1)
            x = -w * cos(a)
            z = z0 + (sheer - z0) * (1 - sin(a) ** 0.6)
            ring.append(Vector((x, s * L, z)))
        rings.append(ring)
    vs = [[b.bm.verts.new(p) for p in ring] for ring in rings]
    hole = {(4, 2), (4, 3), (5, 2)} if not trawler else {(3, 6), (3, 7)}  # torn plating amidships
    for a in range(len(vs) - 1):
        for k in range(n - 1):
            f = b.bm.faces.new((vs[a][k], vs[a + 1][k], vs[a + 1][k + 1], vs[a][k + 1]))
            b.paint[f] = dark if (a, k) in hole else colour(f.calc_center_median())
            b.shell.append((f, Vector((f.calc_center_median().x, 0, -1))))
    for a in range(len(vs) - 1):  # the deck
        f = b.bm.faces.new((vs[a][0], vs[a][n - 1], vs[a + 1][n - 1], vs[a + 1][0]))
        b.paint[f] = colour(f.calc_center_median())
        b.shell.append((f, Vector((0, 0, 1))))
    f = b.bm.faces.new(vs[0])
    b.paint[f] = colour(f.calc_center_median())
    b.shell.append((f, Vector((0, -1, 0))))
    # Open hatches, the deckhouse (its roof fallen in on one side), the funnel's stump and a mast over the side.
    hatches = (0.22, 0.08, -0.1) if not trawler else (0.12,)
    for s in hatches:
        b.plate((0, s * L, z1), (0, 0, 1), (1, 0, 0), B * 0.5, L * 0.08, dark, 0.03)
        for sx in (-1, 1):
            b.box(sx * B * 0.25 - 0.08, sx * B * 0.25 + 0.08, s * L - L * 0.04, s * L + L * 0.04, z1, z1 + 0.35, rust)
    hy = -0.3 if not trawler else 0.28
    hx, hl, hh = B * 0.32, L * (0.09 if not trawler else 0.1), H * 0.42
    b.box(-hx, hx, hy * L - hl, hy * L + hl, z1, z1 + hh, growth)
    b.box(-hx * 0.8, hx * 0.2, hy * L - hl * 0.7, hy * L + hl * 0.7, z1 + hh, z1 + hh + H * 0.18, mul(growth, 0.9))
    for k in range(3):
        b.plate((hx, hy * L + (k - 1) * hl * 0.6, z1 + hh * 0.6), (1, 0, 0), (0, 1, 0), hl * 0.3, hh * 0.3, dark, 0.03)
        b.plate((-hx, hy * L + (k - 1) * hl * 0.6, z1 + hh * 0.6), (-1, 0, 0), (0, 1, 0), hl * 0.3, hh * 0.3, dark, 0.03)
    fy = (hy - 0.07) * L if not trawler else (hy - 0.09) * L
    b.tube((0, fy, z1), (0.4, fy - 0.3, z1 + H * 0.35), B * 0.09, rust, 8)
    my = 0.3 * L if not trawler else -0.2 * L
    b.tube((0, my, z1), (B * 0.9, my + L * 0.04, z1 + H * 0.5), 0.3, rust, 6)
    b.tube((0, my, z1), (0, my, z1 + H * 0.2), 0.36, rust, 6)
    if trawler:  # the gallows aft
        for sx in (-1, 1):
            b.tube((sx * B * 0.3, -0.38 * L, z1), (sx * B * 0.2, -0.4 * L, z1 + H * 0.45), 0.12, rust, 5)
        b.tube((-B * 0.2, -0.4 * L, z1 + H * 0.45), (B * 0.2, -0.4 * L, z1 + H * 0.45), 0.12, rust, 5)
    b.finish(f'wreck{i}')


def wrecks():
    wreck(0, 78, 11, 9, False)   # D/S Kvitholmen
    wreck(1, 34, 7, 6, True)     # the trawler Senja


# ---------------------------------------------------------------- trees and houses

def tree():
    """A spruce in two tiers, 12 triangles: paler towards the top (the instance's colour is the green)."""
    b = rb.Build()
    for r, zb, zt, cb, ct in ((2.3, 0.0, 5.6, 0.62, 0.9), (1.55, 3.6, 9.2, 0.8, 1.0)):
        ring = [b.bm.verts.new((r * cos(2 * pi * k / 6 + (0.5 if zb else 0.0)), r * sin(2 * pi * k / 6 + (0.5 if zb else 0.0)), zb)) for k in range(6)]
        tip = b.bm.verts.new((0, 0, zt))
        for k in range(6):
            f = b.bm.faces.new((ring[k], ring[(k + 1) % 6], tip))
            b.paint[f] = (cb, cb, cb)
            b.tips = getattr(b, 'tips', {})
            b.tips[f] = (tip, ct)
    ob = b.finish('tree')
    # The tips paler than the skirts (per corner).
    me = ob.data
    col = me.color_attributes['Col']
    for p in me.polygons:
        zs = [me.vertices[v].co.z for v in p.vertices]
        for li, v in zip(p.loop_indices, p.vertices):
            k = 1.0 if me.vertices[v].co.z == max(zs) else (0.62 if min(zs) == 0.0 else 0.8)
            col.data[li].color = (k, k, k, 1.0)
    return ob


def house():
    """A cottage, 6 × 9 m: walls in the instance's colour, a dark roof with eaves, a chimney, a door and dark windows."""
    b = rb.Build()
    wall, roof, trim, glass, brick = (1, 1, 1), (0.16, 0.15, 0.15), (0.55, 0.55, 0.55), (0.2, 0.22, 0.25), (0.5, 0.4, 0.36)
    X, Y, Hh, ridge = 3.0, 4.5, 4.0, 6.3
    v = [b.bm.verts.new(p) for p in ((-X, -Y, 0), (X, -Y, 0), (X, Y, 0), (-X, Y, 0), (-X, -Y, Hh), (X, -Y, Hh), (X, Y, Hh), (-X, Y, Hh), (0, -Y, ridge), (0, Y, ridge))]
    for q in ((0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 8), (6, 7, 9)):
        b.paint[b.bm.faces.new([v[i] for i in q])] = wall
    e, o = 0.5, 0.35  # eaves and gable overhang
    drop = e * (ridge - Hh) / X
    for s in (-1, 1):
        r = [b.bm.verts.new(p) for p in ((0, -Y - o, ridge + 0.06), (0, Y + o, ridge + 0.06), (s * (X + e), Y + o, Hh - drop + 0.06), (s * (X + e), -Y - o, Hh - drop + 0.06))]
        f = b.bm.faces.new(r if s > 0 else r[::-1])
        b.paint[f] = roof
        b.shell.append((f, Vector((s * 0.5, 0, 1))))
    for f in b.box(0.6, 1.3, 1.0, 1.7, Hh + 0.8, ridge + 0.9, brick)[:]:
        pass
    b.plate((-X, -1.2, 1.05), (-1, 0, 0), (0, 1, 0), 1.0, 2.1, trim, 0.03)
    for y in (-2.2, 2.2):
        b.plate((X, y, 2.2), (1, 0, 0), (0, 1, 0), 1.2, 1.1, glass, 0.03)
    b.plate((-X, 2.2, 2.2), (-1, 0, 0), (0, 1, 0), 1.2, 1.1, glass, 0.03)
    b.plate((0, Y, 2.2), (0, 1, 0), (1, 0, 0), 1.2, 1.1, glass, 0.03)
    b.plate((0, -Y, 2.2), (0, -1, 0), (1, 0, 0), 1.2, 1.1, glass, 0.03)
    b.finish('house')
    # The lit windows of the night, just outside the dark ones.
    w = rb.Build()
    lit = (1, 1, 1)
    for y in (-2.2, 2.2):
        w.plate((X, y, 2.2), (1, 0, 0), (0, 1, 0), 1.1, 1.0, lit, 0.06)
    w.plate((-X, 2.2, 2.2), (-1, 0, 0), (0, 1, 0), 1.1, 1.0, lit, 0.06)
    w.plate((0, Y, 2.2), (0, 1, 0), (1, 0, 0), 1.1, 1.0, lit, 0.06)
    w.plate((0, -Y, 2.2), (0, -1, 0), (1, 0, 0), 1.1, 1.0, lit, 0.06)
    w.finish('houseWindows')


def build_all():
    setup()
    whales()
    lighthouse()
    buoys()
    wrecks()
    tree()
    house()
    bpy.context.view_layer.update()


def stats():
    out = {}
    for ob in bpy.data.collections[COLL].objects:
        if ob.type != 'MESH':
            out[ob.name] = dict(at=[round(v, 3) for v in ob.location])
            continue
        me = ob.data
        ws = [ob.matrix_world @ v.co for v in me.vertices]
        out[ob.name] = dict(tris=sum(len(p.vertices) - 2 for p in me.polygons), at=[round(v, 3) for v in ob.location],
                            min=[round(min(w[i] for w in ws), 2) for i in range(3)], max=[round(max(w[i] for w in ws), 2) for i in range(3)])
    return out


def render(outdir, tag, names):
    """One picture per object, alone, from the starboard bow in daylight."""
    sc = bpy.context.scene
    cam = bpy.data.objects['Camera']
    sc.camera = cam
    cam.data.type = 'PERSP'
    cam.data.sensor_fit = 'AUTO'
    cam.data.angle = 0.6
    cam.rotation_mode = 'QUATERNION'
    m = bpy.data.materials['paint']
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    at = nt.nodes.new('ShaderNodeVertexColor')
    at.layer_name = 'Col'
    nt.links.new(at.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    bsdf.inputs['Roughness'].default_value = 0.8
    world = sc.world.node_tree.nodes.get('Background')
    if world:
        world.inputs[0].default_value = (0.35, 0.5, 0.62, 1)
        world.inputs[1].default_value = 1.0
    sc.view_settings.view_transform = 'Standard'
    sc.render.resolution_x, sc.render.resolution_y = 800, 600
    os.makedirs(outdir, exist_ok=True)
    objs = [o for o in bpy.data.collections[COLL].objects if o.type == 'MESH']
    paths = []
    for group in names:
        for o in objs:
            o.hide_render = o.name not in group
        pts = [o.matrix_world @ Vector(c) for o in objs if o.name in group for c in o.bound_box]
        lo = Vector([min(p[i] for p in pts) for i in range(3)])
        hi = Vector([max(p[i] for p in pts) for i in range(3)])
        mid = (lo + hi) / 2
        size = (hi - lo).length
        d = Vector((0.75, 0.55, 0.32)).normalized()
        cam.location = mid + d * size * 1.9
        cam.data.clip_start = size * 0.05
        cam.data.clip_end = size * 10
        cam.rotation_quaternion = (-d).to_track_quat('-Z', 'Y')
        p = os.path.join(outdir, f'{tag}_{group[0]}.png')
        sc.render.filepath = p
        bpy.ops.render.render(write_still=True)
        paths.append(p)
    for o in objs:
        o.hide_render = False
    sc.render.filepath = '//render'
    return paths
