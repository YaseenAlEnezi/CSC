import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PMREMGenerator,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  PointLight,
  Raycaster,
  SRGBColorSpace,
  Scene,
  Shape,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three'

/**
 * The hub, three servers and their cables. The visitor plugs the loose one in, by dragging
 * `button` (which follows the plug) or by pressing it.
 *
 * Throws where WebGL is missing.
 *
 * @param {object} options
 * @param {HTMLCanvasElement} options.canvas
 * @param {HTMLElement} options.hero the canvas fills it
 * @param {HTMLElement} options.stage the part of the hero the scene is centred in
 * @param {HTMLButtonElement} options.button
 * @param {boolean} options.still draw only when something changes (reduced motion)
 * @param {(connected: boolean) => void} options.onConnected
 * @param {(x: number) => void} options.onCentre where the middle of the scene is, in pixels
 * @returns {{ layout: () => void, dispose: () => void }}
 */
export function createScene({ canvas, hero, stage, button, still, onConnected, onCentre }) {
  const R = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  const stop = new AbortController()
  let gone = false
  const on = (target, type, run) => target.addEventListener(type, run, { signal: stop.signal })
  const V = (x, y, z) => new Vector3(x, y, z),
    C = (h) => new Color(h)
  const INK = C('#0d0c15'),
    MINT = C('#7fe0bf')
  R.setClearColor(INK)
  R.autoClear = false
  R.toneMapping = ACESFilmicToneMapping
  R.toneMappingExposure = 1.15
  const scene = new Scene(),
    cam = new PerspectiveCamera(30, 1, 0.1, 200),
    root = new Group()
  scene.add(root)

  /* soft boxes that the glossy parts reflect */
  {
    const e = new Scene(),
      box = (c, i, x, y, z, w, h) => {
        const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: C(c).multiplyScalar(i), side: 2 }))
        m.position.set(x, y, z)
        m.lookAt(0, 0, 0)
        e.add(m)
      }
    e.background = C('#0b0914')
    box('#ffffff', 9, 0, 9, 3, 9, 3)
    box('#a99cff', 7, -9, 3, 3, 3, 9)
    box('#7fe0bf', 4, 9, 2, 2, 2.4, 8)
    box('#8f7ff0', 3, 0, 2, -9, 14, 5)
    box('#ffffff', 3, 4, 4, 9, 2, 5)
    const p = new PMREMGenerator(R)
    scene.environment = p.fromScene(e, 0.03).texture
    p.dispose()
  }
  const key = new DirectionalLight('#e9e4ff', 2.2)
  key.position.set(-4, 9, 7)
  scene.add(key)
  const hubLight = new PointLight('#a99cff', 60, 16, 2)
  hubLight.position.set(0, 4.6, 1.8)
  scene.add(hubLight)

  const std = (c, r, m, o) => new MeshStandardMaterial({ color: c, roughness: r, metalness: m, ...o })
  const mesh = (g, m, p, x = 0, y = 0, z = 0) => {
    const o = new Mesh(g, m)
    o.position.set(x, y, z)
    p.add(o)
    return o
  }
  const rbox = (w, h, d, r, b = 0.03) => {
    const s = new Shape(),
      x = w / 2 - b,
      y = h / 2 - b
    r = Math.max(0.01, r - b)
    s.moveTo(-x + r, -y)
    s.lineTo(x - r, -y)
    s.quadraticCurveTo(x, -y, x, -y + r)
    s.lineTo(x, y - r)
    s.quadraticCurveTo(x, y, x - r, y)
    s.lineTo(-x + r, y)
    s.quadraticCurveTo(-x, y, -x, y - r)
    s.lineTo(-x, -y + r)
    s.quadraticCurveTo(-x, -y, -x + r, -y)
    const g = new ExtrudeGeometry(s, {
      depth: d - 2 * b,
      bevelThickness: b,
      bevelSize: b,
      bevelSegments: 4,
      curveSegments: 8,
    })
    g.translate(0, 0, -d / 2 + b)
    return g
  }
  const glowTex = (() => {
    const c = document.createElement('canvas')
    c.width = c.height = 128
    const x = c.getContext('2d'),
      g = x.createRadialGradient(64, 64, 0, 64, 64, 64)
    g.addColorStop(0, 'rgba(255,255,255,1)')
    g.addColorStop(0.25, 'rgba(255,255,255,.42)')
    g.addColorStop(0.6, 'rgba(255,255,255,.09)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    x.fillStyle = g
    x.fillRect(0, 0, 128, 128)
    return new CanvasTexture(c)
  })()
  const glow = (p, c, s, o, x, y, z) => {
    const g = new Sprite(
      new SpriteMaterial({
        map: glowTex,
        color: c,
        transparent: true,
        opacity: o,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    )
    g.scale.setScalar(s)
    g.position.set(x, y, z)
    p.add(g)
    return g
  }

  /* the mark */
  const hub = new Group()
  root.add(hub)
  hub.position.y = 5.25
  const lavM = std('#a598ff', 0.2, 0.45, { emissive: '#6a5ad8', emissiveIntensity: 0.35 }),
    nodes = [V(0, 1.22, 0), V(-1.12, -0.76, 0), V(1.12, -0.76, 0)]
  mesh(new SphereGeometry(0.56, 48, 32), lavM, hub)
  const core = mesh(
    new SphereGeometry(0.26, 32, 24),
    std('#0d5f49', 0.25, 0.2, { emissive: MINT, emissiveIntensity: 0.9 }),
    hub,
    0,
    0,
    0.4,
  )
  for (const n of nodes) {
    const t = mesh(new TorusGeometry(0.35, 0.105, 20, 48), lavM, hub)
    t.position.copy(n)
    const l = n.length() - 0.36,
      r = mesh(new CylinderGeometry(0.1, 0.1, l, 20), lavM, hub)
    r.position.copy(n).setLength(l / 2)
    r.quaternion.setFromUnitVectors(V(0, 1, 0), n.clone().normalize())
  }
  const rings = [2.15, 2.6].map((r, i) =>
    mesh(
      new TorusGeometry(r, i ? 0.012 : 0.028, 12, 120),
      std('#8f7ff0', 0.3, 0.8, { emissive: '#8f7ff0', emissiveIntensity: i ? 0.35 : 0.6 }),
      hub,
      0,
      0,
      -0.5,
    ),
  )
  glow(root, '#7a68f0', 13, 0.55, 0, 5.2, -3)
  glow(hub, '#bab3ff', 4.6, 0.2, 0, 0, 0.1)

  /* servers */
  const G = {
    body: rbox(2.5, 1.62, 2.1, 0.17, 0.05),
    face: rbox(2.28, 1.4, 0.06, 0.1, 0.015),
    bay: rbox(0.3, 0.53, 0.07, 0.05, 0.015),
    grip: new BoxGeometry(0.15, 0.03, 0.03),
    led: new CylinderGeometry(0.024, 0.024, 0.03, 12).rotateX(Math.PI / 2),
    slit: new BoxGeometry(0.055, 0.012, 1),
    foot: new CylinderGeometry(0.12, 0.1, 0.1, 16),
    port: rbox(0.62, 0.16, 0.42, 0.07, 0.02),
    hole: rbox(0.4, 0.06, 0.22, 0.04, 0.01),
  }
  const bodyM = std('#3a3459', 0.32, 0.75),
    faceM = std('#120f1e', 0.35, 0.6),
    bayM = std('#2a2542', 0.4, 0.7),
    gripM = std('#8d84c9', 0.3, 0.8),
    holeM = std('#050409', 0.8, 0.1)
  function server(name, x, z, ry, cpu, mem, disk) {
    const g = new Group()
    g.position.set(x, 0.91, z)
    g.rotation.y = ry
    root.add(g)
    mesh(G.body, bodyM, g)
    mesh(G.face, faceM, g, 0, 0, 1.05)
    for (const a of [-1, 1]) for (const b of [-1, 1]) mesh(G.foot, faceM, g, a * 0.95, -0.86, b * 0.75)
    for (let i = 0; i < 13; i++) mesh(G.slit, holeM, g, -0.72 + i * 0.12, 0.81, -0.42)
    const leds = []
    for (let r = 0; r < 2; r++)
      for (let c = 0; c < 3; c++) {
        const X = -0.92 + c * 0.34,
          Y = 0.3 - r * 0.6
        mesh(G.bay, bayM, g, X, Y, 1.09)
        mesh(G.grip, gripM, g, X, Y - 0.17, 1.135)
        leds.push(mesh(G.led, std('#111', 0.4, 0, { emissive: '#3fd8a4', emissiveIntensity: 0 }), g, X, Y + 0.17, 1.13))
      }
    const c = document.createElement('canvas')
    c.width = 512
    c.height = 560
    const tex = new CanvasTexture(c)
    tex.colorSpace = SRGBColorSpace
    tex.anisotropy = 8
    mesh(new PlaneGeometry(1.06, 1.16), new MeshBasicMaterial({ map: tex, toneMapped: false }), g, 0.51, 0, 1.095)
    const portM = std('#29243f', 0.35, 0.5, { emissive: '#8f7ff0', emissiveIntensity: 0.35 })
    mesh(G.port, portM, g, 0, 0.88, 0.55)
    mesh(G.hole, holeM, g, 0, 0.95, 0.55)
    const pool = mesh(
      new PlaneGeometry(6.4, 5),
      new MeshBasicMaterial({
        map: glowTex,
        color: MINT,
        transparent: true,
        opacity: 0,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
      g,
      0,
      -0.9,
      0.9,
    )
    pool.rotation.x = -Math.PI / 2
    const halo = glow(g, MINT, 1.7, 0, 0, 1, 0.6)
    const s = {
      g,
      leds,
      portM,
      pool,
      halo,
      on: 0,
      want: 0,
      port: V(0, 0.96, 0.55),
      lcd() {
        const k = c.getContext('2d'),
          up = s.want
        k.fillStyle = up ? '#17142a' : '#0c0a14'
        k.fillRect(0, 0, 512, 560)
        k.textAlign = 'left'
        k.fillStyle = up ? '#f3f1fc' : '#6f6990'
        k.font = '500 74px "Readex Pro",sans-serif'
        k.fillText(name, 36, 98)
        k.beginPath()
        k.arc(452, 74, 17, 0, 7)
        k.fillStyle = up ? '#7fe0bf' : '#4a4468'
        k.fill()
        k.lineCap = 'round'
        k.lineWidth = 20
        ;[
          ['CPU', cpu],
          ['RAM', mem],
          ['Disk', disk],
        ].forEach(([n, v], i) => {
          const y = 206 + i * 124
          k.fillStyle = up ? '#b4adcf' : '#5a5478'
          k.font = '500 46px "IBM Plex Sans",sans-serif'
          k.fillText(n, 36, y)
          k.textAlign = 'right'
          k.fillStyle = up ? '#f3f1fc' : '#5a5478'
          k.fillText(up ? Math.round(v * s.fill) + '%' : '-', 476, y)
          k.textAlign = 'left'
          k.strokeStyle = '#2c2745'
          k.beginPath()
          k.moveTo(46, y + 38)
          k.lineTo(466, y + 38)
          k.stroke()
          if (up && s.fill > 0.02) {
            k.strokeStyle = v > 90 ? '#ff9ca8' : '#a99cff'
            k.beginPath()
            k.moveTo(46, y + 38)
            k.lineTo(46 + ((420 * v) / 100) * s.fill, y + 38)
            k.stroke()
          }
        })
        tex.needsUpdate = true
      },
      fill: 0,
    }
    return s
  }
  const narrow = innerWidth <= 900,
    gap = narrow ? 2.95 : 3.35
  const srv = [
    server('web-01', -gap, 0.2, 0.32, 34, 58, 60),
    server('api-01', 0, 0.9, 0, 52, 71, 47),
    server('db-01', gap, 0.2, -0.32, 21, 64, 93),
  ]

  /* cables: points that keep their distance, drawn as a tube */
  const N = 22,
    SEG = 60,
    RAD = 10
  class Cable {
    constructor(length) {
      this.l = length / (N - 1)
      this.p = Array.from({ length: N }, () => V(0, 0, 0))
      this.q = this.p.map((v) => v.clone())
      const g = (this.g = new BufferGeometry()),
        n = (SEG + 1) * (RAD + 1),
        ix = []
      this.pos = new Float32Array(n * 3)
      this.nor = new Float32Array(n * 3)
      const uv = new Float32Array(n * 2)
      for (let i = 0; i <= SEG; i++)
        for (let j = 0; j <= RAD; j++) {
          uv[(i * (RAD + 1) + j) * 2] = i / SEG
          if (i < SEG && j < RAD) {
            const a = i * (RAD + 1) + j,
              b = a + RAD + 1
            ix.push(a, b, a + 1, b, b + 1, a + 1)
          }
        }
      g.setAttribute('position', new BufferAttribute(this.pos, 3))
      g.setAttribute('normal', new BufferAttribute(this.nor, 3))
      g.setAttribute('uv', new BufferAttribute(uv, 2))
      g.setIndex(ix)
      this.u = { uT: { value: 0 }, uOn: { value: 0 } }
      const m = std('#241f3a', 0.38, 0.25)
      m.defines = { USE_UV: '' }
      m.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, this.u)
        s.fragmentShader =
          'uniform float uT,uOn;\n' +
          s.fragmentShader.replace(
            '#include <emissivemap_fragment>',
            `float a=fract(vUv.x*1.5-uT);float w=smoothstep(.8,.985,a)*(1.-smoothstep(.985,1.,a));
      totalEmissiveRadiance+=uOn*(vec3(.05,.42,.29)*.75+vec3(.55,1.,.82)*w*2.6)+(1.-uOn)*vec3(.09,.07,.2);`,
          )
      }
      this.m = new Mesh(g, m)
      this.m.frustumCulled = false
      root.add(this.m)
      this.curve = new CatmullRomCurve3(this.p)
    }
    set(a, b) {
      this.p.forEach((v, i) => {
        const t = i / (N - 1)
        v.lerpVectors(a, b, t)
        v.y -= Math.sin(t * Math.PI) * 0.5
        this.q[i].copy(v)
      })
    }
    sim(a, b) {
      const { p, q, l } = this
      for (let i = 1; i < N; i++) {
        const v = p[i],
          o = q[i],
          x = v.x,
          y = v.y,
          z = v.z
        v.x += (x - o.x) * 0.975
        v.y += (y - o.y) * 0.975 - 0.0042
        v.z += (z - o.z) * 0.975
        o.set(x, y, z)
        if (v.y < 0.1) v.y = 0.1
      }
      const d = V(0, 0, 0)
      for (let k = 0; k < 26; k++) {
        p[0].copy(a)
        if (b) p[N - 1].copy(b)
        for (let i = 0; i < N - 1; i++) {
          d.subVectors(p[i + 1], p[i])
          const e = d.length() || 1e-6,
            f = (e - l) / e,
            ia = i === 0 ? 0 : 1,
            ib = i === N - 2 ? (b ? 0 : 0.35) : 1
          if (ia + ib === 0) continue
          d.multiplyScalar(f / (ia + ib))
          p[i].addScaledVector(d, ia)
          p[i + 1].addScaledVector(d, -ib)
        }
      }
    }
    mesh() {
      const c = V(0, 0, 0),
        t = V(0, 0, 0),
        b = V(0, 0, 0),
        n = V(0, 0, 0),
        ref = V(0.12, 0, 1).normalize(),
        r = 0.07
      for (let i = 0; i <= SEG; i++) {
        this.curve.getPoint(i / SEG, c)
        this.curve.getTangent(i / SEG, t)
        n.crossVectors(t, ref).normalize()
        b.crossVectors(n, t)
        for (let j = 0; j <= RAD; j++) {
          const a = (j / RAD) * Math.PI * 2,
            x = Math.cos(a),
            y = Math.sin(a),
            k = (i * (RAD + 1) + j) * 3,
            X = n.x * x + b.x * y,
            Y = n.y * x + b.y * y,
            Z = n.z * x + b.z * y
          this.nor[k] = X
          this.nor[k + 1] = Y
          this.nor[k + 2] = Z
          this.pos[k] = c.x + X * r
          this.pos[k + 1] = c.y + Y * r
          this.pos[k + 2] = c.z + Z * r
        }
      }
      this.g.attributes.position.needsUpdate = this.g.attributes.normal.needsUpdate = true
    }
  }
  function plugMesh() {
    const g = new Group(),
      m = std('#cfc9ff', 0.22, 0.6, { emissive: '#8f7ff0', emissiveIntensity: 0.3 }),
      d = std('#171328', 0.4, 0.5)
    mesh(rbox(0.42, 0.4, 0.28, 0.08, 0.025), m, g, 0, 0.27, 0)
    mesh(new CylinderGeometry(0.075, 0.13, 0.24, 18), d, g, 0, 0.57, 0)
    mesh(rbox(0.3, 0.16, 0.16, 0.03, 0.01), std('#efe9d8', 0.25, 0.9), g, 0, 0.03, 0)
    root.add(g)
    return g
  }
  const from = [V(-1.12, 4.12, 0.06), V(0, 4.72, 0.2), V(1.12, 4.12, 0.06)]
  const TIP = 0.66 // from the plug's tip to where its cable starts
  const cables = [new Cable(narrow ? 3.05 : 3.3), new Cable(2.45), new Cable(narrow ? 3.05 : 3.3)],
    plugs = cables.map(plugMesh)
  const ports = () => srv.map((s) => s.g.localToWorld(s.port.clone()))
  let P,
    mode = 'hang',
    grab = V(0, 0, 0),
    at = V(0, 0, 0),
    T = 0,
    burst = 0
  const LOOSE = 2
  function start() {
    root.updateMatrixWorld(true)
    P = ports()
    ;[0, 1].forEach((i) => {
      srv[i].want = 1
      srv[i].on = 1
      srv[i].fill = 1
      cables[i].u.uOn.value = 1
      cables[i].set(from[i], P[i].clone().add(V(0, TIP, 0)))
    })
    cables[2].set(from[2], V(2.0, 2.7, 1.9))
    srv.forEach((s) => s.lcd())
    for (let i = 0; i < 260; i++) tick()
  }
  function connect(v) {
    srv[LOOSE].want = v ? 1 : 0
    if (v) burst = 1
    srv[LOOSE].lcd()
    onConnected(v)
  }
  /* rest: the loose plug waits in the air beside its server, swaying a little */
  const rest = () => V(gap * 0.5 + 0.15 + Math.sin(T * 0.9) * 0.07, 2.05 + Math.sin(T * 1.3) * 0.05, 2.0)
  function tick() {
    T += 1 / 60
    const bob = still ? 0 : Math.sin(T * 0.8) * 0.05
    hub.position.y = 5.25 + bob
    for (let i = 0; i < 3; i++) {
      const a = from[i].clone()
      a.y += bob
      let tip = P[i]
      if (i === LOOSE && mode !== 'on') {
        const goal =
          mode === 'drag'
            ? grab
            : mode === 'snap'
              ? Math.hypot(at.x - P[i].x, at.z - P[i].z) > 0.06
                ? P[i].clone().add(V(0, 0.55, 0))
                : P[i]
              : rest()
        at.lerp(goal, mode === 'drag' ? 0.5 : mode === 'snap' ? 0.16 : 0.07)
        const reach = cables[i].l * (N - 1) * 0.985,
          off = at
            .clone()
            .add(V(0, TIP, 0))
            .sub(a)
        if (off.length() > reach) {
          off.setLength(reach)
          at.copy(a)
            .add(off)
            .sub(V(0, TIP, 0))
        }
        if (mode === 'snap' && at.distanceTo(P[i]) < 0.02) {
          mode = 'on'
          connect(true)
        }
        tip = at
      }
      if (i === LOOSE && mode === 'on') at.copy(P[i])
      cables[i].sim(a, tip.clone().add(V(0, TIP, 0)))
      plugs[i].position.copy(tip)
      const s = srv[i],
        was = s.fill
      s.on += (s.want - s.on) * 0.07
      s.fill += (s.want - s.fill) * 0.05
      if (Math.abs(was - s.fill) > 0.004) s.lcd()
      cables[i].u.uOn.value = s.on
      cables[i].u.uT.value = still ? 0.3 : T * 0.42
      s.portM.emissive.copy(C('#8f7ff0')).lerp(MINT, s.on)
      s.portM.emissiveIntensity = 0.35 + s.on * 0.9 + (i === LOOSE && mode !== 'on' ? 0.8 + 0.6 * Math.sin(T * 4) : 0)
      s.pool.material.opacity = 0.2 * s.on + (i === LOOSE ? burst * 0.5 : 0)
      s.halo.material.opacity = 0.35 * s.on + (i === LOOSE ? burst * 0.6 : 0)
      s.leds.forEach((l, j) => {
        l.material.emissiveIntensity =
          s.on * (Math.sin(T * (3 + j * 1.7) + j * 9 + i * 4) > -0.35 || still ? 1.15 : 0.12)
      })
    }
    burst *= 0.95
    core.material.emissiveIntensity = 0.9 + burst * 4
    rings.forEach((r, i) => r.scale.setScalar(1 + burst * (0.06 + i * 0.1)))
    hubLight.intensity = 60 + burst * 120
  }

  /* glossy floor: the scene is drawn upside down first, then a dark sheet over it */
  const floor = new Mesh(
    new PlaneGeometry(120, 80),
    new MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.8, toneMapped: false }),
  )
  floor.rotation.x = -Math.PI / 2
  floor.visible = false
  scene.add(floor)
  const camAt = V(0, 3.55, 0),
    look = { x: 0, y: 0, tx: 0, ty: 0 }
  let W, H, dist
  function size() {
    const h = hero.getBoundingClientRect(),
      s = stage.getBoundingClientRect()
    W = h.width
    H = h.height
    if (!W) return
    R.setPixelRatio(Math.min(devicePixelRatio, W < 900 ? 1.75 : 2))
    R.setSize(W, H, false)
    const wide = W > 900,
      per = Math.max((narrow ? 9.4 : 11) / (s.width + (wide ? 40 : 36)), (wide ? 9 : 8.6) / s.height)
    dist = (per * H) / 2 / Math.tan((cam.fov * Math.PI) / 360)
    cam.aspect = W / H
    const cx = s.left - h.left + s.width / 2,
      cy = s.top - h.top + s.height / 2
    cam.setViewOffset(W, H, W / 2 - cx, H / 2 - cy, W, H)
    cam.updateProjectionMatrix()
    onCentre(cx)
  }
  function render() {
    look.x += (look.tx - look.x) * 0.05
    look.y += (look.ty - look.y) * 0.05
    const a = look.x * 0.22,
      e = 0.13 + look.y * 0.07
    cam.position.set(Math.sin(a) * Math.cos(e) * dist, camAt.y + Math.sin(e) * dist, Math.cos(a) * Math.cos(e) * dist)
    cam.lookAt(camAt)
    cam.updateMatrixWorld()
    cables.forEach((c) => c.mesh())
    R.clear()
    root.scale.y = -1
    R.render(scene, cam)
    R.clearDepth()
    root.visible = false
    floor.visible = true
    R.render(scene, cam)
    R.clearDepth()
    root.visible = true
    floor.visible = false
    root.scale.y = 1
    R.render(scene, cam)
    const v = at
      .clone()
      .add(V(0, 0.25, 0))
      .project(cam)
    button.style.transform = `translate(${((v.x + 1) * W) / 2}px,${((1 - v.y) * H) / 2}px)`
  }
  const ray = new Raycaster(),
    plane = new Plane(V(0, 0, 1), 0)
  function point(e) {
    const r = canvas.getBoundingClientRect()
    ray.setFromCamera(new Vector2(((e.clientX - r.left) / W) * 2 - 1, 1 - ((e.clientY - r.top) / H) * 2), cam)
    /* the plug moves on an upright sheet through its server's port */
    plane.constant = -P[LOOSE].z
    const o = V(0, 0, 0)
    return ray.ray.intersectPlane(plane, o) ? o.sub(V(0, 0.25, 0)) : at.clone()
  }
  let down = null,
    moved = false
  on(button, 'pointerdown', (e) => {
    down = [e.clientX, e.clientY]
    moved = false
    button.setPointerCapture(e.pointerId)
  })
  on(button, 'pointermove', (e) => {
    if (!down) return
    if (!moved && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 7) return
    if (!moved) {
      moved = true
      if (mode === 'on') connect(false)
      mode = 'drag'
    }
    grab.copy(point(e))
    grab.y = Math.max(0.2, grab.y)
    const p = P[LOOSE]
    if (Math.hypot(grab.x - p.x, grab.y - p.y) < 0.5) grab.lerp(p.clone().add(V(0, 0.12, 0)), 0.75)
    wake()
  })
  const drop = () => {
    if (!down) return
    down = null
    if (moved) {
      const p = P[LOOSE]
      mode = Math.hypot(at.x - p.x, at.y - p.y) < 1.15 ? 'snap' : 'hang'
    }
    wake()
  }
  on(button, 'pointerup', drop)
  on(button, 'pointercancel', drop)
  on(button, 'click', () => {
    if (moved) {
      moved = false
      return
    }
    if (mode === 'on') {
      connect(false)
      mode = 'hang'
    } else mode = 'snap'
    wake()
  })
  if (matchMedia('(hover:hover)').matches)
    on(hero, 'pointermove', (e) => {
      if (down) return
      look.tx = (e.clientX / W) * 2 - 1
      look.ty = (e.clientY / H) * 2 - 1
    })

  let shown = true,
    raf = 0,
    last = 0,
    acc = 0
  function frame(t) {
    raf = 0
    if (!shown) return
    acc = Math.min(acc + (t - last) / 1000, 0.05)
    last = t
    while (acc >= 1 / 60) {
      tick()
      acc -= 1 / 60
    }
    render()
    if (!still) raf = requestAnimationFrame(frame)
  }
  function wake() {
    if (gone) return
    if (still) {
      for (let i = 0; i < 200; i++) tick()
      render()
    } else if (!raf && shown) {
      last = performance.now()
      raf = requestAnimationFrame(frame)
    }
  }
  start()
  size()
  const sizes = new ResizeObserver(() => {
    size()
    render()
  })
  sizes.observe(hero)
  const views = new IntersectionObserver((x) => {
    shown = x.at(-1).isIntersecting
    if (shown) wake()
  })
  views.observe(hero)
  document.fonts?.ready.then(() => {
    if (gone) return
    srv.forEach((s) => s.lcd())
    if (still) render()
  })
  wake()
  return {
    layout() {
      size()
      render()
    },
    dispose() {
      gone = true
      shown = false
      stop.abort()
      sizes.disconnect()
      views.disconnect()
      cancelAnimationFrame(raf)
      scene.traverse((o) => {
        o.geometry?.dispose()
        if (o.material) {
          o.material.map?.dispose()
          o.material.dispose()
        }
      })
      scene.environment.dispose()
      R.dispose()
    },
  }
}
