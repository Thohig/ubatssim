"""Builds the ubatssim control room in Blender (manoverrum.blend → manoverrum.glb).

Blender X = starboard, Y = forward, Z = up, metres, origin on the hull's centre line amidships (as ubat.blend), so
the room spans Y 3…13 with its deck at Z 0.3. Objects:
  room      everything that stands still, the light baked into the vertex colours
  doorFwd   the watertight door in the forward bulkhead (Y 13), shut
  doorAft   the one in the after bulkhead (Y 3), shut
The furniture keeps the footprints of src/render/interior.ts (the walking and the screens are placed from them), and
nothing stands in front of the four screens the game draws.
"""
import bpy, bmesh, importlib.util, os, random
from math import sin, cos, pi, sqrt, acos, radians
from mathutils import Vector
from mathutils.bvhtree import BVHTree

_p = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'ubat_build.py')
_spec = importlib.util.spec_from_file_location('ubat_build', _p)
ub = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ub)

COLL = 'manoverrum'
MAT = 'room'  # the material every object gets (env_build.py sets its own)
Y0, Y1 = 3.0, 13.0
ZD = 0.3     # the upper deck (body z −0.3)
R = 2.82     # the pressure hull's inside


def rgb(h):
    return tuple(ub.srgb(h)[:3])


def mul(c, k):
    return (c[0] * k, c[1] * k, c[2] * k)


STEEL, DECK, WOOD, CONSOLE, SCREEN = rgb(0x9aa6ad), rgb(0x55606a), rgb(0xa98a63), rgb(0x4f5f6b), rgb(0x1d2a31)
ELECTRIC, BRASS, FABRIC, HULL, BULKHEAD, DOOR = rgb(0x5b6f8f), rgb(0xb08d57), rgb(0x5d5070), rgb(0xc3ccd2), rgb(0x8c979e), rgb(0x7d8a92)
RED, DARK, DIAL, GREEN, AMBER, BLACK = rgb(0xa8342a), rgb(0x20272c), rgb(0xd8d4c4), rgb(0x3fae6a), rgb(0xd9a441), rgb(0x0c0f11)


def setup():
    for name in ('fartyg', 'ubat', COLL):
        c = bpy.data.collections.get(name)
        if c:
            for o in list(c.objects):
                me = o.data
                bpy.data.objects.remove(o)
                if me and me.users == 0:
                    bpy.data.meshes.remove(me)
            bpy.data.collections.remove(c)
    for m in list(bpy.data.materials):
        bpy.data.materials.remove(m)
    c = bpy.data.collections.new(COLL)
    bpy.context.scene.collection.children.link(c)
    ub.make_mat('room', 0xffffff, 0.9, 0.0)
    ub.COLL = COLL


# ---------------------------------------------------------------- pieces

class Build:
    def __init__(self):
        self.bm, self.paint = ub.new_bm()
        self.shell = []  # faces whose side is set by hand (thin sheets seen from one side)

    def box(self, x0, x1, y0, y1, z0, z1, col):
        fs = ub.box(self.bm, min(x0, x1), max(x0, x1), min(y0, y1), max(y0, y1), min(z0, z1), max(z0, z1))
        for f in fs:
            self.paint[f] = col
        return fs

    def tube(self, p0, p1, r, col, n=8, caps=True):
        """A cylinder between two points."""
        p0, p1 = Vector(p0), Vector(p1)
        d = (p1 - p0).normalized()
        a = d.orthogonal().normalized()
        b = d.cross(a)
        rings = [[self.bm.verts.new(p + (a * cos(2 * pi * k / n) + b * sin(2 * pi * k / n)) * r) for k in range(n)] for p in (p0, p1)]
        for k in range(n):
            k1 = (k + 1) % n
            self.paint[self.bm.faces.new((rings[0][k], rings[0][k1], rings[1][k1], rings[1][k]))] = col
        if caps:
            self.paint[self.bm.faces.new(rings[0][::-1])] = col
            self.paint[self.bm.faces.new(rings[1])] = col

    def disc(self, c, normal, r, col, n=12, lift=0.004):
        """A flat round mark just off a surface (a dial, a lamp): seen from the side the normal points to."""
        c, nrm = Vector(c), Vector(normal).normalized()
        a = nrm.orthogonal().normalized()
        b = nrm.cross(a)
        vs = [self.bm.verts.new(c + nrm * lift + (a * cos(2 * pi * k / n) + b * sin(2 * pi * k / n)) * r) for k in range(n)]
        f = self.bm.faces.new(vs)
        self.paint[f] = col
        self.shell.append((f, nrm))
        return f

    def plate(self, c, normal, right, w, h, col, lift=0.004):
        """A flat rectangular mark just off a surface."""
        c, nrm, rt = Vector(c), Vector(normal).normalized(), Vector(right).normalized()
        upv = nrm.cross(rt)
        vs = [self.bm.verts.new(c + nrm * lift + rt * sx * w / 2 + upv * sy * h / 2) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        f = self.bm.faces.new(vs)
        self.paint[f] = col
        self.shell.append((f, nrm))
        return f

    def dial(self, c, normal, r, n=12):
        """A gauge: a dark rim, a pale face and a needle's hub."""
        self.disc(c, normal, r, DARK, n, 0.004)
        self.disc(c, normal, r * 0.82, DIAL, n, 0.007)
        self.disc(c, normal, r * 0.14, BLACK, 6, 0.010)

    def wheel(self, c, normal, r, col=RED):
        """A valve's handwheel on a short stem."""
        c, nrm = Vector(c), Vector(normal).normalized()
        self.tube(c, c + nrm * 0.07, 0.012, BRASS, 5)
        self.tube(c + nrm * 0.07, c + nrm * 0.09, r, col, 10)

    def finish(self, name, origin=(0, 0, 0)):
        bm, paint = self.bm, self.paint
        sheets = {f for f, _ in self.shell}
        bmesh.ops.recalc_face_normals(bm, faces=[f for f in bm.faces if f not in sheets])
        for f, nrm in self.shell:
            f.normal_update()
            if f.normal.dot(nrm) < 0:
                f.normal_flip()
        col = bm.loops.layers.float_color['Col']
        lim = radians(40.0)
        for f in bm.faces:
            c = paint.get(f, STEEL)
            for l in f.loops:
                l[col] = (c[0], c[1], c[2], 1.0)
            f.smooth = True
        for e in bm.edges:
            e.smooth = len(e.link_faces) == 2 and e.calc_face_angle(0.0) <= lim
        o = Vector(origin)
        for v in bm.verts:
            v.co -= o
        old = bpy.data.objects.get(name)
        if old:
            me_old = old.data
            bpy.data.objects.remove(old)
            if me_old.users == 0:
                bpy.data.meshes.remove(me_old)
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        me.materials.append(bpy.data.materials[MAT])
        me.color_attributes.active_color = me.color_attributes['Col']
        me.color_attributes.render_color_index = me.color_attributes.find('Col')
        ob = bpy.data.objects.new(name, me)
        ob.location = o
        bpy.data.collections[COLL].objects.link(ob)
        return ob


def hull_z(x, r=R):
    return sqrt(max(0.0, r * r - x * x))


# ---------------------------------------------------------------- the shell

def shell(b):
    bm, paint = b.bm, b.paint
    # The hull's inside over the deck, in rings between the frames; seen from within.
    phi0 = acos(ZD / R)
    NS = 28
    ys = [Y0 + 0.5 * i for i in range(21)]
    rings = [[bm.verts.new((R * sin(-phi0 + 2 * phi0 * k / NS), y, R * cos(-phi0 + 2 * phi0 * k / NS))) for k in range(NS + 1)] for y in ys]
    for i in range(len(ys) - 1):
        for k in range(NS):
            f = bm.faces.new((rings[i][k], rings[i][k + 1], rings[i + 1][k + 1], rings[i + 1][k]))
            # Plating in strakes, a shade apart.
            paint[f] = mul(HULL, 0.94 + 0.06 * ((k // 4 + i // 4) % 2))
            c = f.calc_center_median()
            b.shell.append((f, Vector((-c.x, 0, -c.z))))
    # Frames: a rib every half metre (not in the bulkheads' planes), 12 cm deep.
    NF = 20
    for y in ys[1:-1]:
        inner = R - 0.12
        for k in range(NF):
            a0 = -phi0 + 2 * phi0 * k / NF
            a1 = -phi0 + 2 * phi0 * (k + 1) / NF
            vs = []
            for yy in (y - 0.03, y + 0.03):
                for rr, a in ((R, a0), (inner, a0), (inner, a1), (R, a1)):
                    vs.append(bm.verts.new((rr * sin(a), yy, rr * cos(a))))
            A, Bv = vs[:4], vs[4:]
            for q in ((A[1], A[2], Bv[2], Bv[1]), (A[0], A[1], A[2], A[3]), (Bv[3], Bv[2], Bv[1], Bv[0])):
                f = bm.faces.new(q)
                paint[f] = mul(STEEL, 0.9)
                c = f.calc_center_median()
                side = Vector((0, -1, 0)) if q[0] is A[0] else Vector((0, 1, 0)) if q[0] is Bv[3] else Vector((-c.x, 0, -c.z))
                b.shell.append((f, side))
    # The deck: plates half a metre square, a shade apart, with a dark seam between the rows.
    half = hull_z(ZD)
    xs = [-half] + [-2.5 + 0.5 * i for i in range(11)] + [half]
    for i in range(len(ys) - 1):
        for j in range(len(xs) - 1):
            g = 0.92 + 0.08 * ((i + j) % 2)
            b.box(xs[j] + 0.006, xs[j + 1] - 0.006, ys[i] + 0.006, ys[i + 1] - 0.006, ZD - 0.03, ZD, mul(DECK, g))
    b.box(-half, half, Y0, Y1, ZD - 0.05, ZD - 0.012, mul(DECK, 0.35))
    # Under the deckhead: two pipes with flanges and valves, cable trays with their cables, a ventilation trunk.
    for x in (-0.45, 0.45):
        b.tube((x, Y0 + 0.05, 2.72), (x, Y1 - 0.05, 2.72), 0.05, BRASS, 8, caps=False)
        for y in (Y0 + 1.25, Y0 + 3.75, Y0 + 6.25, Y0 + 8.75):
            b.tube((x, y - 0.02, 2.72), (x, y + 0.02, 2.72), 0.075, mul(BRASS, 0.8), 8)
    b.wheel((-0.45, Y0 + 2.5, 2.67), (0, 0, -1), 0.07)
    b.wheel((0.45, Y0 + 7.5, 2.67), (0, 0, -1), 0.07)
    for x in (-0.95, 0.95):
        b.box(x - 0.15, x + 0.15, Y0 + 0.05, Y1 - 0.05, 2.58, 2.6, ELECTRIC)
        for dx, c in ((-0.09, BLACK), (-0.03, DARK), (0.04, BLACK), (0.1, mul(RED, 0.6))):
            b.tube((x + dx, Y0 + 0.05, 2.56), (x + dx, Y1 - 0.05, 2.56), 0.018, c, 4, caps=False)
        for y in [Y0 + 0.75 + 1.0 * i for i in range(10)]:
            b.box(x - 0.16, x + 0.16, y - 0.015, y + 0.015, 2.6, 2.6 + (hull_z(abs(x) + 0.16) - 2.6), mul(STEEL, 0.8))
    b.box(1.55, 1.85, Y0 + 0.4, Y1 - 0.4, 2.02, 2.12, mul(STEEL, 1.02))  # ventilation trunk, starboard
    for y in (Y0 + 2.0, Y0 + 5.0, Y0 + 8.0):
        b.plate((1.55, y, 2.07), (-1, 0, 0), (0, 1, 0), 0.5, 0.06, DARK)
    # Lamp housings round the lamps the game lights (Y0 + 2, + 5, + 8 on the centre line).
    for y in (Y0 + 2, Y0 + 5, Y0 + 8):
        b.box(-0.17, 0.17, y - 0.5, y + 0.5, 2.80, 2.815, mul(STEEL, 0.7))
        for sx in (-1, 1):
            b.box(sx * 0.14, sx * 0.17, y - 0.5, y + 0.5, 2.74, 2.80, mul(STEEL, 0.7))


def door_x(fwd):
    """The door's opening, X from and to: starboard of the helm forward, on the port side aft (src/render/boatPlan.ts)."""
    return (0.4, 1.1) if fwd else (-1.1, -0.4)


def bulkhead(b, y, fwd):
    """A bulkhead with the door's opening (`door_x`), its coaming, stiffeners and what hangs on it."""
    s = -1 if fwd else 1  # which way the room is
    y_in = y + s * 0.03
    (D0, D1), DT = door_x(fwd), ZD + 1.7
    edges = sorted(set([-hull_z(ZD) + 0.001, D0, D1, hull_z(ZD) - 0.001] + [-2.4 + 0.4 * i for i in range(13)]))
    for i in range(len(edges) - 1):
        xa, xb = edges[i], edges[i + 1]
        door = xa >= D0 - 1e-6 and xb <= D1 + 1e-6
        zb = DT if door else ZD
        za, zc = hull_z(xa), hull_z(xb)
        vs = [b.bm.verts.new(p) for p in ((xa, y_in, zb), (xb, y_in, zb), (xb, y_in, zc), (xa, y_in, za))]
        f = b.bm.faces.new(vs)
        b.paint[f] = BULKHEAD
        b.shell.append((f, Vector((0, s, 0))))
    # The coaming round the opening, and stiffeners.
    t = 0.07
    yc0, yc1 = y_in, y_in + s * 0.09
    b.box(D0 - t, D0, yc0, yc1, ZD, DT + t, mul(STEEL, 0.85))
    b.box(D1, D1 + t, yc0, yc1, ZD, DT + t, mul(STEEL, 0.85))
    b.box(D0, D1, yc0, yc1, DT, DT + t, mul(STEEL, 0.85))
    b.box(D0, D1, yc0, yc1, ZD, ZD + 0.12, mul(STEEL, 0.85))  # sill
    for x in ((-2.0, -0.35, 0.2, 1.3, 1.8) if fwd else (-2.0, 0.2, 1.0, 1.8)):
        b.box(x - 0.03, x + 0.03, y_in, y_in + s * 0.08, ZD, hull_z(abs(x) + 0.03) - 0.02, mul(BULKHEAD, 0.85))
    return y_in, s


def door(name, y, fwd):
    """The watertight door, shut: a slab in the opening with a rim, a handwheel and dogs."""
    b = Build()
    s = -1 if fwd else 1
    yi = y + s * 0.05
    (D0, D1), DT = door_x(fwd), ZD + 1.7
    b.box(D0 + 0.01, D1 - 0.01, yi, yi + s * 0.06, ZD + 0.13, DT - 0.01, DOOR)
    b.box(D0 + 0.08, D1 - 0.08, yi + s * 0.06, yi + s * 0.075, ZD + 0.25, DT - 0.1, mul(DOOR, 0.88))
    cx, cz = (D0 + D1) / 2, ZD + 0.95
    face = yi + s * 0.075
    b.tube((cx, face, cz), (cx, face + s * 0.1, cz), 0.02, BRASS, 6)
    b.tube((cx, face + s * 0.1, cz), (cx, face + s * 0.125, cz), 0.16, mul(STEEL, 0.75), 12)
    for dx, dz in ((-0.24, 0.5), (0.24, 0.5), (-0.24, -0.5), (0.24, -0.5), (-0.24, 0.0), (0.24, 0.0)):
        b.box(cx + dx - 0.05, cx + dx + 0.05, face, face + s * 0.03, cz + dz - 0.02, cz + dz + 0.02, mul(STEEL, 0.7))
    return b.finish(name)


# ---------------------------------------------------------------- the stations

def seat(b, x, y, back=1):
    """A seat on a pedestal; `back` +1 puts the backrest aft of it (the sitter faces forward)."""
    b.tube((x, y, ZD), (x, y, ZD + 0.36), 0.06, mul(STEEL, 0.7), 8)
    b.box(x - 0.23, x + 0.23, y - 0.23, y + 0.23, ZD + 0.36, ZD + 0.46, FABRIC)
    yb = y - back * 0.25
    b.box(x - 0.23, x + 0.23, yb - 0.04, yb + 0.04, ZD + 0.42, ZD + 0.98, FABRIC)


def helm(b):
    # The console: a pedestal with a sloping desk, between Y 11.75 and 12.65, X −2.2 … −0.6.
    xa, xb, ya, yb = -2.2, -0.6, Y1 - 1.25, Y1 - 0.35
    b.box(xa, xb, ya + 0.25, yb, ZD, ZD + 0.72, CONSOLE)
    vs = [b.bm.verts.new(p) for p in (
        (xa, ya, ZD + 0.68), (xb, ya, ZD + 0.68), (xb, yb, ZD + 0.72), (xa, yb, ZD + 0.72),
        (xa, ya, ZD + 0.74), (xb, ya, ZD + 0.74), (xb, yb, ZD + 0.9), (xa, yb, ZD + 0.9))]
    for q in ((0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (2, 6, 7, 3), (0, 3, 7, 4), (1, 5, 6, 2)):
        b.paint[b.bm.faces.new([vs[i] for i in q])] = mul(CONSOLE, 1.08)
    slope = Vector((0, -0.16, 0.9)).normalized()

    def on_desk(x, y):
        t = (y - ya) / (yb - ya)
        return Vector((x, y, ZD + 0.74 + 0.16 * t))
    # Per seat: a yoke on its column, with gauges and switches before it.
    for xs in (-1.85, -0.95):
        base = on_desk(xs, ya + 0.2)
        top = base + Vector((0, -0.22, 0.2))
        b.tube(base, top, 0.03, mul(STEEL, 0.6), 6)
        b.tube(top + Vector((-0.17, 0, 0)), top + Vector((0.17, 0, 0)), 0.022, BLACK, 6)
        for sx in (-1, 1):
            b.tube(top + Vector((sx * 0.17, 0, 0)), top + Vector((sx * 0.17, 0, 0.11)), 0.022, BLACK, 6)
        for dx in (-0.2, 0.0, 0.2):
            b.dial(on_desk(xs + dx, ya + 0.6), slope, 0.075)
        for dx in (-0.24, -0.12, 0.12, 0.24):
            b.plate(on_desk(xs + dx, ya + 0.38), slope, (1, 0, 0), 0.05, 0.05, AMBER if dx > 0 else GREEN)
    # The telegraph between the seats.
    b.box(-1.47, -1.33, ya + 0.3, ya + 0.5, ZD + 0.78, ZD + 0.98, BRASS)
    b.tube((-1.4, ya + 0.4, ZD + 0.98), (-1.4, ya + 0.34, ZD + 1.14), 0.014, BLACK, 5)
    # The screens' housing above the desk, behind the plane the game draws (Y 12.4, facing aft).
    ys = Y1 - 0.59
    b.box(-2.12, -0.68, ys, ys + 0.1, ZD + 0.93, ZD + 1.57, DARK)
    for x in (-2.0, -0.8):
        b.box(x - 0.04, x + 0.04, ys + 0.02, ys + 0.08, ZD + 0.85, ZD + 0.93, mul(CONSOLE, 0.8))
    seat(b, -1.85, Y1 - 1.7)
    seat(b, -0.95, Y1 - 1.7)


def ballast(b):
    # The board on the port side: Y 5 … 7, X −2.075 … −1.825; the game's screen stands at X −1.765, Z 1.16 … 1.64.
    xf = -1.825
    b.box(-2.075, xf, Y0 + 2.0, Y0 + 4.0, ZD, ZD + 1.4, CONSOLE)
    b.box(xf, xf + 0.05, Y0 + 2.18, Y0 + 3.82, ZD + 0.84, ZD + 1.37, DARK)
    n = (1, 0, 0)
    # Blow and vent valves in two rows, a gauge over each pair, levers and a pipe run along the foot.
    for i in range(7):
        y = Y0 + 2.25 + 0.25 * i
        b.wheel((xf, y, ZD + 0.34), n, 0.06, RED if i % 2 == 0 else mul(BRASS, 0.9))
        b.wheel((xf, y, ZD + 0.56), n, 0.05, mul(BRASS, 0.9) if i % 2 == 0 else RED)
    for i in range(6):
        b.dial((xf, Y0 + 2.3 + 0.28 * i, ZD + 0.74), n, 0.06, 10)
    b.tube((xf + 0.04, Y0 + 2.05, ZD + 0.14), (xf + 0.04, Y0 + 3.95, ZD + 0.14), 0.035, BRASS, 6)
    b.tube((xf + 0.04, Y0 + 2.05, ZD + 0.22), (xf + 0.04, Y0 + 3.95, ZD + 0.22), 0.025, mul(STEEL, 0.8), 6)
    b.box(xf, xf + 0.03, Y0 + 2.0, Y0 + 4.0, ZD + 1.4, ZD + 1.43, mul(CONSOLE, 0.8))


def plot_table(b):
    # Y 7.1 … 8.5, X −1.2 … −0.2, the chart on its top (Z 1.205).
    xa, xb, ya, yb = -1.2, -0.2, Y0 + 4.1, Y0 + 5.5
    b.box(xa + 0.05, xb - 0.05, ya + 0.05, yb - 0.05, ZD, ZD + 0.82, mul(WOOD, 0.85))
    b.box(xa, xb, ya, yb, ZD + 0.82, ZD + 0.9, WOOD)
    # Chart drawers on the starboard side (towards the aisle), with their pulls.
    for k in range(4):
        z = ZD + 0.1 + 0.18 * k
        b.plate((xb - 0.05, (ya + yb) / 2, z + 0.07), (1, 0, 0), (0, 1, 0), 1.2, 0.14, mul(WOOD, 1.1))
        b.box(xb - 0.05, xb - 0.03, (ya + yb) / 2 - 0.1, (ya + yb) / 2 + 0.1, z + 0.06, z + 0.08, BRASS)
    # A lamp on an arm over the table.
    b.tube((xa + 0.06, yb - 0.06, ZD + 0.9), (xa + 0.06, yb - 0.06, ZD + 1.45), 0.015, mul(STEEL, 0.6), 5)
    b.tube((xa + 0.06, yb - 0.06, ZD + 1.45), (xa + 0.4, yb - 0.3, ZD + 1.5), 0.015, mul(STEEL, 0.6), 5)
    b.tube((xa + 0.4, yb - 0.3, ZD + 1.5), (xa + 0.4, yb - 0.3, ZD + 1.42), 0.06, DARK, 8)


def sonar(b):
    # The cabin wall at Y 4.9 (X −1.7 … −0.3), the console against the hull (Y 3.3 … 4.5), the screen over it.
    yw = Y0 + 1.9
    b.box(-1.7, -0.3, yw - 0.025, yw + 0.025, ZD, ZD + 1.8, STEEL)
    for z in (ZD + 0.6, ZD + 1.2):
        b.box(-1.7, -0.3, yw - 0.035, yw + 0.035, z - 0.02, z + 0.02, mul(STEEL, 0.8))
    b.box(-0.34, -0.3, yw - 0.04, yw + 0.04, ZD, ZD + 1.8, mul(STEEL, 0.8))
    b.box(-2.1, -1.6, Y0 + 0.3, Y0 + 1.5, ZD, ZD + 1.1, CONSOLE)
    b.box(-1.95, -1.585, Y0 + 0.36, Y0 + 1.44, ZD + 1.1, ZD + 1.67, DARK)
    n = (1, 0, 0)
    for i in range(4):
        b.dial((-1.6, Y0 + 0.5 + 0.27 * i, ZD + 0.9), n, 0.06, 10)
    for i in range(6):
        b.plate((-1.6, Y0 + 0.45 + 0.18 * i, ZD + 0.68), n, (0, 1, 0), 0.06, 0.06, GREEN if i % 3 else AMBER)
    # Headphones on a hook, and the operator's stool.
    b.tube((-1.6, Y0 + 1.42, ZD + 1.0), (-1.52, Y0 + 1.42, ZD + 1.0), 0.01, BLACK, 4)
    b.tube((-1.54, Y0 + 1.42, ZD + 0.86), (-1.5, Y0 + 1.42, ZD + 0.86), 0.05, BLACK, 8)
    b.tube((-0.9, Y0 + 0.9, ZD), (-0.9, Y0 + 0.9, ZD + 0.38), 0.05, mul(STEEL, 0.7), 8)
    b.tube((-0.9, Y0 + 0.9, ZD + 0.38), (-0.9, Y0 + 0.9, ZD + 0.45), 0.2, FABRIC, 12)


def starboard(b):
    # The navigation console (Y 8.8 … 10, X 1.5 … 2.0) with its own dark screen, and the radio rack (Y 4.1 … 5.1).
    b.box(1.5, 2.0, Y1 - 4.2, Y1 - 3.0, ZD, ZD + 1.3, CONSOLE)
    n = (-1, 0, 0)
    b.plate((1.5, Y1 - 3.6, ZD + 1.05), n, (0, 1, 0), 1.0, 0.4, SCREEN)
    for k in range(5):
        b.plate((1.5, Y1 - 4.0 + 0.2 * k, ZD + 1.05), n, (0, 1, 0), 0.006, 0.36, mul(GREEN, 0.35), 0.007)
    for k in range(3):
        b.plate((1.5, Y1 - 3.6, ZD + 0.93 + 0.12 * k), n, (0, 1, 0), 0.96, 0.006, mul(GREEN, 0.35), 0.007)
    for i in range(5):
        b.dial((1.5, Y1 - 4.05 + 0.22 * i, ZD + 0.66), n, 0.055, 10)
    for i in range(8):
        b.plate((1.5, Y1 - 4.1 + 0.14 * i, ZD + 0.46), n, (0, 1, 0), 0.05, 0.05, AMBER if i % 4 == 0 else GREEN)
    # The gyro repeater on top.
    b.tube((1.75, Y1 - 3.6, ZD + 1.3), (1.75, Y1 - 3.6, ZD + 1.42), 0.16, mul(BRASS, 0.9), 12)
    b.disc((1.75, Y1 - 3.6, ZD + 1.42), (0, 0, 1), 0.14, DIAL)
    # The radio rack: five sets, each with a dark face, two dials and a row of lamps.
    b.box(1.65, 2.05, Y0 + 1.1, Y0 + 2.1, ZD, ZD + 1.5, ELECTRIC)
    for k in range(5):
        z = ZD + 0.18 + 0.27 * k
        b.plate((1.65, Y0 + 1.6, z), n, (0, 1, 0), 0.9, 0.22, DARK)
        for dy in (-0.3, 0.0):
            b.dial((1.65, Y0 + 1.6 + dy, z), n, 0.05, 8)
        for j in range(3):
            b.plate((1.65, Y0 + 1.78 + 0.08 * j, z), n, (0, 1, 0), 0.03, 0.03, (GREEN, AMBER, RED)[(j + k) % 3], 0.008)


def centre(b):
    per = 8.6
    # The periscope well: its tube, the hoist ring, the eyepiece box and the training handles at eye height.
    b.tube((0, per, ZD), (0, per, R - 0.02), 0.28, BRASS, 16, caps=False)
    b.tube((0, per, ZD), (0, per, ZD + 0.08), 0.34, mul(STEEL, 0.7), 16)
    b.tube((0, per, ZD + 2.05), (0, per, ZD + 2.12), 0.33, mul(STEEL, 0.7), 16)
    ez = ZD + 1.6
    b.box(-0.42, -0.26, per - 0.09, per + 0.09, ez - 0.1, ez + 0.1, DARK)        # eyepiece, to port
    b.tube((-0.42, per, ez), (-0.5, per, ez), 0.045, BLACK, 8)
    for sy in (-1, 1):
        b.tube((-0.2, per + sy * 0.2, ez - 0.25), (-0.2, per + sy * 0.4, ez - 0.25), 0.022, BLACK, 6)
        b.tube((-0.2, per + sy * 0.4, ez - 0.25), (-0.2, per + sy * 0.4, ez - 0.4), 0.026, RED, 6)
    # The snorkel and antenna mast's trunk.
    b.tube((0, per + 1.2, ZD), (0, per + 1.2, R - 0.02), 0.2, mul(BRASS, 0.85), 12, caps=False)
    b.tube((0, per + 1.2, ZD), (0, per + 1.2, ZD + 0.06), 0.25, mul(STEEL, 0.7), 12)
    # The conning tower trunk with its ladder and lower hatch.
    ty = 10.6
    b.tube((0, ty, ZD), (0, ty, R - 0.02), 0.42, mul(STEEL, 0.95), 18, caps=False)
    for k in range(7):
        z = ZD + 0.3 + 0.3 * k
        b.tube((-0.18, ty - 0.45, z), (0.18, ty - 0.45, z), 0.014, mul(STEEL, 0.6), 5)
    for sx in (-1, 1):
        b.tube((sx * 0.18, ty - 0.45, ZD), (sx * 0.18, ty - 0.45, ZD + 2.3), 0.016, mul(STEEL, 0.6), 5)
    b.tube((0, ty, ZD + 2.2), (0, ty, ZD + 2.27), 0.47, mul(STEEL, 0.7), 18)


def walls(b):
    # On the forward bulkhead, on both sides of the door: a clock, a depth gauge and an extinguisher.
    yf = Y1 - 0.03
    b.dial((-0.08, yf, ZD + 1.75), (0, -1, 0), 0.16, 16)
    b.dial((1.55, yf, ZD + 1.75), (0, -1, 0), 0.12, 14)
    b.dial((1.55, yf, ZD + 1.48), (0, -1, 0), 0.09, 12)
    b.tube((1.9, yf - 0.1, ZD + 0.5), (1.9, yf - 0.1, ZD + 1.0), 0.07, RED, 10)
    b.tube((1.9, yf - 0.1, ZD + 1.0), (1.9, yf - 0.1, ZD + 1.08), 0.03, BLACK, 6)
    # On the after bulkhead: a first-aid locker and a fuse board.
    ya = Y0 + 0.03
    b.box(0.5, 1.0, ya, ya + 0.14, ZD + 1.2, ZD + 1.7, DIAL)
    b.plate((0.75, ya + 0.14, ZD + 1.45), (0, 1, 0), (1, 0, 0), 0.22, 0.06, RED)
    b.plate((0.75, ya + 0.14, ZD + 1.45), (0, 1, 0), (1, 0, 0), 0.06, 0.22, RED, 0.005)
    b.box(1.3, 2.0, ya, ya + 0.1, ZD + 0.9, ZD + 1.6, DARK)
    for i in range(4):
        for j in range(3):
            b.plate((1.42 + 0.155 * i, ya + 0.1, ZD + 1.05 + 0.2 * j), (0, 1, 0), (1, 0, 0), 0.09, 0.12, mul(DIAL, 0.8))
    # Along the starboard side between the consoles: a locker row under the ventilation trunk and a pipe run.
    b.tube((2.3, Y0 + 2.3, ZD + 0.9), (2.3, Y1 - 4.4, ZD + 0.9), 0.04, BRASS, 6)
    b.tube((2.38, Y0 + 2.3, ZD + 0.75), (2.38, Y1 - 4.4, ZD + 0.75), 0.03, mul(STEEL, 0.8), 6)
    for y in (Y0 + 3.0, Y0 + 4.6):
        b.wheel((2.3, y, ZD + 0.9), (-1, 0, 0), 0.07)
    # Port side between the cabin wall and the ballast board, and forward of it: HP air manifold and gauges.
    for y in (Y0 + 4.3, Y0 + 5.0, Y0 + 7.4, Y0 + 8.0):
        b.tube((-2.42, y, ZD + 0.05), (-2.42, y, ZD + 1.3), 0.035, mul(STEEL, 0.85), 6)
    b.tube((-2.36, Y0 + 4.2, ZD + 1.0), (-2.36, Y0 + 8.4, ZD + 1.0), 0.03, BRASS, 6)
    for y in (Y0 + 4.5, Y0 + 7.0, Y0 + 7.8):
        b.wheel((-2.36, y, ZD + 1.0), (1, 0, 0), 0.06)


def hatch(b):
    """The hatch to the pump room, flush in the deck (PUMP_HATCH in src/render/boatPlan.ts): Y 7, X 1.25."""
    x, y, h = 1.25, Y0 + 4.0, 0.35
    b.box(x - h, x + h, y - h, y + h, ZD, ZD + 0.02, mul(STEEL, 0.7))
    b.box(x - h + 0.05, x + h - 0.05, y - h + 0.05, y + h - 0.05, ZD + 0.02, ZD + 0.03, mul(DECK, 1.15))
    b.tube((x - 0.1, y - 0.2, ZD + 0.045), (x + 0.1, y - 0.2, ZD + 0.045), 0.012, BRASS, 6)
    for dx in (-0.2, 0.2):
        b.box(x + dx - 0.05, x + dx + 0.05, y + h - 0.06, y + h + 0.02, ZD + 0.02, ZD + 0.05, mul(STEEL, 0.55))


def build_room():
    b = Build()
    shell(b)
    bulkhead(b, Y1, True)
    bulkhead(b, Y0, False)
    helm(b)
    ballast(b)
    plot_table(b)
    sonar(b)
    starboard(b)
    centre(b)
    walls(b)
    hatch(b)
    return b.finish('room')


# ---------------------------------------------------------------- the light

LAMPS = [((0, Y0 + 2, 2.7), 1.0), ((0, Y0 + 5, 2.7), 1.0), ((0, Y0 + 8, 2.7), 1.0), ((1.15, Y0 + 6.8, 2.0), 0.45)]


def bake(names, blockers=('room',), ambient=0.34, direct=0.62, samples=20, seed=7):
    """Bakes the deckhead lamps and the light they throw about into the vertex colours of `names`:
    colour = base · (ambient · openness + Σ lamp · cos · falloff · visible). Deterministic."""
    dg = bpy.context.evaluated_depsgraph_get()
    verts, polys = [], []
    for n in blockers:
        ob = bpy.data.objects[n]
        me = ob.data
        off = len(verts)
        verts += [ob.matrix_world @ v.co for v in me.vertices]
        polys += [[off + i for i in p.vertices] for p in me.polygons]
    tree = BVHTree.FromPolygons(verts, polys, epsilon=0.0)
    rnd = random.Random(seed)
    dirs = []
    while len(dirs) < samples:
        v = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)))
        if 0.05 < v.length < 1:
            dirs.append(v.normalized())
    out = {}
    for n in names:
        ob = bpy.data.objects[n]
        me = ob.data
        col = me.color_attributes['Col']
        normals = [Vector(c.vector) for c in me.corner_normals]
        cache = {}
        lo, hi = 1e9, 0.0
        for p in me.polygons:
            centre = ob.matrix_world @ p.center
            for li in p.loop_indices:
                vi = me.loops[li].vertex_index
                nrm = normals[li]
                key = (vi, round(nrm.x, 2), round(nrm.y, 2), round(nrm.z, 2))
                k = cache.get(key)
                if k is None:
                    w = ob.matrix_world @ me.vertices[vi].co
                    # A little in from the corner and off the surface, so that the neighbours do not shade it.
                    q = w + (centre - w) * 0.12 + nrm * 0.02
                    open_ = 0.0
                    for d in dirs:
                        dd = d if d.dot(nrm) > 0 else -d
                        hit = tree.ray_cast(q, dd, 1.2)
                        open_ += dd.dot(nrm) * (1.0 if hit[0] is None else min(1.0, hit[3] / 1.2) ** 1.5)
                    open_ /= sum(abs(d.dot(nrm)) for d in dirs)
                    light = 0.0
                    for lp, power in LAMPS:
                        to = Vector(lp) - q
                        dist = to.length
                        to /= dist
                        c = to.dot(nrm)
                        if c <= 0:
                            continue
                        hit = tree.ray_cast(q, to, dist - 0.05)
                        if hit[0] is None:
                            light += power * (0.25 + 0.75 * c) / (1.0 + (dist / 3.2) ** 2)
                    k = ambient * (0.35 + 0.65 * open_) + direct * light
                    cache[key] = k
                lo, hi = min(lo, k), max(hi, k)
                c0 = col.data[li].color
                col.data[li].color = (min(1.0, c0[0] * k), min(1.0, c0[1] * k), min(1.0, c0[2] * k), 1.0)
        me.update()
        out[n] = (round(lo, 3), round(hi, 3), len(cache))
    return out


def build_all():
    setup()
    build_room()
    door('doorFwd', Y1, True)
    door('doorAft', Y0, False)
    bpy.context.view_layer.update()
    return bake(['room', 'doorFwd', 'doorAft'])


def stats():
    out = {}
    for ob in bpy.data.collections[COLL].objects:
        me = ob.data
        ws = [ob.matrix_world @ v.co for v in me.vertices]
        out[ob.name] = dict(tris=sum(len(p.vertices) - 2 for p in me.polygons), verts=len(me.vertices),
                            min=[round(min(w[i] for w in ws), 3) for i in range(3)], max=[round(max(w[i] for w in ws), 3) for i in range(3)])
    return out


VIEWS = {
    'periskop': ((-0.6, 9.1, 1.92), (-0.25, -0.1)),
    'pulpet': ((-1.4, 10.35, 1.87), (0.0, -0.15)),
    'ballast': ((0.35, 6.0, 1.92), (-pi / 2, -0.24)),
    'plott': ((0.75, 7.8, 2.0), (-pi / 2, -0.5)),
    'sonar': ((0.25, 3.9, 1.85), (-pi / 2, -0.08)),
    'akterut': ((0.9, 11.5, 1.92), (pi * 0.97, -0.12)),
    'styrbord': ((-0.8, 6.2, 1.92), (pi * 0.42, -0.1)),
}


def render(outdir, tag, names=None, doors=False):
    """Pictures from the stations' eyes, drawn as the game draws the room: the vertex colours alone, no lights."""
    sc = bpy.context.scene
    cam = bpy.data.objects.get('Camera')
    sc.camera = cam
    cam.data.type = 'PERSP'
    cam.data.sensor_fit = 'VERTICAL'
    cam.data.angle_y = radians(68)
    cam.data.clip_start = 0.05
    cam.rotation_mode = 'QUATERNION'
    m = bpy.data.materials['room']
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    em = nt.nodes.new('ShaderNodeEmission')
    attr = nt.nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Col'
    nt.links.new(attr.outputs['Color'], em.inputs['Color'])
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    m.use_backface_culling = False
    for n in ('doorFwd', 'doorAft'):
        bpy.data.objects[n].hide_render = not doors
    world = sc.world.node_tree.nodes.get('Background')
    old = tuple(world.inputs[0].default_value) if world else None
    if world:
        world.inputs[0].default_value = (0.002, 0.003, 0.004, 1)
    sc.view_settings.view_transform = 'Standard'
    sc.render.resolution_x, sc.render.resolution_y = 1280, 800
    os.makedirs(outdir, exist_ok=True)
    paths = []
    for name in names or VIEWS:
        eye, (yaw, pitch) = VIEWS[name]
        e = Vector(eye)
        d = Vector((sin(yaw) * cos(pitch), cos(yaw) * cos(pitch), sin(pitch)))
        cam.location = e
        cam.rotation_quaternion = d.to_track_quat('-Z', 'Y')
        p = os.path.join(outdir, f'{tag}_{name}.png')
        sc.render.filepath = p
        bpy.ops.render.render(write_still=True)
        paths.append(p)
    if world and old:
        world.inputs[0].default_value = old
    for n in ('doorFwd', 'doorAft'):
        bpy.data.objects[n].hide_render = False
    sc.render.filepath = '//render'
    return paths
