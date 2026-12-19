"""Builds the ubatssim submarine in Blender. Blender X = starboard, Y = forward, Z = up; 1 unit = 1 m."""
import bpy, bmesh, math, os
from math import sin, cos, pi, sqrt, radians, atan
from mathutils import Vector

L, R, LN, LT = 60.0, 3.1, 9.0, 16.0  # src/sim/config/submarine.ts: hull
COLL = 'ubat'
# Paint: linear multipliers of the material's colour (the paint base, 0x5a6670 for hull and sail).
P_HULL, P_SAIL, HOLE, GLASS = 0.40, 0.30, 0.03, 0.04
PAINT_BASE = 0x5a6670


def hull_radius(x):
    """hullRadius in src/sim/hull.ts."""
    bow, tail = L / 2 - LN, -L / 2 + LT
    if x > L / 2 or x < -L / 2:
        return 0.0
    if x > bow:
        s = (x - bow) / LN
        return R * sqrt(max(0.0, 1 - s * s))
    if x < tail:
        s = (tail - x) / LT
        return R * (1 - s * s)
    return R


def yt(c):
    """NACA four-digit half thickness per unit thickness (max 0.5 near c = 0.3)."""
    return 5 * (0.2969 * sqrt(c) - 0.1260 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1015 * c ** 4)


# ---------------------------------------------------------------- scene and materials

def srgb(h):
    def lin(v):
        v /= 255.0
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return (lin((h >> 16) & 255), lin((h >> 8) & 255), lin(h & 255), 1.0)


def make_mat(name, hexcol, rough, metal):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    attr = nt.nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Col'
    mix = nt.nodes.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    mix.blend_type = 'MULTIPLY'
    mix.inputs[0].default_value = 1.0
    mix.inputs[7].default_value = srgb(hexcol)
    nt.links.new(attr.outputs['Color'], mix.inputs[6])
    nt.links.new(mix.outputs[2], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    nt.links.new(bsdf.outputs[0], out.inputs[0])
    out.location = (400, 0)
    bsdf.location = (100, 0)
    mix.location = (-150, 0)
    attr.location = (-400, 0)
    m.use_fake_user = True
    return m


def setup():
    cube = bpy.data.objects.get('Cube')
    if cube and cube.type == 'MESH' and len(cube.data.vertices) == 8:
        me = cube.data
        bpy.data.objects.remove(cube)
        if me.users == 0:
            bpy.data.meshes.remove(me)
    if COLL not in bpy.data.collections:
        c = bpy.data.collections.new(COLL)
        bpy.context.scene.collection.children.link(c)
    make_mat('outerHull', PAINT_BASE, 0.8, 0.2)
    make_mat('pressureHull', 0x6b7a85, 0.6, 0.4)
    make_mat('sail', PAINT_BASE, 0.8, 0.2)
    make_mat('fins', 0x3a434a, 0.7, 0.2)
    make_mat('propeller', 0xb08d57, 0.4, 0.8)
    sc = bpy.context.scene
    sc.unit_settings.system = 'METRIC'
    sc.unit_settings.scale_length = 1.0
    # Lighting for the check renders only (not exported).
    w = sc.world or bpy.data.worlds.new('World')
    sc.world = w
    try:
        w.use_nodes = True
    except Exception:
        pass
    bg = w.node_tree.nodes.get('Background')
    if bg:
        bg.inputs[0].default_value = (0.50, 0.58, 0.66, 1)
        bg.inputs[1].default_value = 1.0
    light = bpy.data.objects.get('Light')
    if light:
        light.data.type = 'SUN'
        light = bpy.data.objects['Light']
        light.data.energy = 4.0
        light.rotation_mode = 'QUATERNION'
        light.rotation_quaternion = Vector((-0.55, -0.45, -0.8)).to_track_quat('-Z', 'Y')
    try:
        sc.view_settings.view_transform = 'Standard'
    except Exception:
        pass


def new_bm():
    bm = bmesh.new()
    bm.loops.layers.float_color.new('Col')
    return bm, {}


def finalize(name, bm, origin, mat, paint, angle=35.0, base=1.0):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    col = bm.loops.layers.float_color['Col']
    for f in bm.faces:
        m = paint.get(f, base)
        c = (m[0], m[1], m[2], 1.0) if isinstance(m, tuple) else (m, m, m, 1.0)
        for l in f.loops:
            l[col] = c
        f.smooth = True
    lim = radians(angle)
    for e in bm.edges:
        e.smooth = not (len(e.link_faces) == 2 and e.calc_face_angle(0.0) > lim)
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
    me.materials.append(bpy.data.materials[mat])
    try:
        me.color_attributes.active_color = me.color_attributes['Col']
        me.color_attributes.render_color_index = me.color_attributes.find('Col')
    except Exception:
        pass
    ob = bpy.data.objects.new(name, me)
    ob.location = o
    bpy.data.collections[COLL].objects.link(ob)
    return ob


def inset(bm, paint, face, quad, u0, u1, v0, v1, mult):
    """Replaces a quad by a rim and an inner patch (same surface), painted `mult`. quad = (a, b, c, d): u a→b, v a→d."""
    a, b, c, d = [v.co.copy() for v in quad]
    base = paint.pop(face, None)

    def P(u, v):
        return (a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + c * u) * v
    inner = [bm.verts.new(p) for p in (P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1))]
    bm.faces.remove(face)
    for j in range(4):
        k = (j + 1) % 4
        rim = bm.faces.new((quad[j], quad[k], inner[k], inner[j]))
        if base is not None:
            paint[rim] = base
    f = bm.faces.new(inner)
    paint[f] = mult
    return f


def lathe_z(bm, cx, cy, prof, n, cap_top=True, cap_bot=False, phase=0.0):
    """Body of revolution about a vertical axis; prof = [(z, r)], bottom first. Angle 0 points forward (+Y)."""
    rings = [[bm.verts.new((cx + r * sin(2 * pi * k / n + phase), cy + r * cos(2 * pi * k / n + phase), z))
              for k in range(n)] for z, r in prof]
    faces = {}
    for i in range(len(prof) - 1):
        for k in range(n):
            k1 = (k + 1) % n
            faces[(i, k)] = bm.faces.new((rings[i][k], rings[i][k1], rings[i + 1][k1], rings[i + 1][k]))
    top = bm.faces.new(rings[-1]) if cap_top else None
    if cap_bot:
        bm.faces.new(rings[0][::-1])
    return faces, top


def box(bm, x0, x1, y0, y1, z0, z1):
    v = [bm.verts.new((x, y, z)) for z in (z0, z1) for y in (y0, y1) for x in (x0, x1)]
    idx = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    return [bm.faces.new([v[i] for i in f]) for f in idx]


def strip_cap(bm, ring, M):
    """Caps a foil outline [LE, A1..AM, BM..B1] with a triangle and quads across."""
    A = lambda j: ring[j]
    B = lambda j: ring[2 * M + 1 - j]
    out = [bm.faces.new((ring[0], A(1), B(1)))]
    for j in range(1, M):
        out.append(bm.faces.new((B(j), A(j), A(j + 1), B(j + 1))))
    return out


# ---------------------------------------------------------------- outer hull

NSEG = 48


def hull_stations():
    """Rings along the hull: close where it curves, 1 m apart along the parallel middle body and the fore part of the tail."""
    ys = [-30.0] + [-29.5 + 0.5 * i for i in range(16)]      # −29.5 … −22
    ys += [float(y) for y in range(-21, 22)]                  # −21 … 21
    ys += [21.5 + 0.5 * i for i in range(17)]                 # 21.5 … 29.5
    return ys + [29.75, 29.9, 29.97, 30.0]


def build_hull():
    bm, paint = new_bm()
    ys = hull_stations()
    rings = {}
    for b, y in enumerate(ys):
        r = hull_radius(y)
        if b == 0 or b == len(ys) - 1:
            rings[b] = bm.verts.new((0, y, 0))
        else:
            rings[b] = [bm.verts.new((r * sin(2 * pi * k / NSEG), y, r * cos(2 * pi * k / NSEG))) for k in range(NSEG)]
    last = len(ys) - 1
    for k in range(NSEG):
        k1 = (k + 1) % NSEG
        bm.faces.new((rings[0], rings[1][k1], rings[1][k]))
        bm.faces.new((rings[last], rings[last - 1][k], rings[last - 1][k1]))
    for b in range(1, last - 1):
        y0, y1 = ys[b], ys[b + 1]
        ym = (y0 + y1) / 2
        whole = abs(y0 - round(y0)) < 1e-6
        u = (0.3, 0.7) if y1 - y0 > 0.75 else (0.1, 0.9)  # holes 0.4 m long whatever the ring spacing
        for k in range(NSEG):
            k1 = (k + 1) % NSEG
            ks = k if k < NSEG // 2 else NSEG - 1 - k
            quad = (rings[b][k], rings[b + 1][k], rings[b + 1][k1], rings[b][k1])
            f = bm.faces.new(quad)
            # Plating: long strakes of 6 m plates, the butts staggered from strake to strake.
            strake = ks // 6
            plate = int((ym + 30 + (strake % 2) * 3) // 6)
            m = P_HULL * (0.95 + 0.025 * ((plate * 7 + strake * 13) % 5))
            if ks <= 1 and -16 <= ym <= 23:
                m = 0.22  # deck walkway (non-slip)
            if 25.4 < ym < 28.6:
                m = 0.17  # sonar window in the bow
            paint[f] = m
            if ks == 3 and whole and -13 <= y0 <= 20:
                inset(bm, paint, f, quad, u[0], u[1], 0.3, 0.7, HOLE)  # limber holes
            if ks == 21 and whole and (22 <= y0 <= 26 or -25 <= y0 <= -20):
                inset(bm, paint, f, quad, u[0], u[1], 0.2, 0.8, HOLE)  # flood ports under the main ballast
            if ks in (5, 7, 9) and (abs(y0 - 23.0) < 1e-6 or abs(y0 + 21.0) < 1e-6):
                inset(bm, paint, f, quad, 0.5 - 0.12 / (y1 - y0), 0.5 + 0.12 / (y1 - y0), 0.3, 0.7, 0.9)  # draught marks
    # Deck hatches.
    for y in (17.5, -3.0, -11.0):
        faces, top = lathe_z(bm, 0, y, [(2.95, 0.42), (R + 0.06, 0.42), (R + 0.09, 0.36)], 12)
        for f in faces.values():
            paint[f] = 0.62
        paint[top] = 0.28
    # Bollards in pairs, and the towing eye on the bow.
    for y in (21.0, 15.0, -9.0, -15.0):
        for x in (-0.45, 0.45):
            faces, top = lathe_z(bm, x, y, [(3.0, 0.08), (3.25, 0.08), (3.25, 0.12), (3.31, 0.12)], 8)
            for f in list(faces.values()) + [top]:
                paint[f] = 0.6
    r = hull_radius(26.35)
    for f in box(bm, -0.06, 0.06, 26.2, 26.5, r - 0.08, r + 0.2):
        paint[f] = 0.6
    add_stabilisers(bm, paint)
    return finalize('outerHull', bm, (0, 0, 0), 'outerHull', paint, base=P_HULL)


# ---------------------------------------------------------------- sail

SAIL = dict(y0=4.5, y1=11.5, top=7.7, t=1.4)  # centre (0, 8, 5.4), length 7, height 4.6, thickness 1.4


def build_sail():
    bm, paint = new_bm()
    M = 12
    cs = [0.5 * (1 - cos(pi * j / M)) for j in range(M + 1)]
    norm = 0.5 / max(yt(c) for c in cs)
    zs = [2.6, 2.95, 3.15, 3.35, 3.6, 3.9, 4.05, 4.3, 6.2, 6.7, 7.2, 7.4, 7.55, 7.65, 7.7]
    rings = []
    hts = []
    for z in zs:
        g = min(1.2, max(0.0, (3.9 - z) / 0.9)) ** 2  # fillet towards the hull
        le = SAIL['y1'] + 0.5 * g
        te = SAIL['y0'] - 0.7 * g
        if z > 7.2:  # rounded upper forward corner, radius 0.5
            le -= 0.5 * (1 - sqrt(max(0.0, 1 - ((z - 7.2) / 0.5) ** 2)))
        ht = [max(0.03, SAIL['t'] * yt(c) * norm) * (1 + 0.7 * g) for c in cs]
        ys = [te + (1 - c) * (le - te) for c in cs]
        ring = [bm.verts.new((0, ys[0], z))]
        ring += [bm.verts.new((ht[j], ys[j], z)) for j in range(1, M + 1)]
        ring += [bm.verts.new((-ht[j], ys[j], z)) for j in range(M, 0, -1)]
        rings.append(ring)
        hts.append((ht, ys))
    n = len(rings[0])
    side = {}
    for i in range(len(zs) - 1):
        for k in range(n):
            k1 = (k + 1) % n
            quad = (rings[i][k], rings[i][k1], rings[i + 1][k1], rings[i + 1][k])
            side[(i, k)] = (bm.faces.new(quad), quad)
    # Bridge windows (band 6.2–6.7) around the leading edge, and limber holes at the foot (4.05–4.3).
    iw, il = zs.index(6.2), zs.index(4.05)
    for k in (0, 1, 2, n - 1, n - 2, n - 3):
        f, q = side[(iw, k)]
        inset(bm, paint, f, q, 0.14, 0.86, 0.3, 0.78, GLASS)
    for k in list(range(4, 10)) + [n - 1 - k for k in range(4, 10)]:
        f, q = side[(il, k)]
        inset(bm, paint, f, q, 0.3, 0.7, 0.2, 0.8, HOLE)
    # Top with the bridge cockpit (deck at 7.4, config bridge.deck) between stations ja and jb.
    top = rings[-1]
    ht, ys = hts[-1]
    S = lambda j: top[j]
    P = lambda j: top[2 * M + 1 - j]
    ja, jb, zt, zf = 2, 4, SAIL['top'], 7.4
    xi = {j: min(0.45, ht[j] - 0.12) for j in range(ja, jb + 1)}
    iS = {j: bm.verts.new((xi[j], ys[j], zt)) for j in xi}
    iP = {j: bm.verts.new((-xi[j], ys[j], zt)) for j in xi}
    fS = {j: bm.verts.new((xi[j], ys[j], zf)) for j in xi}
    fP = {j: bm.verts.new((-xi[j], ys[j], zf)) for j in xi}
    bm.faces.new((top[0], S(1), P(1)))
    for j in range(1, M):
        if j == ja - 1:
            bm.faces.new((P(j), S(j), S(j + 1), iS[j + 1], iP[j + 1], P(j + 1)))
        elif ja <= j < jb:
            bm.faces.new((S(j), S(j + 1), iS[j + 1], iS[j]))
            bm.faces.new((P(j), iP[j], iP[j + 1], P(j + 1)))
            paint[bm.faces.new((fP[j], fS[j], fS[j + 1], fP[j + 1]))] = 0.14
            paint[bm.faces.new((iS[j], iS[j + 1], fS[j + 1], fS[j]))] = 0.2
            paint[bm.faces.new((iP[j], fP[j], fP[j + 1], iP[j + 1]))] = 0.2
        elif j == jb:
            bm.faces.new((P(j), iP[j], iS[j], S(j), S(j + 1), P(j + 1)))
        else:
            bm.faces.new((P(j), S(j), S(j + 1), P(j + 1)))
    paint[bm.faces.new((iP[ja], iS[ja], fS[ja], fP[ja]))] = 0.2
    paint[bm.faces.new((iP[jb], fP[jb], fS[jb], iS[jb]))] = 0.2
    # Collars where the masts come up: a lighter ring round a dark opening.
    zt = SAIL['top']
    for y, hole, outer in ((8.6, 0.255, 0.33), (7.5, 0.22, 0.30), (6.4, 0.335, 0.375)):
        faces, cap = lathe_z(bm, 0, y, [(zt - 0.04, outer), (zt + 0.04, outer), (zt + 0.04, hole)], 10)
        for f in faces.values():
            paint[f] = 0.55
        paint[cap] = 0.015
    # Windscreen round the fore end of the bridge: dark glass, raked aft, with a lighter top frame.
    order = [P(3), P(2), P(1), top[0], S(1), S(2), S(3)]
    cols = []
    for v in order:
        x, y = v.co.x, v.co.y
        cols.append([bm.verts.new(p) for p in ((x * 0.97, y, zt), (x * 0.9, y - 0.10, zt + 0.35),
                                               (x * 0.8, y - 0.14, zt + 0.35), (x * 0.82, y - 0.06, zt))])
    for i in range(len(cols) - 1):
        a, b = cols[i], cols[i + 1]
        paint[bm.faces.new((a[0], b[0], b[1], a[1]))] = GLASS
        paint[bm.faces.new((a[1], b[1], b[2], a[2]))] = 0.5
        paint[bm.faces.new((a[2], b[2], b[3], a[3]))] = GLASS
        bm.faces.new((a[3], b[3], b[0], a[0]))  # closed underneath, so that every face turns outwards
    paint[bm.faces.new(cols[0])] = 0.5
    paint[bm.faces.new(cols[-1][::-1])] = 0.5
    # Lanterns: red to port, green to starboard, white aft.
    for f in box(bm, 0.64, 0.78, 8.9, 9.15, 6.9, 7.08):
        paint[f] = (0.1, 1.0, 0.25)
    for f in box(bm, -0.78, -0.64, 8.9, 9.15, 6.9, 7.08):
        paint[f] = (1.0, 0.1, 0.08)
    for f in box(bm, -0.06, 0.06, SAIL['y0'] - 0.1, SAIL['y0'] + 0.06, 7.2, 7.36):
        paint[f] = 1.0
    return finalize('sail', bm, (0, 8, 5.4), 'sail', paint, base=P_SAIL)


# ---------------------------------------------------------------- rudder and stern planes

# The hinge is at the fin's position in the configuration. Ahead of it a fixed stabiliser (part of the hull), abaft
# it the flap that turns. Two panels × 2 m × (1.35 + 1.2) m mean chord ≈ 10 m².
FIN = dict(r_ref=1.05, r_tip=3.05, lead_ref=1.7, lead_tip=1.0, flap_ref=1.4, flap_tip=1.0, tc=0.12)
HINGES = (('rudder', -27.0, True), ('sternPlanes', -26.5, False))


def _taper(r, ref, tip):
    return min(ref, tip + (ref - tip) * (FIN['r_tip'] - r) / (FIN['r_tip'] - FIN['r_ref']))


def fin_lead(r):
    return _taper(r, FIN['lead_ref'], FIN['lead_tip'])


def fin_flap(r):
    return _taper(r, FIN['flap_ref'], FIN['flap_tip'])


def fin_half(r, y, hinge):
    """Half thickness of the whole foil (stabiliser and flap together) at y."""
    c = fin_lead(r) + fin_flap(r)
    x = min(1.0, max(0.0, (hinge + fin_lead(r) - y) / c))
    return FIN['tc'] * c * yt(x)


def _fin_rings(bm, hinge, vertical, sgn, y_of, w_of, M, inside):
    """Three outlines [LE, A1..AM, BM..B1] from the hull to the tip; y_of(j, r), w_of(j, r) give a station's place."""
    def root(j):
        r = 1.0
        for _ in range(12):
            r = max(0.08, hull_radius(y_of(j, r)) - inside)
        return r
    rings = []
    for level, tk in ((None, 1.0), (2.85, 1.0), (FIN['r_tip'], 0.4)):
        pts = []
        for j, w_sgn in [(0, 0)] + [(j, 1) for j in range(1, M + 1)] + [(j, -1) for j in range(M, 0, -1)]:
            r = root(j) if level is None else level
            w = w_sgn * max(0.012, w_of(j, r) * tk)
            y = y_of(j, r)
            pts.append(bm.verts.new((w, y, sgn * r) if vertical else (sgn * r, y, w)))
        rings.append(pts)
    n = len(rings[0])
    faces = []
    for i in range(len(rings) - 1):
        for k in range(n):
            k1 = (k + 1) % n
            faces.append(bm.faces.new((rings[i][k], rings[i][k1], rings[i + 1][k1], rings[i + 1][k])))
    return rings, faces


def add_stabilisers(bm, paint):
    M = 5
    fr = [1 - cos(pi / 2 * j / M) for j in range(M + 1)]  # close at the leading edge
    for _, hinge, vertical in HINGES:
        def y_of(j, r, hinge=hinge):
            # Ends half a nose radius ahead of the hinge: the flap's round nose turns inside it.
            end = hinge + 0.5 * fin_half(r, hinge, hinge)
            le = hinge + fin_lead(r)
            return le - fr[j] * (le - end)

        def w_of(j, r, hinge=hinge):
            return fin_half(r, y_of(j, r), hinge)
        for sgn in (1, -1):
            rings, faces = _fin_rings(bm, hinge, vertical, sgn, y_of, w_of, M, 0.15)
            faces += strip_cap(bm, rings[-1], M)
            for f in faces:
                paint[f] = P_HULL * 1.05


def build_fin(name, hinge, vertical):
    bm, paint = new_bm()
    M = 5
    ts = [None, None, 0.0, 0.3, 0.62, 1.0]  # stations abaft the hinge, as fractions of the flap's chord

    def y_of(j, r):
        h0 = fin_half(r, hinge, hinge)
        if j == 0:
            return hinge + h0           # the nose: a half circle about the hinge
        if j == 1:
            return hinge + h0 * cos(pi / 4)
        return hinge - ts[j] * fin_flap(r)

    def w_of(j, r):
        h0 = fin_half(r, hinge, hinge)
        if j == 1:
            return h0 * sin(pi / 4)
        return fin_half(r, y_of(j, r), hinge)
    for sgn in (1, -1):
        rings, _ = _fin_rings(bm, hinge, vertical, sgn, y_of, w_of, M, 0.12)
        strip_cap(bm, rings[0], M)
        strip_cap(bm, rings[-1], M)
    return finalize(name, bm, (0, hinge, 0), 'fins', paint)


# ---------------------------------------------------------------- propeller

def build_propeller():
    bm, paint = new_bm()
    PY, D, BLADES, PITCH = -29.5, 3.0, 7, 3.0
    n = 12
    prof = [(-29.15, 0.26), (-29.2, 0.30), (-29.85, 0.30), (-30.2, 0.22), (-30.45, 0.10)]
    rings = [[bm.verts.new((r * sin(2 * pi * k / n), y, r * cos(2 * pi * k / n))) for k in range(n)] for y, r in prof]
    for i in range(len(prof) - 1):
        for k in range(n):
            k1 = (k + 1) % n
            bm.faces.new((rings[i][k], rings[i][k1], rings[i + 1][k1], rings[i + 1][k]))
    bm.faces.new(rings[0])
    tip = bm.verts.new((0, -30.58, 0))
    for k in range(n):
        bm.faces.new((rings[-1][k], rings[-1][(k + 1) % n], tip))
    rs = [0.22, 0.5, 0.8, 1.1, 1.35, 1.47, D / 2]
    chords = [0.42, 0.62, 0.85, 0.92, 0.75, 0.45, 0.16]
    skews = [0, 2, 8, 17, 27, 33, 36]  # degrees, the tip trails
    hs = [0.05, 0.045, 0.035, 0.028, 0.02, 0.014, 0.01]
    for b in range(BLADES):
        th0 = 2 * pi * b / BLADES
        loops = []
        for r, c, sk, h in zip(rs, chords, skews, hs):
            phi = atan(PITCH / (2 * pi * r))
            pts = []
            for t, hh in ((-0.5 * c, 0), (-0.15 * c, h), (0.2 * c, 0.9 * h), (0.5 * c, 0), (0.2 * c, -0.9 * h), (-0.15 * c, -h)):
                s = t * cos(phi) - hh * sin(phi)
                a = t * sin(phi) + hh * cos(phi)
                th = th0 - radians(sk) + s / r
                pts.append(bm.verts.new((r * sin(th), PY + a, r * cos(th))))
            loops.append(pts)
        for i in range(len(loops) - 1):
            for k in range(6):
                k1 = (k + 1) % 6
                bm.faces.new((loops[i][k], loops[i][k1], loops[i + 1][k1], loops[i + 1][k]))
        bm.faces.new(loops[-1])
        bm.faces.new(loops[0][::-1])
    return finalize('propeller', bm, (0, PY, 0), 'propeller', paint, angle=40.0)


# ---------------------------------------------------------------- masts

FOOT = 7.7
GAP = 0.03  # the lowered heads sit this far below the top of the sail (no coplanar faces)


def build_masts():
    out = []
    # Periscope: base (8.6, 0, −7.7), extension 7.5, diameter 0.35.
    y, ext, r, hh = 8.6, 7.5, 0.175, 0.9
    bm, paint = new_bm()
    lathe_z(bm, 0, y, [(FOOT - ext, r), (FOOT - hh - GAP, r)], 10, cap_top=True, cap_bot=True)
    out.append(finalize('periscopeMast', bm, (0, y, FOOT), 'fins', paint))
    bm, paint = new_bm()
    z1 = FOOT - GAP
    faces, top = lathe_z(bm, 0, y, [(z1 - hh, r), (z1 - 0.8, 0.245), (z1 - 0.5, 0.245), (z1 - 0.2, 0.245),
                                    (z1 - 0.1, 0.22), (z1, 0.13)], 12, phase=-pi / 12)
    for k in (11, 0):
        paint[faces[(2, k)]] = 0.02  # the window faces forward
    out.append(finalize('periscopeHead', bm, (0, y, FOOT), 'sail', paint, base=P_SAIL))
    # Radar: base (7.5, 0, −7.7), extension 7.0, diameter 0.4.
    y, ext, r, hh = 7.5, 7.0, 0.2, 0.4
    bm, paint = new_bm()
    lathe_z(bm, 0, y, [(FOOT - ext, r), (FOOT - hh - GAP, r)], 10, cap_top=True, cap_bot=True)
    out.append(finalize('radarMast', bm, (0, y, FOOT), 'fins', paint))
    bm, paint = new_bm()
    lathe_z(bm, 0, y, [(z1 - hh, r), (z1 - 0.3, 0.13), (z1 - 0.17, 0.13)], 10)
    box(bm, -0.5, 0.5, y - 0.11, y + 0.11, z1 - 0.17, z1)
    out.append(finalize('radarHead', bm, (0, y, FOOT), 'sail', paint, base=P_SAIL))
    # Snorkel: base (6.4, 0, −7.7), extension 7.2, diameter 0.5.
    y, ext, r, hh = 6.4, 7.2, 0.25, 0.7
    bm, paint = new_bm()
    lathe_z(bm, 0, y, [(FOOT - ext, r), (FOOT - hh - GAP, r)], 10, cap_top=True, cap_bot=True)
    out.append(finalize('snorkelMast', bm, (0, y, FOOT), 'fins', paint))
    bm, paint = new_bm()
    faces, top = lathe_z(bm, 0, y, [(z1 - hh, r), (z1 - 0.56, 0.33), (z1 - 0.22, 0.33), (z1 - 0.08, 0.26), (z1, 0.12)], 12)
    for f in box(bm, -0.16, 0.16, y - 0.52, y - 0.2, z1 - 0.62, z1 - 0.26):  # head valve housing, aft
        paint[f] = 0.24
    out.append(finalize('snorkelHead', bm, (0, y, FOOT), 'sail', paint, base=P_SAIL))
    return out


# ---------------------------------------------------------------- checks and renders

def stats():
    out = {}
    total = 0
    for ob in bpy.data.collections[COLL].objects:
        me = ob.data
        tris = sum(len(p.vertices) - 2 for p in me.polygons)
        total += tris
        ws = [ob.matrix_world @ v.co for v in me.vertices]
        lo = [round(min(w[i] for w in ws), 3) for i in range(3)]
        hi = [round(max(w[i] for w in ws), 3) for i in range(3)]
        out[ob.name] = dict(tris=tris, origin=[round(c, 3) for c in ob.location], min=lo, max=hi,
                            size=[round(hi[i] - lo[i], 3) for i in range(3)],
                            scale=list(ob.scale), rot=[round(a, 4) for a in ob.rotation_euler],
                            mat=[m.name for m in me.materials])
    out['total_tris'] = total
    return out


VIEWS = {
    'sida': dict(ortho=66, loc=(90, 0, 2.3), res=(1800, 520)),
    'ovan': dict(ortho=66, loc=(0, 0, 90), res=(1800, 300), top=True),
    'snett': dict(lens=50, loc=(34, 70, 20), target=(0, 0, 0), res=(1600, 900)),
    'akter': dict(lens=60, loc=(12, -48, 7), target=(0, -24, 0.5), res=(1400, 900)),
    'torn': dict(lens=60, loc=(16, 24, 12), target=(0, 8, 6), res=(1400, 900)),
}


def render(outdir, tag, names):
    sc = bpy.context.scene
    cam = bpy.data.objects.get('Camera')
    if cam is None:
        cam = bpy.data.objects.new('Camera', bpy.data.cameras.new('Camera'))
        sc.collection.objects.link(cam)
    sc.camera = cam
    cam.rotation_mode = 'QUATERNION'
    cam.data.clip_end = 500
    os.makedirs(outdir, exist_ok=True)
    paths = []
    for nm in names:
        v = VIEWS[nm]
        cam.location = v['loc']
        if 'ortho' in v:
            cam.data.type = 'ORTHO'
            cam.data.ortho_scale = v['ortho']
        else:
            cam.data.type = 'PERSP'
            cam.data.lens = v['lens']
        if v.get('top'):
            from mathutils import Euler
            cam.rotation_quaternion = Euler((0, 0, radians(90))).to_quaternion()
        else:
            tgt = Vector(v.get('target', (0, v['loc'][1], v['loc'][2])))
            cam.rotation_quaternion = (tgt - Vector(v['loc'])).to_track_quat('-Z', 'Y')
        sc.render.resolution_x, sc.render.resolution_y = v['res']
        sc.render.resolution_percentage = 100
        sc.render.image_settings.file_format = 'PNG'
        p = os.path.join(outdir, f'{tag}_{nm}.png')
        sc.render.filepath = p
        bpy.ops.render.render(write_still=True)
        paths.append(p)
    return paths
