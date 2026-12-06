import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { CoffeeVisualConfig } from '../data/coffeeData';

export interface SceneControlState {
  scrollProgress: number; // 0..1 overall
  sectionWeights: {
    hero: number;
    anatomy: number;
    types: number;
    taste: number;
  };
  visuals: CoffeeVisualConfig;
  manualPourActive: boolean;
  pourLevelOverride: number | null; // 0..1 during hero pour animation
}

const COFFEE_SURFACE_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  uniform float uTime;
  uniform float uPouring;
  uniform float uFoamHeight;

  void main() {
    vUv = uv;
    vec3 pos = position;

    // Distance from center (pour impact point slightly offset)
    vec2 centered = (uv - 0.5) * 2.0;
    float r = length(centered);

    // Subtle concentric ripples when pouring
    float ripple = sin(r * 24.0 - uTime * 9.5) * exp(-r * 2.6) * 0.018 * uPouring;
    // Gentle microfoam dome curvature
    float dome = (1.0 - r * r) * 0.045 * uFoamHeight;
    // Ambient slow thermal convection
    float wobble = sin(centered.x * 5.0 + uTime * 1.4) * cos(centered.y * 5.0 - uTime * 1.1) * 0.004;

    pos.z += ripple + dome + wobble;

    vec4 worldPos = modelMatrix * vec4(pos, 1.0);
    vWorldPos = worldPos.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const COFFEE_SURFACE_FRAG = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;

  uniform float uTime;
  uniform float uPouring;
  uniform float uSwirl;
  uniform float uFoamHeight;
  uniform vec3 uLiquidColor;
  uniform vec3 uCremaColor;

  // Compact 2D value noise + fbm for organic crema marbling
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.03;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    float angle = atan(p.y, p.x);
    // Gentle vortex twist from pour
    float twist = angle + (1.0 - r) * (2.6 * uSwirl) - uTime * (0.28 + 0.45 * uPouring);
    vec2 swirlUv = vec2(cos(twist), sin(twist)) * r;

    float n1 = fbm(swirlUv * 3.2 + vec2(uTime * 0.08, -uTime * 0.06));
    float n2 = fbm(swirlUv * 6.5 - n1 * 1.4 + vec2(uTime * 0.12));

    // Tiger-stripe / crema ring concentration toward center + rim meniscus
    float ring = smoothstep(0.15, 0.85, n2 * 0.85 + (1.0 - r) * 0.25);
    float edgeCrema = smoothstep(0.72, 0.99, r) * 0.45;
    float foamMix = clamp(ring * (0.55 + uFoamHeight * 0.55) + edgeCrema, 0.0, 1.0);

    // Impact foam bloom right where the stream hits
    float impact = exp(-r * 5.2) * uPouring;
    vec3 col = mix(uLiquidColor, uCremaColor, clamp(foamMix + impact * 0.6, 0.0, 1.0));

    // Subtle micro-bubble sparkle on crema
    float bubbles = smoothstep(0.78, 0.94, noise(swirlUv * 26.0 + uTime * 0.2));
    col = mix(col, uCremaColor * 1.12, bubbles * 0.22 * (0.3 + uFoamHeight));

    // Soft concentric highlight ripples from pour
    float rippleGlow = sin(r * 26.0 - uTime * 9.5) * exp(-r * 2.4) * uPouring;
    col += vec3(0.14, 0.09, 0.05) * max(rippleGlow, 0.0);

    // Fresnel glossy liquid sheen
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float fresnel = pow(1.0 - max(dot(normalize(vNormalW), viewDir), 0.0), 3.0);
    col += vec3(0.98, 0.92, 0.84) * fresnel * mix(0.32, 0.12, uFoamHeight);

    // Subtle inner rim ambient occlusion
    float rimShadow = smoothstep(0.84, 1.0, r);
    col *= 1.0 - rimShadow * 0.22;

    gl_FragColor = vec4(col, 1.0);
  }
`;

export class CoffeeScene {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private pmremGenerator: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget;

  private rootGroup = new THREE.Group();
  private cupGroup = new THREE.Group();
  private pourGroup = new THREE.Group();
  private beansGroup = new THREE.Group();
  private steamGroup = new THREE.Group();
  private iceGroup = new THREE.Group();

  private liquidBodyMesh!: THREE.Mesh;
  private liquidSurfaceMesh!: THREE.Mesh;
  private liquidSurfaceMat!: THREE.ShaderMaterial;
  private liquidBodyMat!: THREE.MeshPhysicalMaterial;
  private streamMesh!: THREE.Mesh;
  private streamMat!: THREE.MeshPhysicalMaterial;
  private dropletsMesh!: THREE.InstancedMesh;
  private dropletData: Array<{
    angle: number;
    speed: number;
    phase: number;
    radius: number;
    height: number;
  }> = [];

  private beanMeshes: Array<{
    mesh: THREE.Mesh;
    basePos: THREE.Vector3;
    speed: number;
    phase: number;
    rotSpeed: THREE.Vector3;
  }> = [];

  private steamSprites: Array<{
    sprite: THREE.Sprite;
    phase: number;
    speed: number;
    driftX: number;
    driftZ: number;
  }> = [];

  private iceCubes: Array<{
    mesh: THREE.Mesh;
    offset: THREE.Vector3;
    phase: number;
  }> = [];

  private currentFill = 0.18;
  private currentPour = 1.0;
  private currentLiquidColor = new THREE.Color('#1f0e06');
  private currentCremaColor = new THREE.Color('#c98a4b');
  private currentFoamHeight = 0.18;
  private currentSteam = 0.7;
  private currentSwirl = 0.85;
  private currentCupScale = new THREE.Vector3(1, 1, 1);

  private pointer = { x: 0, y: 0, targetX: 0, targetY: 0 };
  private clock = new THREE.Clock();
  private rafId: number | null = null;
  private disposed = false;

  private state: SceneControlState = {
    scrollProgress: 0,
    sectionWeights: { hero: 1, anatomy: 0, types: 0, taste: 0 },
    visuals: {
      liquidColor: '#1f0e06',
      cremaColor: '#c98a4b',
      foamHeight: 0.18,
      fillLevel: 0.68,
      steamAmount: 0.75,
      cupScale: [1, 1, 1],
      iced: false,
      swirlIntensity: 0.9,
    },
    manualPourActive: false,
    pourLevelOverride: null,
  };

  constructor(container: HTMLElement) {
    this.container = container;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      36,
      container.clientWidth / Math.max(container.clientHeight, 1),
      0.1,
      50
    );
    this.camera.position.set(0, 2.35, 6.2);

    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRT = this.pmremGenerator.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRT.texture;
    roomEnv.dispose();

    this.setupLights();
    this.buildCupAndSaucer();
    this.buildLiquid();
    this.buildPourSpoutAndStream();
    this.buildDroplets();
    this.buildCoffeeBeans();
    this.buildSteam();
    this.buildIceCubes();

    this.rootGroup.add(this.cupGroup);
    this.cupGroup.add(this.pourGroup);
    this.rootGroup.add(this.beansGroup);
    this.cupGroup.add(this.steamGroup);
    this.cupGroup.add(this.iceGroup);
    this.scene.add(this.rootGroup);

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('pointermove', this.handlePointerMove);

    this.animate();
  }

  private setupLights(): void {
    const hemi = new THREE.HemisphereLight('#fffaf2', '#3a2214', 0.85);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight('#fff3e2', 2.4);
    key.position.set(3.5, 5.5, 4.2);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 15;
    key.shadow.camera.left = -3;
    key.shadow.camera.right = 3;
    key.shadow.camera.top = 3;
    key.shadow.camera.bottom = -3;
    key.shadow.bias = -0.0005;
    this.scene.add(key);

    // Warm caramel rim light to make porcelain lip and pour stream glisten
    const rim = new THREE.DirectionalLight('#e39c54', 1.5);
    rim.position.set(-4.2, 3.2, -3.5);
    this.scene.add(rim);

    const fill = new THREE.PointLight('#faf2e6', 0.9, 12);
    fill.position.set(-2.8, 1.5, 3.6);
    this.scene.add(fill);
  }

  private buildCupAndSaucer(): void {
    const porcelainMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#fbf7f0'),
      roughness: 0.14,
      metalness: 0.0,
      clearcoat: 0.92,
      clearcoatRoughness: 0.08,
      reflectivity: 0.85,
    });

    const goldTrimMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#c89352'),
      roughness: 0.25,
      metalness: 0.85,
    });

    // Saucer lathe profile
    const saucerPoints: THREE.Vector2[] = [
      new THREE.Vector2(0.0, -0.82),
      new THREE.Vector2(0.58, -0.82),
      new THREE.Vector2(0.72, -0.79),
      new THREE.Vector2(1.18, -0.66),
      new THREE.Vector2(1.25, -0.62),
      new THREE.Vector2(1.22, -0.59),
      new THREE.Vector2(0.72, -0.72),
      new THREE.Vector2(0.54, -0.74),
      new THREE.Vector2(0.0, -0.74),
    ];
    const saucerGeo = new THREE.LatheGeometry(saucerPoints, 64);
    const saucerMesh = new THREE.Mesh(saucerGeo, porcelainMat);
    saucerMesh.receiveShadow = true;
    saucerMesh.castShadow = true;
    this.cupGroup.add(saucerMesh);

    // Cup outer + inner hollow wall profile (y from -0.74 to +0.58)
    const cupPoints: THREE.Vector2[] = [
      new THREE.Vector2(0.0, -0.73),
      new THREE.Vector2(0.46, -0.73),
      new THREE.Vector2(0.54, -0.66),
      new THREE.Vector2(0.74, -0.25),
      new THREE.Vector2(0.84, 0.28),
      new THREE.Vector2(0.87, 0.54),
      new THREE.Vector2(0.85, 0.58),
      new THREE.Vector2(0.80, 0.58),
      new THREE.Vector2(0.77, 0.52),
      new THREE.Vector2(0.74, 0.25),
      new THREE.Vector2(0.64, -0.24),
      new THREE.Vector2(0.44, -0.58),
      new THREE.Vector2(0.0, -0.60),
    ];
    const cupGeo = new THREE.LatheGeometry(cupPoints, 72);
    const cupMesh = new THREE.Mesh(cupGeo, porcelainMat);
    cupMesh.castShadow = true;
    cupMesh.receiveShadow = true;
    this.cupGroup.add(cupMesh);

    // Hairline espresso-gold rim accent
    const rimRingGeo = new THREE.TorusGeometry(0.835, 0.012, 16, 72);
    const rimRing = new THREE.Mesh(rimRingGeo, goldTrimMat);
    rimRing.rotation.x = Math.PI / 2;
    rimRing.position.y = 0.57;
    this.cupGroup.add(rimRing);

    // Sculpted C-ear handle
    const handleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.8, 0.34, 0),
      new THREE.Vector3(1.18, 0.36, 0),
      new THREE.Vector3(1.26, 0.05, 0),
      new THREE.Vector3(1.14, -0.24, 0),
      new THREE.Vector3(0.68, -0.32, 0),
    ]);
    const handleGeo = new THREE.TubeGeometry(handleCurve, 36, 0.065, 16, false);
    const handleMesh = new THREE.Mesh(handleGeo, porcelainMat);
    handleMesh.castShadow = true;
    this.cupGroup.add(handleMesh);

    // Subtle soft ground shadow disc
    const shadowGeo = new THREE.CircleGeometry(1.75, 48);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: '#1b0d06',
      transparent: true,
      opacity: 0.14,
    });
    const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = -0.83;
    this.cupGroup.add(shadowDisc);
  }

  private buildLiquid(): void {
    // Inner coffee volume cylinder (scaled vertically by fill level)
    const bodyGeo = new THREE.CylinderGeometry(0.75, 0.45, 1.0, 48, 1, false);
    bodyGeo.translate(0, 0.5, 0); // origin at bottom
    this.liquidBodyMat = new THREE.MeshPhysicalMaterial({
      color: this.currentLiquidColor,
      roughness: 0.12,
      metalness: 0.0,
      clearcoat: 0.7,
    });
    this.liquidBodyMesh = new THREE.Mesh(bodyGeo, this.liquidBodyMat);
    this.liquidBodyMesh.position.y = -0.58;
    this.cupGroup.add(this.liquidBodyMesh);

    // Animated GLSL coffee + crema swirl surface disc
    const surfGeo = new THREE.CircleGeometry(0.78, 64, 0, Math.PI * 2);
    // Subdivide radial rings via PlaneGeometry masked to circle for vertex ripple displacements
    surfGeo.dispose();
    const gridSurfGeo = new THREE.PlaneGeometry(1.6, 1.6, 48, 48);
    this.liquidSurfaceMat = new THREE.ShaderMaterial({
      vertexShader: COFFEE_SURFACE_VERT,
      fragmentShader: COFFEE_SURFACE_FRAG,
      transparent: true,
      uniforms: {
        uTime: { value: 0 },
        uPouring: { value: 1 },
        uSwirl: { value: 0.85 },
        uFoamHeight: { value: 0.18 },
        uLiquidColor: { value: this.currentLiquidColor.clone() },
        uCremaColor: { value: this.currentCremaColor.clone() },
      },
    });
    this.liquidSurfaceMesh = new THREE.Mesh(gridSurfGeo, this.liquidSurfaceMat);
    this.liquidSurfaceMesh.rotation.x = -Math.PI / 2;
    this.liquidSurfaceMesh.position.y = 0.2;
    this.cupGroup.add(this.liquidSurfaceMesh);
  }

  private buildPourSpoutAndStream(): void {
    // Minimal precision espresso spout floating cleanly at top-right of pourGroup
    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: '#201109',
      roughness: 0.28,
      metalness: 0.72,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#c99152',
      roughness: 0.24,
      metalness: 0.88,
    });

    const spoutAssembly = new THREE.Group();
    spoutAssembly.position.set(0.32, 2.08, 0.08);
    spoutAssembly.rotation.z = 0.28;

    const neckCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.55, 0.45, 0),
      new THREE.Vector3(0.18, 0.18, 0),
      new THREE.Vector3(-0.08, -0.05, 0),
      new THREE.Vector3(-0.18, -0.24, 0),
    ]);
    const neckGeo = new THREE.TubeGeometry(neckCurve, 28, 0.068, 16, false);
    const neckMesh = new THREE.Mesh(neckGeo, darkMetalMat);
    spoutAssembly.add(neckMesh);

    const collarGeo = new THREE.CylinderGeometry(0.105, 0.095, 0.12, 24);
    const collar = new THREE.Mesh(collarGeo, brassMat);
    collar.position.set(-0.14, -0.14, 0);
    collar.rotation.z = 0.48;
    spoutAssembly.add(collar);

    this.pourGroup.add(spoutAssembly);

    // Glossy parabolic coffee pour stream
    this.streamMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#2a1207'),
      emissive: new THREE.Color('#210c03'),
      emissiveIntensity: 0.35,
      roughness: 0.06,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.94,
    });

    const initialCurve = this.createPourCurve(0.2);
    const streamGeo = new THREE.TubeGeometry(initialCurve, 32, 0.036, 14, false);
    this.streamMesh = new THREE.Mesh(streamGeo, this.streamMat);
    this.pourGroup.add(this.streamMesh);
  }

  private createPourCurve(surfaceY: number, time = 0): THREE.CatmullRomCurve3 {
    const wobbleX = Math.sin(time * 9.0) * 0.008;
    const wobbleZ = Math.cos(time * 7.5) * 0.008;
    return new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.16, 1.84, 0.08),
      new THREE.Vector3(0.08 + wobbleX * 0.4, 1.38, 0.05 + wobbleZ * 0.4),
      new THREE.Vector3(0.02 + wobbleX * 0.8, 0.82, 0.02 + wobbleZ * 0.8),
      new THREE.Vector3(0.0 + wobbleX, Math.max(surfaceY - 0.03, -0.5), 0.0 + wobbleZ),
    ]);
  }

  private buildDroplets(): void {
    const dropGeo = new THREE.SphereGeometry(0.02, 8, 8);
    const dropMat = new THREE.MeshPhysicalMaterial({
      color: '#c98a4b',
      roughness: 0.1,
      clearcoat: 1.0,
    });
    const count = 24;
    this.dropletsMesh = new THREE.InstancedMesh(dropGeo, dropMat, count);
    for (let i = 0; i < count; i++) {
      this.dropletData.push({
        angle: (i / count) * Math.PI * 2 + Math.random() * 0.4,
        speed: 0.8 + Math.random() * 1.4,
        phase: Math.random(),
        radius: 0.05 + Math.random() * 0.28,
        height: 0.08 + Math.random() * 0.26,
      });
    }
    this.cupGroup.add(this.dropletsMesh);
  }

  private buildCoffeeBeans(): void {
    // Sculpted coffee bean with center crease
    const beanGeo = new THREE.SphereGeometry(0.16, 20, 16);
    const pos = beanGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      let y = pos.getY(i);
      const z = pos.getZ(i);

      // Elongate into oval bean and flatten underside
      const ny = y * 1.38;
      let nz = z * 0.72;
      if (nz > 0) {
        // Center crease along x=0
        const crease = Math.exp(-Math.pow(x * 16.0, 2)) * 0.055;
        nz -= crease;
      } else {
        nz *= 0.55;
      }
      y = ny;
      pos.setXYZ(i, x * 0.92, y, nz);
    }
    beanGeo.computeVertexNormals();

    const beanMat = new THREE.MeshStandardMaterial({
      color: '#2c150a',
      roughness: 0.34,
      metalness: 0.06,
    });

    const count = 16;
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(beanGeo, beanMat);
      const angle = (i / count) * Math.PI * 2;
      const radius = 1.9 + (i % 3) * 0.55;
      const basePos = new THREE.Vector3(
        Math.cos(angle) * radius,
        ((i % 5) - 2) * 0.48,
        Math.sin(angle) * radius - 0.6
      );
      mesh.position.copy(basePos);
      mesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
      const s = 0.75 + (i % 4) * 0.16;
      mesh.scale.setScalar(s);
      this.beansGroup.add(mesh);
      this.beanMeshes.push({
        mesh,
        basePos,
        speed: 0.25 + (i % 4) * 0.1,
        phase: i * 0.85,
        rotSpeed: new THREE.Vector3(
          0.35 + Math.random() * 0.3,
          0.4 + Math.random() * 0.4,
          0.25 + Math.random() * 0.2
        ),
      });
    }
  }

  private createSteamTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
    grad.addColorStop(0, 'rgba(255, 250, 242, 0.36)');
    grad.addColorStop(0.45, 'rgba(246, 234, 218, 0.14)');
    grad.addColorStop(1, 'rgba(246, 234, 218, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(canvas);
  }

  private buildSteam(): void {
    const tex = this.createSteamTexture();
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      this.steamGroup.add(sprite);
      this.steamSprites.push({
        sprite,
        phase: i / 10,
        speed: 0.16 + (i % 3) * 0.04,
        driftX: (Math.random() - 0.5) * 0.35,
        driftZ: (Math.random() - 0.5) * 0.35,
      });
    }
  }

  private buildIceCubes(): void {
    const iceGeo = new THREE.BoxGeometry(0.24, 0.22, 0.24, 2, 2, 2);
    const iceMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      roughness: 0.08,
      metalness: 0.0,
      transmission: 0.82,
      thickness: 0.35,
      ior: 1.31,
      transparent: true,
      opacity: 0.88,
    });

    const offsets = [
      new THREE.Vector3(-0.22, 0, 0.15),
      new THREE.Vector3(0.24, 0.02, 0.12),
      new THREE.Vector3(-0.08, -0.02, -0.24),
      new THREE.Vector3(0.18, 0.01, -0.18),
    ];

    offsets.forEach((offset, idx) => {
      const mesh = new THREE.Mesh(iceGeo, iceMat);
      mesh.rotation.set(idx * 0.5, idx * 0.9, idx * 0.3);
      mesh.visible = false;
      this.iceGroup.add(mesh);
      this.iceCubes.push({ mesh, offset, phase: idx * 1.4 });
    });
  }

  public setState(next: Partial<SceneControlState>): void {
    this.state = {
      ...this.state,
      ...next,
      sectionWeights: next.sectionWeights ?? this.state.sectionWeights,
      visuals: next.visuals ?? this.state.visuals,
    };
  }

  private handlePointerMove = (e: PointerEvent): void => {
    this.pointer.targetX = (e.clientX / window.innerWidth) * 2 - 1;
    this.pointer.targetY = -(e.clientY / window.innerHeight) * 2 + 1;
  };

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth;
    const h = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private animate = (): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.elapsedTime;
    const lerpRate = 1 - Math.exp(-5.5 * dt);

    this.pointer.x = THREE.MathUtils.lerp(this.pointer.x, this.pointer.targetX, lerpRate);
    this.pointer.y = THREE.MathUtils.lerp(this.pointer.y, this.pointer.targetY, lerpRate);

    const { sectionWeights, visuals, manualPourActive, pourLevelOverride } = this.state;

    // Target colors & fluid properties
    const targetLiquid = new THREE.Color(visuals.liquidColor);
    const targetCrema = new THREE.Color(visuals.cremaColor);
    this.currentLiquidColor.lerp(targetLiquid, lerpRate);
    this.currentCremaColor.lerp(targetCrema, lerpRate);
    this.currentFoamHeight = THREE.MathUtils.lerp(this.currentFoamHeight, visuals.foamHeight, lerpRate);
    this.currentSteam = THREE.MathUtils.lerp(this.currentSteam, visuals.steamAmount, lerpRate);
    this.currentSwirl = THREE.MathUtils.lerp(this.currentSwirl, visuals.swirlIntensity, lerpRate);

    const targetScale = new THREE.Vector3(...visuals.cupScale);
    this.currentCupScale.lerp(targetScale, lerpRate);

    // Pouring state: active during Hero intro/loop OR when user holds/clicks pour
    const heroCycle = (t % 7.5) / 7.5; // gentle repeating pour cycle if idle in hero
    const isHeroPourWindow = sectionWeights.hero > 0.35 && (heroCycle < 0.72 || manualPourActive);
    const targetPour = manualPourActive
      ? 1.0
      : sectionWeights.hero > 0.35
      ? isHeroPourWindow
        ? 1.0
        : 0.0
      : 0.0;
    this.currentPour = THREE.MathUtils.lerp(this.currentPour, targetPour, 1 - Math.exp(-6.5 * dt));

    // Fill level
    let targetFill = visuals.fillLevel;
    if (sectionWeights.hero > 0.4 && pourLevelOverride !== null) {
      targetFill = pourLevelOverride;
    } else if (sectionWeights.hero > 0.4 && !manualPourActive) {
      // Smoothly rises during the hero pour cycle from 0.25 -> 0.82
      const rise = Math.min(heroCycle / 0.7, 1.0);
      targetFill = 0.24 + rise * 0.58;
    } else if (manualPourActive) {
      targetFill = Math.min(this.currentFill + dt * 0.24, 0.9);
    }
    this.currentFill = THREE.MathUtils.lerp(this.currentFill, targetFill, 1 - Math.exp(-4.0 * dt));

    // Update liquid body height & radius taper to stay flush inside cup walls
    const cupInnerBottom = -0.57;
    const cupInnerHeight = 1.06;
    const liquidHeight = Math.max(0.08, this.currentFill * cupInnerHeight);
    const surfaceY = cupInnerBottom + liquidHeight;

    this.liquidBodyMesh.scale.set(
      0.58 + this.currentFill * 0.42,
      liquidHeight,
      0.58 + this.currentFill * 0.42
    );
    this.liquidBodyMat.color.copy(this.currentLiquidColor);

    const surfaceRadiusScale = 0.62 + this.currentFill * 0.39;
    this.liquidSurfaceMesh.position.y = surfaceY;
    this.liquidSurfaceMesh.scale.set(surfaceRadiusScale, surfaceRadiusScale, 1);

    this.liquidSurfaceMat.uniforms.uTime.value = t;
    this.liquidSurfaceMat.uniforms.uPouring.value = this.currentPour;
    this.liquidSurfaceMat.uniforms.uSwirl.value = this.currentSwirl;
    this.liquidSurfaceMat.uniforms.uFoamHeight.value = this.currentFoamHeight;
    this.liquidSurfaceMat.uniforms.uLiquidColor.value.copy(this.currentLiquidColor);
    this.liquidSurfaceMat.uniforms.uCremaColor.value.copy(this.currentCremaColor);

    // Update pour spout & stream
    const spoutYOffset = (1 - this.currentPour) * 1.15;
    this.pourGroup.position.y = spoutYOffset;
    this.pourGroup.visible = this.currentPour > 0.02;

    if (this.pourGroup.visible) {
      const curve = this.createPourCurve(surfaceY - spoutYOffset, t);
      const nextGeo = new THREE.TubeGeometry(curve, 24, 0.032 * (0.3 + 0.7 * this.currentPour), 12, false);
      this.streamMesh.geometry.dispose();
      this.streamMesh.geometry = nextGeo;
      this.streamMat.color.copy(this.currentLiquidColor).lerp(new THREE.Color('#3b1a09'), 0.45);
      this.streamMat.opacity = 0.92 * this.currentPour;
    }

    // Update splash droplets
    const dummy = new THREE.Object3D();
    this.dropletsMesh.visible = this.currentPour > 0.15;
    if (this.dropletsMesh.visible) {
      for (let i = 0; i < this.dropletData.length; i++) {
        const d = this.dropletData[i];
        const p = (t * d.speed + d.phase) % 1;
        const r = p * d.radius;
        const arcY = Math.sin(p * Math.PI) * d.height * this.currentPour;
        dummy.position.set(Math.cos(d.angle) * r, surfaceY + arcY, Math.sin(d.angle) * r);
        const s = (1 - p) * this.currentPour;
        dummy.scale.setScalar(Math.max(0.01, s));
        dummy.updateMatrix();
        this.dropletsMesh.setMatrixAt(i, dummy.matrix);
      }
      this.dropletsMesh.instanceMatrix.needsUpdate = true;
    }

    // Update ice cubes (for Chilled mode in What's Your Taste)
    const showIce = Boolean(visuals.iced);
    for (const cube of this.iceCubes) {
      cube.mesh.visible = showIce;
      if (showIce) {
        const bob = Math.sin(t * 2.1 + cube.phase) * 0.02;
        cube.mesh.position.set(cube.offset.x, surfaceY - 0.05 + cube.offset.y + bob, cube.offset.z);
        cube.mesh.rotation.x += dt * 0.15;
        cube.mesh.rotation.y += dt * 0.2;
      }
    }

    // Update rising steam wisps
    for (const s of this.steamSprites) {
      const prog = (t * s.speed + s.phase) % 1;
      s.sprite.position.set(
        Math.sin(t * 1.1 + s.phase * 6.0) * 0.14 + s.driftX * prog,
        surfaceY + 0.15 + prog * 1.25,
        Math.cos(t * 0.9 + s.phase * 5.0) * 0.14 + s.driftZ * prog
      );
      const scale = 0.45 + prog * 1.15;
      s.sprite.scale.set(scale, scale, 1);
      const alpha = Math.sin(prog * Math.PI) * 0.42 * this.currentSteam * (1 - (showIce ? 1 : 0));
      (s.sprite.material as THREE.SpriteMaterial).opacity = Math.max(0, alpha);
    }

    // Update floating coffee beans visibility & gentle orbit (most prominent in Anatomy / Origins)
    const beanVisibility = THREE.MathUtils.clamp(
      sectionWeights.anatomy * 1.0 + sectionWeights.types * 0.45 + sectionWeights.hero * 0.2,
      0.15,
      1.0
    );
    this.beansGroup.visible = true;
    for (const b of this.beanMeshes) {
      b.mesh.position.x = b.basePos.x + Math.sin(t * b.speed + b.phase) * 0.18;
      b.mesh.position.y = b.basePos.y + Math.cos(t * b.speed * 1.1 + b.phase) * 0.22;
      b.mesh.position.z = b.basePos.z + Math.sin(t * b.speed * 0.7 + b.phase) * 0.15;
      b.mesh.rotation.x += b.rotSpeed.x * dt;
      b.mesh.rotation.y += b.rotSpeed.y * dt;
      b.mesh.rotation.z += b.rotSpeed.z * dt;
      b.mesh.scale.setScalar((0.65 + (b.phase % 0.35)) * beanVisibility);
    }

    // Choreography: Cup & Camera positions across sections (responsive for mobile vs desktop)
    const isNarrow = this.container.clientWidth < 900;

    // Target Cup position
    const targetCupX = isNarrow
      ? 0
      : sectionWeights.hero * 1.05 +
        sectionWeights.anatomy * -1.05 +
        sectionWeights.types * 1.15 +
        sectionWeights.taste * -1.1;

    const targetCupY = isNarrow
      ? sectionWeights.hero * -0.45 +
        sectionWeights.anatomy * -0.55 +
        sectionWeights.types * -0.55 +
        sectionWeights.taste * -0.55
      : sectionWeights.hero * -0.25 +
        sectionWeights.anatomy * -0.1 +
        sectionWeights.types * -0.15 +
        sectionWeights.taste * -0.18;

    this.cupGroup.position.x = THREE.MathUtils.lerp(this.cupGroup.position.x, targetCupX, lerpRate);
    this.cupGroup.position.y = THREE.MathUtils.lerp(this.cupGroup.position.y, targetCupY, lerpRate);

    // Subtle rotation + mouse parallax
    const targetRotY =
      sectionWeights.hero * -0.35 +
      sectionWeights.anatomy * 0.55 +
      sectionWeights.types * -0.48 +
      sectionWeights.taste * 0.3 +
      this.pointer.x * 0.22 +
      Math.sin(t * 0.45) * 0.08;

    const targetRotX =
      sectionWeights.hero * 0.08 +
      sectionWeights.anatomy * 0.14 +
      sectionWeights.types * 0.26 +
      sectionWeights.taste * 0.22 +
      this.pointer.y * -0.08;

    this.cupGroup.rotation.y = THREE.MathUtils.lerp(this.cupGroup.rotation.y, targetRotY, lerpRate);
    this.cupGroup.rotation.x = THREE.MathUtils.lerp(this.cupGroup.rotation.x, targetRotX, lerpRate);
    this.cupGroup.scale.copy(this.currentCupScale);

    // Camera distance & height
    const targetCamY =
      sectionWeights.hero * 1.85 +
      sectionWeights.anatomy * 1.55 +
      sectionWeights.types * 2.55 +
      sectionWeights.taste * 2.45;
    const targetCamZ =
      (isNarrow ? 7.6 : 5.6) +
      sectionWeights.hero * 0.4 +
      sectionWeights.anatomy * 0.1 +
      sectionWeights.types * -0.4 +
      sectionWeights.taste * -0.25;

    this.camera.position.y = THREE.MathUtils.lerp(this.camera.position.y, targetCamY, lerpRate);
    this.camera.position.z = THREE.MathUtils.lerp(this.camera.position.z, targetCamZ, lerpRate);
    this.camera.lookAt(
      this.cupGroup.position.x * 0.35,
      this.cupGroup.position.y + 0.1,
      0
    );

    this.renderer.render(this.scene, this.camera);
  };

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('pointermove', this.handlePointerMove);
    this.envRT.dispose();
    this.pmremGenerator.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
