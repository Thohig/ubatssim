"""Builds the other rooms of the boat in Blender (rum.blend → rum.glb): what one walks through beside the control room.

Blender X = starboard, Y = forward, Z = up, metres, origin on the hull's centre line amidships (as manoverrum.blend).
Objects (`BOAT_PARTS` in src/render/boatRooms.ts), the light baked into the vertex colours:
  fore, living, engine, motor   the rooms, everything that stands still
  pump                          the pump room under the control room's deck
  diesels                       the two engines (they shake when they run)
  shaft                         the shaft with its coupling, turning about the Y axis
  doorEngine, doorMotor         the doors at Y −6 and Y −14, shut
The furniture keeps the footprints of src/render/interior.ts (the walking is counted from them) and the doors and the
steps the places of src/render/boatPlan.ts.
"""
import bpy, importlib.util, os
from math import sin, cos, pi, acos
from mathutils import Vector

_p = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'room_build.py')
_spec = importlib.util.spec_from_file_location('room_build', _p)
rb = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(rb)

COLL = 'rum'
R = rb.R
mul, hull_z, rgb = rb.mul, rb.hull_z, rb.rgb
STEEL, DECK, WOOD, CONSOLE, SCREEN = rb.STEEL, rb.DECK, rb.WOOD, rb.CONSOLE, rb.SCREEN
ELECTRIC, BRASS, FABRIC, HULL, BULKHEAD, DOOR = rb.ELECTRIC, rb.BRASS, rb.FABRIC, rb.HULL, rb.BULKHEAD, rb.DOOR
RED, DARK, DIAL, GREEN, AMBER, BLACK = rb.RED, rb.DARK, rb.DIAL, rb.GREEN, rb.AMBER, rb.BLACK
ENGINE, AIR, LINEN, CARD = rgb(0x6f7f6a), rgb(0x8fb0c4), rgb(0xd5d2c6), rgb(0xb59a6c)

UP, LOW, DEEP = 0.3, -1.7, -1.2   # the floors: the upper deck, the pump room, and the fore, engine and motor rooms
DW, DH = 0.7, 1.7                 # a door's opening
# The bulkheads' doors: Y → (middle X, sill Z).
DOORS = {13.0: (0.75, UP), 3.0: (-0.75, UP), -6.0: (0.0, UP), -14.0: (0.0, DEEP)}


def setup():
    c = bpy.data.collections.get(COLL)
    rb.COLL = COLL
    if c:
        for o in list(c.objects):
            me = o.data
            bpy.data.objects.remove(o)
            if me and me.users == 0:
                bpy.data.meshes.remove(me)
        bpy.data.collections.remove(c)
    rb.setup()


# ---------------------------------------------------------------- the shell of a room

def low_z(x, zd):
    """The lowest a bulkhead reaches at X: the floor, or the hull outside the floor's edge."""
    return max(zd, -hull_z(x))


def shell(b, y0, y1, zd, lamps):
    bm, paint = b.bm, b.paint
    phi0 = acos(zd / R)
    n = int(round((y1 - y0) / 0.5))
    ys = [y0 + 0.5 * i for i in range(n + 1)]
    NS = 32
    rings = [[bm.verts.new((R * sin(-phi0 + 2 * phi0 * k / NS), y, R * cos(-phi0 + 2 * phi0 * k / NS))) for k in range(NS + 1)] for y in ys]
    for i in range(n):
        for k in range(NS):
            f = bm.faces.new((rings[i][k], rings[i][k + 1], rings[i + 1][k + 1], rings[i + 1][k]))
            paint[f] = mul(HULL, 0.94 + 0.06 * ((k // 4 + i // 4) % 2))
            c = f.calc_center_median()
            b.shell.append((f, Vector((-c.x, 0, -c.z))))
    # A rib every half metre, 12 cm deep.
    ribs(b, ys[1:-1], -phi0, phi0, 20)
    half = hull_z(zd) - 0.01
    m = int(half / 0.5)
    xs = [-half] + [0.5 * i for i in range(-m, m + 1)] + [half]
    for i in range(n):
        for j in range(len(xs) - 1):
            if xs[j + 1] - xs[j] < 0.03:
                continue
            g = 0.92 + 0.08 * ((i + j) % 2)
            top = b.bm.verts
            x0, x1, a, c = xs[j] + 0.006, xs[j + 1] - 0.006, ys[i] + 0.006, ys[i + 1] - 0.006
            f = bm.faces.new([top.new(p) for p in ((x0, a, zd), (x1, a, zd), (x1, c, zd), (x0, c, zd))])
            paint[f] = mul(DECK, g)
            b.shell.append((f, Vector((0, 0, 1))))
    f = bm.faces.new([bm.verts.new(p) for p in ((-half, y0, zd - 0.012), (half, y0, zd - 0.012), (half, y1, zd - 0.012), (-half, y1, zd - 0.012))])
    paint[f] = mul(DECK, 0.35)
    b.shell.append((f, Vector((0, 0, 1))))
    # Pipes and cable trays under the deckhead, as in the control room, and the lamps' housings.
    for x in (-0.45, 0.45):
        b.tube((x, y0 + 0.05, 2.72), (x, y1 - 0.05, 2.72), 0.05, BRASS, 8, caps=False)
        for y in ys[2:-1:5]:
            b.tube((x, y + 0.23, 2.72), (x, y + 0.27, 2.72), 0.075, mul(BRASS, 0.8), 8)
    for x in (-0.95, 0.95):
        b.box(x - 0.15, x + 0.15, y0 + 0.05, y1 - 0.05, 2.53, 2.55, ELECTRIC)
        for dx, c in ((-0.09, BLACK), (0.0, DARK), (0.09, mul(RED, 0.6))):
            b.tube((x + dx, y0 + 0.05, 2.51), (x + dx, y1 - 0.05, 2.51), 0.018, c, 4, caps=False)
    for y in lamps:
        for sx in (-1, 1):
            b.box(sx * 0.47, sx * 0.5, y - 0.12, y + 0.12, 2.66, 2.74, mul(STEEL, 0.7))


def ribs(b, ys, a_from, a_to, NF):
    inner = R - 0.12
    for y in ys:
        for k in range(NF):
            a0, a1 = a_from + (a_to - a_from) * k / NF, a_from + (a_to - a_from) * (k + 1) / NF
            vs = [b.bm.verts.new((rr * sin(a), yy, rr * cos(a))) for yy in (y - 0.03, y + 0.03) for rr, a in ((R, a0), (inner, a0), (inner, a1), (R, a1))]
            A, B = vs[:4], vs[4:]
            for q, side in (((A[1], A[2], B[2], B[1]), None), ((A[0], A[1], A[2], A[3]), Vector((0, -1, 0))), ((B[3], B[2], B[1], B[0]), Vector((0, 1, 0)))):
                f = b.bm.faces.new(q)
                b.paint[f] = mul(STEEL, 0.9)
                c = f.calc_center_median()
                b.shell.append((f, side or Vector((-c.x, 0, -c.z))))


def bulkhead(b, y, s, zd, top=None):
    """A bulkhead seen from the room on its side `s` (+1 forward of it), from the floor to the hull (or to `top`)."""
    yi = y + s * 0.05
    door = DOORS.get(y) if top is None else None
    d0, d1 = (door[0] - DW / 2, door[0] + DW / 2) if door else (9, 9)
    w = min(R, hull_z(zd) if zd > 0 else R) - 0.002
    grid = [-w] + [-2.6 + 0.2 * i for i in range(27)] + [w]
    edges = sorted(set([round(e, 4) for e in grid if not (d0 < e < d1)] + ([round(d0, 4), round(d1, 4)] if door else [])))

    def face(xa, xb, za, zb, zc, zd_):
        vs = [b.bm.verts.new(p) for p in ((xa, yi, za), (xb, yi, zb), (xb, yi, zc), (xa, yi, zd_))]
        f = b.bm.faces.new(vs)
        b.paint[f] = BULKHEAD
        b.shell.append((f, Vector((0, s, 0))))
    for xa, xb in zip(edges, edges[1:]):
        ca, cb = hull_z(xa), hull_z(xb)
        if top is not None:
            ca, cb = min(ca, top), min(cb, top)
        la, lb = low_z(xa, zd), low_z(xb, zd)
        if ca - la < 0.002 and cb - lb < 0.002:
            continue
        if door and xa >= d0 - 1e-3 and xb <= d1 + 1e-3:
            # In three heights: the corners at the coaming and the hull are dark, the field between them is not.
            z0 = door[1] + DH
            for k0, k1 in ((0, 0.25), (0.25, 0.75), (0.75, 1)):
                face(xa, xb, z0 + (ca - z0) * k0, z0 + (cb - z0) * k0, z0 + (cb - z0) * k1, z0 + (ca - z0) * k1)
            if door[1] - zd > 0.01:
                face(xa, xb, zd, zd, door[1], door[1])
        else:
            face(xa, xb, la, lb, cb, ca)
    for x in (-2.1, -1.4, 1.4, 2.1):
        if door and d0 - 0.15 < x < d1 + 0.15:
            continue
        zt = hull_z(abs(x) + 0.03) - 0.02 if top is None else top - 0.01
        b.box(x - 0.03, x + 0.03, yi, yi + s * 0.07, low_z(abs(x) + 0.03, zd), zt, mul(BULKHEAD, 0.85))
    if door:
        t, z = 0.07, door[1]
        c = mul(STEEL, 0.85)
        yo = y  # through to the bulkhead's middle, where the next room's own coaming meets it
        b.box(d0 - t, d0, yo, yi + s * 0.08, z, z + DH + t, c)
        b.box(d1, d1 + t, yo, yi + s * 0.08, z, z + DH + t, c)
        b.box(d0, d1, yo, yi + s * 0.08, z + DH, z + DH + t, c)
        b.box(d0, d1, yo, yi + s * 0.08, z - 0.03, z + 0.03, c)
    return yi


def door_slab(name, y):
    """A watertight door, shut, seen from both rooms: the slab with a handwheel and dogs on each side."""
    b = rb.Build()
    x, z = DOORS[y]
    b.box(x - DW / 2 + 0.01, x + DW / 2 - 0.01, y - 0.03, y + 0.03, z + 0.04, z + DH - 0.01, DOOR)
    for s in (-1, 1):
        f = y + s * 0.03
        b.box(x - 0.27, x + 0.27, f, f + s * 0.012, z + 0.15, z + DH - 0.1, mul(DOOR, 0.88))
        b.tube((x, f, z + 0.95), (x, f + s * 0.07, z + 0.95), 0.02, BRASS, 6)
        b.tube((x, f + s * 0.07, z + 0.95), (x, f + s * 0.09, z + 0.95), 0.15, mul(STEEL, 0.75), 12)
        for dx in (-0.25, 0.25):
            for dz in (0.35, 0.95, 1.5):
                b.box(x + dx - 0.05, x + dx + 0.05, f, f + s * 0.03, z + dz - 0.02, z + dz + 0.02, mul(STEEL, 0.7))
    return b.finish(name)


def steps(b, y, way):
    """The steps down from a door's sill to the low floor, `way` along Y, with a rail on each side."""
    x, z = DOORS[y]
    n = 6
    for i in range(1, n):
        yc = y + way * (i - 0.5) / (n - 1) * 0.75
        zt = z - 1.5 * i / n
        b.box(x - 0.28, x + 0.28, yc - 0.075, yc + 0.075, zt - 0.02, zt + 0.02, mul(STEEL, 0.9))
        b.box(x - 0.28, x + 0.28, yc + way * 0.055, yc + way * 0.077, zt - 0.02, zt + 0.022, mul(AMBER, 0.8))
    for sx in (-1, 1):
        xs = x + sx * 0.3
        b.tube((xs, y + way * 0.12, z - 0.12), (xs, y + way * 0.8, DEEP + 0.02), 0.03, mul(STEEL, 0.6), 6)
        b.tube((xs, y + way * 0.14, z + 0.75), (xs, y + way * 0.85, DEEP + 0.9), 0.018, BRASS, 6)
        b.tube((xs, y + way * 0.85, DEEP), (xs, y + way * 0.85, DEEP + 0.9), 0.018, BRASS, 6)


# ---------------------------------------------------------------- things found in several rooms

def cabinet(b, x0, x1, y0, y1, z0, z1, face, col, rows=5):
    """A cabinet against the hull with drawers of electronics on its side `face` (+1: the starboard side)."""
    b.box(x0, x1, y0, y1, z0, z1, col)
    xf = x1 if face > 0 else x0
    n, h, ym = (face, 0, 0), (z1 - z0 - 0.1) / rows, (y0 + y1) / 2
    for k in range(rows):
        z = z0 + 0.05 + h * (k + 0.5)
        b.plate((xf, ym, z), n, (0, 1, 0), (y1 - y0) - 0.1, h - 0.05, mul(col, 0.7) if k % 2 else DARK)
        b.dial((xf, y0 + 0.2, z), n, min(0.06, h * 0.3), 8)
        for j in range(3):
            b.plate((xf, y1 - 0.15 - 0.09 * j, z), n, (0, 1, 0), 0.04, 0.04, (GREEN, GREEN, AMBER)[(j + k) % 3], 0.008)


def bunk(b, x0, x1, y0, y1, z, aisle):
    """A bunk (its underside at z − 0.06): frame, mattress, pillow and blanket, a lee board and a curtain rail."""
    b.box(x0, x1, y0, y1, z - 0.06, z + 0.03, WOOD)
    b.box(x0 + 0.05, x1 - 0.05, y0 + 0.05, y1 - 0.05, z + 0.03, z + 0.13, LINEN)
    b.box(x0 + 0.04, x1 - 0.04, y0 + 0.5, y1 - 0.04, z + 0.12, z + 0.15, FABRIC)
    b.box(x0 + 0.12, x1 - 0.12, y0 + 0.08, y0 + 0.4, z + 0.13, z + 0.2, mul(LINEN, 1.1))
    xa = x1 if aisle > 0 else x0
    b.box(xa - 0.02, xa + 0.02, y0 + 0.5, y1, z + 0.03, z + 0.2, mul(WOOD, 0.85))


def locker_row(b, x0, x1, y0, y1, z0, z1, axis, s, n):
    """Lockers with n doors on the side along Y (axis 1) or X (axis 0) that faces `s`."""
    b.box(x0, x1, y0, y1, z0, z1, STEEL)
    for k in range(n):
        if axis == 1:
            y = y0 + (y1 - y0) * (k + 0.5) / n
            c, nr, rt, w = (x1 if s > 0 else x0, y, (z0 + z1) / 2), (s, 0, 0), (0, 1, 0), (y1 - y0) / n
        else:
            x = x0 + (x1 - x0) * (k + 0.5) / n
            c, nr, rt, w = (x, y1 if s > 0 else y0, (z0 + z1) / 2), (0, s, 0), (1, 0, 0), (x1 - x0) / n
        b.plate(c, nr, rt, w - 0.03, z1 - z0 - 0.08, mul(STEEL, 1.08))
        up = Vector(c) + Vector((0, 0, (z1 - z0) * 0.3))
        for j in range(3):
            b.plate(up + Vector((0, 0, 0.05 * j)), nr, rt, w * 0.5, 0.015, DARK, 0.008)
        b.plate(Vector(c) + Vector(rt) * (w * 0.32), nr, rt, 0.02, 0.1, BLACK, 0.008)


def extinguisher(b, x, y, z):
    b.tube((x, y, z), (x, y, z + 0.5), 0.07, RED, 10)
    b.tube((x, y, z + 0.5), (x, y, z + 0.58), 0.03, BLACK, 6)


def sign(b, c, n, r, w, h, col):
    b.plate(c, n, r, w, h, col)
    b.plate(c, n, r, w * 0.75, h * 0.25, DIAL, 0.007)


# ---------------------------------------------------------------- the rooms

def fore():
    b = rb.Build()
    y0, y1, zd = 13.0, 21.0, DEEP
    shell(b, y0, y1, zd, LAMPS['fore'])
    bulkhead(b, y0, 1, zd)
    yf = bulkhead(b, y1, -1, zd)
    steps(b, y0, 1)
    # The bow array's cabinets along both sides, and the sonar's console by the bulkhead.
    y = y0 + 1.2
    while y < y1 - 1.5:
        for s in (-1, 1):
            xa, xb = sorted((s * 1.1, s * 1.7))
            cabinet(b, xa, xb, y - 0.55, y + 0.55, zd, zd + 1.8, -s, ELECTRIC, 6)
            # Cables up from each cabinet to the tray.
            b.tube((s * 1.45, y + 0.3, zd + 1.8), (s * 1.45, y + 0.3, zd + 2.27), 0.03, BLACK, 6)
        y += 1.4
    cabinet(b, -1.8, -1.0, y0 + 0.5, y0 + 1.1, zd, zd + 1.8, 1, CONSOLE, 4)
    # The shelves over them with the stores: crates, sacks and boxes lashed down.
    ym = 16.7
    for s in (-1, 1):
        xa, xb = sorted((s * 1.2, s * 1.8))
        b.box(xa, xb, ym - 2.5, ym + 2.5, zd + 2.275, zd + 2.325, WOOD)
        b.box(s * 1.2 - 0.015, s * 1.2 + 0.015, ym - 2.5, ym + 2.5, zd + 2.32, zd + 2.42, mul(WOOD, 0.8))
        y, k = y0 + 1.6, 0
        while y < y1 - 2.4:
            xa, xb = sorted((s * 1.275, s * 1.725))
            b.box(xa, xb, y - 0.3, y + 0.3, zd + 2.325, zd + 2.675, (CARD, FABRIC, mul(WOOD, 1.1))[k % 3])
            b.box(xa - 0.004, xb + 0.004, y - 0.03, y + 0.03, zd + 2.325, zd + 2.68, BLACK)
            y += 0.9
            k += 1
    # The loading hatch in the deckhead, to port: its trunk, the wheel and the folded ladder.
    b.tube((-0.9, y0 + 4, 2.2), (-0.9, y0 + 4, 2.5), 0.35, STEEL, 18)
    b.tube((-0.9, y0 + 4, 2.12), (-0.9, y0 + 4, 2.15), 0.2, RED, 14)
    b.tube((-0.9, y0 + 4, 2.12), (-0.9, y0 + 4, 2.2), 0.025, BRASS, 6)
    # The crates right forward, slatted, and on the bulkhead a lamp board, gauges and a coil of rope.
    for xc, w, h, d in ((0.9, 0.9, 0.7, 0.8), (-0.8, 0.7, 0.5, 0.8)):
        yc = y1 - 0.7
        b.box(xc - w / 2, xc + w / 2, yc - d / 2, yc + d / 2, zd, zd + h, mul(CARD, 0.8))
        for k in range(3):
            z = zd + h * (k + 0.5) / 3
            b.plate((xc, yc - d / 2, z), (0, -1, 0), (1, 0, 0), w - 0.02, h / 3 - 0.03, CARD)
            for s in (-1, 1):
                b.plate((xc + s * w / 2, yc, z), (s, 0, 0), (0, 1, 0), d - 0.02, h / 3 - 0.03, CARD)
        for k in range(4):
            b.plate((xc, yc - d / 2 + d * (k + 0.5) / 4, zd + h), (0, 0, 1), (1, 0, 0), w - 0.02, d / 4 - 0.03, mul(CARD, 1.1))
    n = (0, -1, 0)
    b.box(-0.45, 0.45, yf - 0.1, yf, 0.0, 0.7, CONSOLE)
    for i in range(3):
        b.dial((-0.28 + 0.28 * i, yf - 0.1, 0.5), n, 0.1, 14)
        for j in range(2):
            b.plate((-0.28 + 0.28 * i, yf - 0.1, 0.12 + 0.12 * j), n, (1, 0, 0), 0.16, 0.07, (GREEN, AMBER)[(i + j) % 2])
    for r in (0.12, 0.17, 0.22):
        b.tube((1.75, yf - 0.05 - r * 0.2, 0.2), (1.75, yf - r * 0.2, 0.2), r, mul(CARD, 0.6 + r), 16)
    sign(b, (-0.45, y0 + 0.05, 1.2), (0, 1, 0), (1, 0, 0), 0.5, 0.2, mul(RED, 0.8))
    extinguisher(b, 1.55, y0 + 0.17, zd + 0.7)
    return b.finish('fore')


def living():
    b = rb.Build()
    y0, y1, zd = -6.0, 3.0, UP
    shell(b, y0, y1, zd, LAMPS['living'])
    bulkhead(b, y1, -1, zd)
    bulkhead(b, y0, 1, zd)
    # The mess: the table laid for a meal, its fiddle rail, and the two benches.
    yc = y1 - 1.9
    b.box(-1.35, -0.45, yc - 1, yc + 1, zd + 0.72, zd + 0.78, WOOD)
    for xs in (-1.35, -0.47):
        b.box(xs, xs + 0.02, yc - 1, yc + 1, zd + 0.78, zd + 0.81, mul(WOOD, 0.8))
    for dy in (-0.7, 0.7):
        b.tube((-0.9, yc + dy, zd), (-0.9, yc + dy, zd + 0.72), 0.045, mul(STEEL, 0.8), 8)
    for i in range(3):
        for s in (-1, 1):
            c = Vector((-0.9 + s * 0.25, yc - 0.65 + 0.65 * i, zd + 0.78))
            b.tube(c, c + Vector((0, 0, 0.015)), 0.1, LINEN, 12)
            m = c + Vector((s * 0.02, 0.2, 0))
            b.tube(m, m + Vector((0, 0, 0.09)), 0.035, (RED, mul(ELECTRIC, 1.2))[(i + (s > 0)) % 2], 8)
    for x in (-1.6, -0.2):
        b.box(x - 0.17, x + 0.17, yc - 0.98, yc + 0.98, zd, zd + 0.36, mul(WOOD, 0.8))
        b.box(x - 0.2, x + 0.2, yc - 1, yc + 1, zd + 0.36, zd + 0.45, FABRIC)
    # The galley: the range with its rings and oven doors, the sink, pots on the rail, cupboards over them.
    yg = y1 - 4.0
    b.box(-2.15, -1.55, yg - 0.8, yg + 0.8, zd, zd + 0.88, STEEL)
    b.box(-2.15, -1.53, yg - 0.8, yg + 0.8, zd + 0.88, zd + 0.9, mul(STEEL, 1.15))
    for dy in (-0.55, -0.15):
        for x in (-1.98, -1.7):
            b.tube((x, yg + dy, zd + 0.9), (x, yg + dy, zd + 0.915), 0.1, BLACK, 12)
        b.plate((-1.55, yg + dy, zd + 0.42), (1, 0, 0), (0, 1, 0), 0.36, 0.5, mul(STEEL, 0.6))
        b.tube((-1.52, yg + dy - 0.15, zd + 0.7), (-1.52, yg + dy + 0.15, zd + 0.7), 0.012, BRASS, 5)
        b.dial((-1.55, yg + dy, zd + 0.78), (1, 0, 0), 0.035, 8)
    b.tube((-1.7, yg - 0.15, zd + 0.915), (-1.7, yg - 0.15, zd + 1.05), 0.09, mul(STEEL, 1.1), 12)
    b.tube((-1.98, yg - 0.55, zd + 0.915), (-1.98, yg - 0.55, zd + 1.1), 0.1, mul(BRASS, 0.9), 12)
    b.plate((-1.84, yg + 0.45, zd + 0.9), (0, 0, 1), (1, 0, 0), 0.36, 0.45, mul(STEEL, 0.5))
    b.tube((-2.05, yg + 0.45, zd + 0.9), (-2.05, yg + 0.45, zd + 1.12), 0.015, BRASS, 6)
    b.tube((-2.05, yg + 0.45, zd + 1.12), (-1.88, yg + 0.45, zd + 1.12), 0.015, BRASS, 6)
    b.box(-1.975, -1.625, yg - 0.8, yg + 0.8, zd + 1.2, zd + 1.7, WOOD)
    for k in range(4):
        y = yg - 0.6 + 0.4 * k
        b.plate((-1.625, y, zd + 1.45), (1, 0, 0), (0, 1, 0), 0.37, 0.44, mul(WOOD, 1.12))
        b.plate((-1.625, y + 0.13, zd + 1.32), (1, 0, 0), (0, 1, 0), 0.02, 0.07, BRASS, 0.008)
    # The bunks in two tiers on both sides, with a post and a ladder's rung at each pair, and the lockers.
    for z in (zd + 0.45, zd + 1.25):
        for y in (y0 + 1.0, y0 + 2.95):
            bunk(b, -2.1, -1.4, y - 0.95, y + 0.95, z, 1)
        for y in (y0 + 1.3, y0 + 3.3):
            bunk(b, 1.4, 2.1, y - 0.95, y + 0.95, z, -1)
    for x, ys in ((-1.42, (y0 + 0.08, y0 + 1.97, y0 + 3.87)), (1.42, (y0 + 0.38, y0 + 2.3, y0 + 4.22))):
        for y in ys:
            b.tube((x, y, zd), (x, y, hull_z(1.45)), 0.022, mul(STEEL, 0.7), 6)
    locker_row(b, -1.65, -0.75, y0 + 0.055, y0 + 0.45, zd, zd + 1.8, 0, 1, 3)
    # The wardroom: a table with a chart book and a lamp, and the sofa along the hull.
    yw = y1 - 1.4
    b.box(1.05, 1.65, yw - 0.7, yw + 0.7, zd + 0.69, zd + 0.75, mul(WOOD, 1.1))
    b.tube((1.35, yw, zd), (1.35, yw, zd + 0.69), 0.05, mul(STEEL, 0.8), 8)
    b.box(1.2, 1.5, yw - 0.45, yw - 0.05, zd + 0.75, zd + 0.77, LINEN)
    b.box(1.2, 1.36, yw + 0.2, yw + 0.42, zd + 0.75, zd + 0.8, mul(RED, 0.7))
    b.box(1.725, 2.175, yw - 0.9, yw + 0.9, zd, zd + 0.33, mul(WOOD, 0.8))
    b.box(1.725, 2.175, yw - 0.9, yw + 0.9, zd + 0.33, zd + 0.45, mul(FABRIC, 1.2))
    b.box(2.12, 2.24, yw - 0.9, yw + 0.9, zd + 0.45, zd + 0.95, mul(FABRIC, 1.2))
    for i in range(3):
        b.plate((2.3 - 0.13, yw - 0.5 + 0.5 * i, zd + 1.25), (-1, 0, 0), (0, 1, 0), 0.32, 0.24, mul(WOOD, 0.7))
        b.plate((2.3 - 0.13, yw - 0.5 + 0.5 * i, zd + 1.25), (-1, 0, 0), (0, 1, 0), 0.26, 0.18, (mul(ELECTRIC, 1.3), LINEN, mul(GREEN, 0.6))[i], 0.008)
    # The washroom: its walls, the door with a lamp over it and a mirror round the corner.
    ys = y1 - 3.4
    b.box(1.08, 1.88, ys - 0.65, ys + 0.65, zd, zd + 1.8, STEEL)
    b.plate((1.08, ys, zd + 0.85), (-1, 0, 0), (0, 1, 0), 0.62, 1.6, mul(STEEL, 1.1))
    b.plate((1.08, ys + 0.24, zd + 0.9), (-1, 0, 0), (0, 1, 0), 0.03, 0.12, BRASS, 0.008)
    for j in range(4):
        b.plate((1.08, ys, zd + 0.25 + 0.06 * j), (-1, 0, 0), (0, 1, 0), 0.4, 0.02, DARK, 0.008)
    b.plate((1.08, ys, zd + 1.72), (-1, 0, 0), (0, 1, 0), 0.12, 0.06, GREEN, 0.008)
    # On the forward bulkhead: a noticeboard and a clock; an extinguisher.
    n = (0, -1, 0)
    b.box(0.35, 1.05, y1 - 0.09, y1 - 0.05, zd + 1.1, zd + 1.6, CARD)
    for i in range(4):
        b.plate((0.46 + 0.16 * i, y1 - 0.09, zd + 1.38 - 0.1 * (i % 2)), n, (1, 0, 0), 0.12, 0.17, LINEN)
    b.dial((0.0, y1 - 0.05, zd + 1.75), n, 0.13, 16)
    extinguisher(b, 0.62, y0 + 0.17, zd + 0.6)
    return b.finish('living')


def engine_block(b, x):
    """One diesel: Y −12.2 … −8.8, 0.9 m wide, 1.4 m high (the block, covers, heads, pumps and pipes)."""
    zd, ym, w = DEEP, -10.5, 0.45
    b.box(x - w, x + w, ym - 1.7, ym + 1.7, zd + 0.18, zd + 0.95, ENGINE)
    b.box(x - w * 0.82, x + w * 0.82, ym - 1.68, ym + 1.68, zd + 0.95, zd + 1.08, mul(ENGINE, 0.85))
    aisle = -1 if x > 0 else 1
    for i in range(5):
        y = ym - 1.4 + 0.7 * i
        b.box(x - 0.3, x + 0.3, y - 0.25, y + 0.25, zd + 1.08, zd + 1.36, mul(ENGINE, 1.12))
        b.box(x - 0.2, x + 0.2, y - 0.16, y + 0.16, zd + 1.36, zd + 1.4, mul(STEEL, 0.8))
        # The crankcase door on the aisle side with its bolts, and the fuel pipe to the head.
        f = x + aisle * w
        b.box(min(f, f + aisle * 0.03), max(f, f + aisle * 0.03), y - 0.26, y + 0.26, zd + 0.3, zd + 0.72, mul(ENGINE, 0.8))
        for dy in (-0.2, 0.2):
            for dz in (0.36, 0.66):
                b.disc((f + aisle * 0.03, y + dy, zd + dz), (aisle, 0, 0), 0.022, STEEL, 6)
        b.tube((f - aisle * 0.03, y, zd + 0.95), (x + aisle * 0.3, y, zd + 1.22), 0.014, BRASS, 5)
        # The exhaust stub, up on the hull side.
        b.tube((x - aisle * 0.3, y, zd + 1.22), (x - aisle * 0.42, y, zd + 1.22), 0.07, mul(STEEL, 0.55), 8)
    b.tube((x - aisle * 0.42, ym - 1.6, zd + 1.22), (x - aisle * 0.42, ym + 1.6, zd + 1.22), 0.1, mul(STEEL, 0.5), 10)
    b.tube((x + aisle * 0.4, ym - 1.65, zd + 1.0), (x + aisle * 0.4, ym + 1.65, zd + 1.0), 0.025, BRASS, 6)
    # The after end: the gauge board, and the forward end's flywheel guard.
    b.box(x - 0.3, x + 0.3, ym - 1.76, ym - 1.7, zd + 0.95, zd + 1.35, DARK)
    for i in range(3):
        b.dial((x - 0.2 + 0.2 * i, ym - 1.76, zd + 1.2), (0, -1, 0), 0.075, 12)
    b.tube((x, ym + 1.7, zd + 0.6), (x, ym + 1.86, zd + 0.6), 0.42, mul(ENGINE, 0.7), 18)


def engine():
    y0, y1, zd = -14.0, -6.0, DEEP
    d = rb.Build()
    for x in (-1.05, 1.05):
        engine_block(d, x)
    d.finish('diesels')
    b = rb.Build()
    shell(b, y0, y1, zd, LAMPS['engine'])
    bulkhead(b, y1, -1, zd)
    bulkhead(b, y0, 1, zd)
    steps(b, y1, -1)
    for x in (-1.05, 1.05):
        s = 1 if x > 0 else -1
        # The bed under the diesel, and the generator on its feet: ribbed, with a terminal box.
        b.box(x - 0.47, x + 0.47, -12.25, -8.7, zd, zd + 0.18, mul(DARK, 1.6))
        yg = y1 - 1.0
        b.tube((x, yg - 0.8, zd + 0.6), (x, yg + 0.75, zd + 0.6), 0.52, ELECTRIC, 22)
        for i in range(6):
            b.tube((x, yg - 0.6 + 0.24 * i, zd + 0.6), (x, yg - 0.56 + 0.24 * i, zd + 0.6), 0.55, mul(ELECTRIC, 0.85), 22)
        b.box(x - 0.4, x + 0.4, yg - 0.7, yg + 0.7, zd, zd + 0.15, mul(DARK, 1.6))
        b.box(x - 0.2, x + 0.2, yg - 0.25, yg + 0.25, zd + 1.05, zd + 1.25, mul(ELECTRIC, 0.7))
        b.tube((x, yg, zd + 1.2), (x, yg, 2.5), 0.03, BLACK, 6)
        # The exhaust under the deckhead, lagged, with bands; risers up from the engine.
        b.tube((x, y0 + 1.4, zd + 2.6), (x, y0 + 5.8, zd + 2.6), 0.14, LINEN, 14)
        for i in range(8):
            b.tube((x, y0 + 1.7 + 0.55 * i, zd + 2.6), (x, y0 + 1.75 + 0.55 * i, zd + 2.6), 0.15, mul(STEEL, 0.7), 14)
        b.tube((x + s * 0.42, y0 + 4.6, zd + 1.25), (x, y0 + 4.6, zd + 2.55), 0.08, mul(LINEN, 0.9), 10)
        # Handrails along the engines, on the aisle.
        b.tube((x - s * 0.52, -12.2, zd + 1.0), (x - s * 0.52, -8.8, zd + 1.0), 0.016, BRASS, 6)
        for y in (-12.2, -10.5, -8.8):
            b.tube((x - s * 0.52, y, zd), (x - s * 0.52, y, zd + 1.0), 0.016, BRASS, 6)
    # The snorkel induction with its valve, up through the hull over the port generator.
    b.tube((-1.05, y1 - 1.6, 0.0), (-1.05, y1 - 1.6, hull_z(1.05) - 0.05), 0.17, BRASS, 14)
    b.tube((-1.05, y1 - 1.6, 0.9), (-1.05, y1 - 1.6, 0.96), 0.23, mul(BRASS, 0.8), 14)
    b.wheel((-0.88, y1 - 1.6, 1.2), (1, 0, 0), 0.13)
    # The engine control's desk by the after door: gauges, levers and lamps.
    b.box(-1.9, -1.3, y0 + 0.2, y0 + 0.8, zd, zd + 1.6, CONSOLE)
    n = (1, 0, 0)
    for i in range(3):
        for j in range(3):
            b.dial((-1.3, y0 + 0.32 + 0.18 * i, zd + 1.05 + 0.18 * j), n, 0.07, 10)
        b.tube((-1.3, y0 + 0.32 + 0.18 * i, zd + 0.8), (-1.18, y0 + 0.32 + 0.18 * i, zd + 0.9), 0.012, BLACK, 5)
        b.tube((-1.19, y0 + 0.32 + 0.18 * i, zd + 0.89), (-1.15, y0 + 0.32 + 0.18 * i, zd + 0.925), 0.03, RED, 8)
    # The fuel day tank with its sight glass and cocks.
    b.tube((1.55, y0 + 0.9, zd), (1.55, y0 + 0.9, zd + 1.4), 0.42, STEEL, 20)
    for z in (0.3, 1.1):
        b.tube((1.55, y0 + 0.9, zd + z), (1.55, y0 + 0.9, zd + z + 0.04), 0.435, mul(STEEL, 0.75), 20)
    b.tube((1.12, y0 + 0.9, zd + 0.3), (1.12, y0 + 0.9, zd + 1.15), 0.014, AMBER, 6)
    b.wheel((1.13, y0 + 0.72, zd + 0.2), (-1, 0, 0), 0.06)
    # The ventilation trunk along the middle with its louvres.
    ym = (y0 + y1) / 2
    b.box(-0.3, 0.3, ym - 3.25, ym + 3.25, zd + 3.475, zd + 3.725, mul(STEEL, 1.05))
    for i in range(6):
        for s in (-1, 1):
            b.plate((s * 0.3, ym - 2.6 + 1.05 * i, zd + 3.6), (s, 0, 0), (0, 1, 0), 0.5, 0.12, DARK)
    # Pipes along the hull with valves; tools and an extinguisher by the door.
    for s in (-1, 1):
        for z, r, c in ((-0.2, 0.05, BRASS), (-0.42, 0.04, mul(STEEL, 0.8)), (0.0, 0.03, mul(RED, 0.8))):
            b.tube((s * 2.55, y0 + 1.6, z), (s * 2.55, y1 - 0.2, z), r, c, 8)
        for y in (-12.0, -10.0, -8.0):
            b.wheel((s * 2.52, y, -0.2), (-s, 0, 0), 0.08)
    sign(b, (0.0, y0 + 0.05, 0.75), (0, 1, 0), (1, 0, 0), 0.5, 0.16, mul(AMBER, 0.9))
    extinguisher(b, 0.62, y0 + 0.17, zd + 0.6)
    return b.finish('engine')


def motor():
    y0, y1, zd = -20.0, -14.0, DEEP
    # The shaft: from the motor to the bulkhead, with the coupling's flanges and bolts, and marks to see it turn.
    c = rb.Build()
    c.tube((0, y0 + 0.05, 0), (0, y0 + 1.3, 0), 0.16, mul(STEEL, 1.15), 18)
    for y in (y0 + 1.02, y0 + 1.12):
        c.tube((0, y, 0), (0, y + 0.08, 0), 0.32, mul(STEEL, 0.85), 20)
    for k in range(8):
        a = 2 * pi * k / 8
        c.tube((0.25 * cos(a), y0 + 0.97, 0.25 * sin(a)), (0.25 * cos(a), y0 + 1.24, 0.25 * sin(a)), 0.03, BRASS if k else RED, 6)
    c.box(0.15, 0.17, y0 + 0.1, y0 + 1.0, -0.02, 0.02, AMBER)
    c.finish('shaft')
    b = rb.Build()
    shell(b, y0, y1, zd, LAMPS['motor'])
    bulkhead(b, y1, -1, zd)
    ya = bulkhead(b, y0, 1, zd)
    # The main motor: a ribbed drum with end shields, lifting eyes, ventilation slots and its name plate.
    ym = y0 + 2.8
    b.tube((0, ym - 1.5, 0), (0, ym + 1.5, 0), 1.0, ELECTRIC, 32)
    for i in range(9):
        y = ym - 1.4 + 0.35 * i
        b.tube((0, y - 0.03, 0), (0, y + 0.03, 0), 1.05, mul(ELECTRIC, 0.85), 32)
    for y, s in ((ym - 1.5, -1), (ym + 1.5, 1)):
        b.tube((0, y, 0), (0, y + s * 0.03, 0), 0.75, mul(ELECTRIC, 0.7), 28)
        b.tube((0, y + s * 0.03, 0), (0, y + s * 0.1, 0), 0.3, mul(STEEL, 0.75), 20)
        for k in range(12):
            a = 2 * pi * k / 12
            b.disc((0.88 * cos(a), y, 0.88 * sin(a)), (0, s, 0), 0.03, STEEL, 6)
    for s in (-1, 1):
        for i in range(8):
            y = ym - 1.22 + 0.35 * i
            a = 0.35
            b.plate((s * cos(a), y, sin(a)), (s * cos(a), 0, sin(a)), (0, 1, 0), 0.2, 0.28, DARK, 0.012)
        xa, xb = sorted((s * 0.45, s * 0.85))
        b.box(xa, xb, ym - 1.3, ym + 1.3, zd, -0.6, mul(DARK, 1.6))
    # The cooling's drums across the top, joined by a pipe.
    for y in (y0 + 1.9, y0 + 3.7):
        b.tube((-0.45, y, 1.3), (0.45, y, 1.3), 0.22, BRASS, 16)
        b.tube((0.0, y, 1.0), (0.0, y, 1.12), 0.1, mul(BRASS, 0.8), 10)
    b.tube((0.3, y0 + 1.9, 1.45), (0.3, y0 + 3.7, 1.45), 0.05, mul(BRASS, 0.85), 8)
    # The thrust bearing round the shaft.
    b.box(-0.5, 0.5, y0 + 0.3, y0 + 0.9, zd, zd + 0.8, mul(STEEL, 0.9))
    for s in (-1, 1):
        xa, xb = sorted((s * 0.18, s * 0.42))
        b.box(xa, xb, y0 + 0.35, y0 + 0.85, zd + 0.8, 0.12, mul(STEEL, 0.8))
        b.dial((s * 0.3, y0 + 0.9, zd + 0.6), (0, 1, 0), 0.07, 10)
    b.tube((0, ya, 0), (0, ya + 0.1, 0), 0.26, mul(BRASS, 0.9), 18)
    # The switchboards to port, with instruments in three rows and the breakers' handles.
    yb = y1 - 1.4
    b.box(-2.05, -1.65, yb - 1, yb + 1, zd, zd + 1.8, CONSOLE)
    n = (1, 0, 0)
    for i in range(7):
        y = yb - 0.84 + 0.28 * i
        b.dial((-1.65, y, zd + 1.62), n, 0.1, 12)
        b.plate((-1.65, y, zd + 1.38), n, (0, 1, 0), 0.2, 0.12, SCREEN)
        b.plate((-1.65, y, zd + 1.38), n, (0, 1, 0), 0.15, 0.012, GREEN, 0.008)
        b.box(-1.65, -1.6, y - 0.05, y + 0.05, zd + 0.85, zd + 1.05, DARK)
        b.box(-1.6, -1.52, y - 0.015, y + 0.015, zd + 0.93, zd + 0.97, RED)
        b.plate((-1.65, y, zd + 0.42), n, (0, 1, 0), 0.24, 0.6, mul(CONSOLE, 1.12))
    # The workbench to starboard: the vice, drawers, and the board with its tools.
    b.box(1.72, 2.2, yb - 0.98, yb + 0.98, zd, zd + 0.82, mul(WOOD, 0.8))
    b.box(1.7, 2.2, yb - 1, yb + 1, zd + 0.82, zd + 0.9, WOOD)
    for i in range(4):
        for j in range(3):
            y, z = yb - 0.72 + 0.48 * i, zd + 0.18 + 0.23 * j
            b.plate((1.72, y, z), (-1, 0, 0), (0, 1, 0), 0.44, 0.2, mul(WOOD, 1.05))
            b.plate((1.72, y, z), (-1, 0, 0), (0, 1, 0), 0.12, 0.02, BRASS, 0.008)
    b.box(1.74, 1.9, yb + 0.5, yb + 0.7, zd + 0.9, zd + 1.06, mul(ELECTRIC, 0.7))
    b.tube((1.6, yb + 0.6, zd + 0.98), (1.74, yb + 0.6, zd + 0.98), 0.02, STEEL, 6)
    b.box(2.14, 2.2, yb - 0.9, yb + 0.9, zd + 1.1, zd + 1.8, mul(STEEL, 0.9))
    for i in range(9):
        y, h = yb - 0.75 + 0.19 * i, 0.2 + 0.12 * ((i * 5) % 4) / 3
        b.plate((2.14, y, zd + 1.62 - h / 2), (-1, 0, 0), (0, 1, 0), 0.03, h, DARK, 0.008)
        b.plate((2.14, y, zd + 1.64), (-1, 0, 0), (0, 1, 0), 0.08, 0.05, (RED, mul(STEEL, 0.5), AMBER)[i % 3], 0.012)
    # The propulsion's electronics right aft, on both sides.
    for s in (-1, 1):
        xa, xb = sorted((s * 1.8, s * 2.2))
        cabinet(b, xa, xb, y0 + 1.05, y0 + 1.95, zd, zd + 1.4, -s, ELECTRIC, 4)
    for s in (-1, 1):
        for z, c in ((0.55, BRASS), (0.75, mul(STEEL, 0.8))):
            b.tube((s * 2.55, y0 + 0.2, z), (s * 2.55, y1 - 0.2, z), 0.04, c, 8)
        b.wheel((s * 2.52, ym, 0.55), (-s, 0, 0), 0.08)
    extinguisher(b, -1.0, y0 + 0.2, zd + 0.6)
    return b.finish('motor')


def pump():
    """The pump room under the control room's deck: from its floor to the deck's underside."""
    b = rb.Build()
    y0, y1, zd, zt = 3.0, 13.0, LOW, UP - 0.06
    bm, paint = b.bm, b.paint
    # The hull's sides between the two decks, their ribs, and the floor.
    a0, a1 = acos(zt / R), acos(zd / R)
    n = 20
    ys = [y0 + 0.5 * i for i in range(n + 1)]
    for s in (-1, 1):
        rings = [[bm.verts.new((s * R * sin(a0 + (a1 - a0) * k / 8), y, R * cos(a0 + (a1 - a0) * k / 8))) for k in range(9)] for y in ys]
        for i in range(n):
            for k in range(8):
                f = bm.faces.new((rings[i][k], rings[i][k + 1], rings[i + 1][k + 1], rings[i + 1][k]))
                paint[f] = mul(HULL, 0.88 + 0.06 * ((k // 4 + i // 4) % 2))
                c = f.calc_center_median()
                b.shell.append((f, Vector((-c.x, 0, -c.z))))
        ribs(b, ys[1:-1], *sorted((s * a0, s * a1)), 6)
    half = hull_z(zd) - 0.01
    xs = [-half] + [0.5 * i for i in range(-4, 5)] + [half]
    for i in range(n):
        for j in range(len(xs) - 1):
            f = bm.faces.new([bm.verts.new(p) for p in ((xs[j] + 0.006, ys[i] + 0.006, zd), (xs[j + 1] - 0.006, ys[i] + 0.006, zd), (xs[j + 1] - 0.006, ys[i + 1] - 0.006, zd), (xs[j] + 0.006, ys[i + 1] - 0.006, zd))])
            paint[f] = mul(DECK, 0.85 + 0.08 * ((i + j) % 2))
            b.shell.append((f, Vector((0, 0, 1))))
    f = bm.faces.new([bm.verts.new(p) for p in ((-half, y0, zd - 0.012), (half, y0, zd - 0.012), (half, y1, zd - 0.012), (-half, y1, zd - 0.012))])
    paint[f] = mul(DECK, 0.35)
    b.shell.append((f, Vector((0, 0, 1))))
    # The deck's underside with its beams, open at the hatch (Y 7, X 1.25, 0.7 m square).
    hx0, hx1, hy0, hy1 = 0.9, 1.6, 6.65, 7.35
    w = hull_z(zt) - 0.01
    for x0, x1, ya, yb in ((-w, hx0, y0, y1), (hx1, w, y0, y1), (hx0, hx1, y0, hy0), (hx0, hx1, hy1, y1)):
        f = bm.faces.new([bm.verts.new(p) for p in ((x0, ya, zt), (x1, ya, zt), (x1, yb, zt), (x0, yb, zt))])
        paint[f] = mul(BULKHEAD, 0.9)
        b.shell.append((f, Vector((0, 0, -1))))
    for y in ys[1:-1:2]:
        if hy0 - 0.1 < y < hy1 + 0.1:
            b.box(-w + 0.05, hx0 - 0.02, y - 0.03, y + 0.03, zt - 0.1, zt, mul(STEEL, 0.8))
            b.box(hx1 + 0.02, w - 0.05, y - 0.03, y + 0.03, zt - 0.1, zt, mul(STEEL, 0.8))
        else:
            b.box(-w + 0.05, w - 0.05, y - 0.03, y + 0.03, zt - 0.1, zt, mul(STEEL, 0.8))
    for x0, x1, ya, yb in ((hx0 - 0.03, hx0, hy0, hy1), (hx1, hx1 + 0.03, hy0, hy1), (hx0, hx1, hy0 - 0.03, hy0), (hx0, hx1, hy1, hy1 + 0.03)):
        b.box(x0, x1, ya, yb, zt - 0.1, UP - 0.005, mul(AMBER, 0.75))
    bulkhead(b, y0, 1, zd, zt)
    bulkhead(b, y1, -1, zd, zt)
    # The ladder under the hatch.
    x, y = 1.25, 7.0
    for s in (-1, 1):
        b.tube((x, y + s * 0.2, zd), (x, y + s * 0.2, UP - 0.1), 0.025, STEEL, 8)
    z = UP - 0.35
    while z > zd + 0.1:
        b.tube((x, y - 0.2, z), (x, y + 0.2, z), 0.018, mul(STEEL, 1.15), 6)
        z -= 0.28
    # The trim and compensating pumps to port, forward: motor on top, flanges and pipes to the manifold.
    for yp in (y1 - 2.5, y1 - 1.4):
        b.tube((-1.0, yp, zd), (-1.0, yp, zd + 0.12), 0.28, mul(DARK, 1.6), 16)
        b.tube((-1.0, yp, zd + 0.12), (-1.0, yp, zd + 0.42), 0.22, ENGINE, 16)
        b.tube((-1.0, yp, zd + 0.42), (-1.0, yp, zd + 0.8), 0.26, ELECTRIC, 16)
        b.tube((-1.2, yp, zd + 0.27), (-1.6, yp, zd + 0.27), 0.06, BRASS, 10)
        b.tube((-1.6, yp, zd + 0.27), (-1.6, yp, zd + 1.1), 0.06, BRASS, 10)
    b.tube((-1.6, y1 - 3.5, zd + 1.1), (-1.6, y1 - 0.5, zd + 1.1), 0.07, BRASS, 10)
    for i in range(5):
        b.wheel((-1.54, y1 - 3.2 + 0.6 * i, zd + 1.1), (1, 0, 0), 0.09, RED if i % 2 else mul(BRASS, 0.9))
    # The HP air bottles in their rack, two rows of three, with necks and the manifold's gauges.
    for z in (zd + 0.35, zd + 0.85):
        for x in (-1.5, -1.05, -0.6):
            b.tube((x, y0 + 1.5, z), (x, y0 + 4.5, z), 0.2, AIR, 14)
            b.tube((x, y0 + 4.5, z), (x, y0 + 4.62, z), 0.06, BRASS, 8)
    for y in (y0 + 1.9, y0 + 4.1):
        b.box(-1.75, -0.37, y - 0.03, y + 0.03, zd, zd + 0.13, mul(STEEL, 0.7))
        b.box(-1.75, -0.37, y - 0.03, y + 0.03, zd + 0.57, zd + 0.63, mul(STEEL, 0.7))
    b.tube((-1.5, y0 + 4.62, zd + 0.6), (-0.6, y0 + 4.62, zd + 0.6), 0.025, BRASS, 6)
    for i in range(3):
        b.dial((-1.3 + 0.3 * i, y0 + 4.67, zd + 1.2), (0, 1, 0), 0.08, 12)
    b.tube((-1.3, y0 + 4.63, zd + 1.2), (-0.7, y0 + 4.63, zd + 1.2), 0.03, BRASS, 6)
    # The compressors to starboard, aft: block, finned cylinder, flywheel and gauge.
    for yc in (y0 + 1.2, y0 + 2.4):
        b.box(1.05, 1.65, yc - 0.45, yc + 0.45, zd, zd + 0.5, ENGINE)
        b.tube((1.35, yc - 0.35, zd + 0.7), (1.35, yc + 0.35, zd + 0.7), 0.13, AIR, 14)
        for i in range(6):
            b.tube((1.35, yc - 0.3 + 0.11 * i, zd + 0.7), (1.35, yc - 0.28 + 0.11 * i, zd + 0.7), 0.16, mul(AIR, 0.8), 14)
        b.tube((1.05, yc, zd + 0.28), (1.02, yc, zd + 0.28), 0.18, mul(DARK, 1.6), 16)
        b.dial((1.05, yc - 0.32, zd + 0.38), (-1, 0, 0), 0.06, 10)
    # The drain pump and its starter, and the main line along the side.
    b.tube((1.3, y1 - 1.6, zd), (1.3, y1 - 1.6, zd + 0.35), 0.25, ENGINE, 16)
    b.tube((1.3, y1 - 1.6, zd + 0.35), (1.3, y1 - 1.6, zd + 0.7), 0.28, ELECTRIC, 16)
    cabinet(b, 1.375, 1.725, y1 - 3.05, y1 - 2.35, zd, zd + 1.1, -1, ELECTRIC, 3)
    b.tube((2.1, y0 + 1.0, zd + 1.1), (2.1, y0 + 9.0, zd + 1.1), 0.05, BRASS, 8)
    for y in (y0 + 2.6, y0 + 5.2, y0 + 7.6):
        b.wheel((2.06, y, zd + 1.1), (-1, 0, 0), 0.08)
    for x, c in ((-0.4, BRASS), (0.2, mul(STEEL, 0.8)), (0.45, mul(RED, 0.8))):
        b.tube((x, y0 + 0.06, zt - 0.14), (x, y1 - 0.06, zt - 0.14), 0.035, c, 8)
    return b.finish('pump')


# ---------------------------------------------------------------- the light

# Along each room (Y), where the game lights its lamps (boatRooms.ts): under the deckhead at Z 2.7, the pump room's on its beams.
LAMPS = {
    'fore': [14.5, 17.0, 19.5],
    'living': [-4.5, -2.0, 0.5],
    'engine': [-12.5, -10.0, -7.5],
    'motor': [-18.5, -16.0],
    'pump': [5.0, 8.0, 11.0],
}


def build_all():
    setup()
    fore(), living(), engine(), motor(), pump()
    door_slab('doorEngine', -6.0)
    door_slab('doorMotor', -14.0)
    bpy.context.view_layer.update()
    out = {}
    for room, names in (('fore', ['fore']), ('living', ['living', 'doorEngine']), ('engine', ['engine', 'diesels', 'doorMotor']), ('motor', ['motor', 'shaft']), ('pump', ['pump'])):
        z = UP - 0.25 if room == 'pump' else 2.6
        rb.LAMPS = [((0, y, z), 0.7 if room == 'pump' else 1.15) for y in LAMPS[room]]
        still = [n for n in names if not n.startswith('door')]
        out.update(rb.bake(names, tuple(still), samples=14))
    return out


def stats():
    return rb.stats()
