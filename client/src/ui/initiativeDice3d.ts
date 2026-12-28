import * as THREE from "three";

export type DieFiliation = "arcano" | "marcial" | "religioso" | "sombras" | "neutral";
export type DieOutcome = "idle" | "winner" | "loser";

export type DieSyncState = {
	roll: number;
	rolling: boolean;
	outcome: DieOutcome;
	filiation: DieFiliation;
};

type FiliationPalette = {
	crystal: number;
	backCrystal: number;
	emissive: number;
	core: number;
	edge: number;
	rimLight: number;
	glowCss: string;
};

const PALETTES: Record<DieFiliation, FiliationPalette> = {
	arcano: {
		crystal: 0x1d4ed8,
		backCrystal: 0x0d2266,
		emissive: 0x12308a,
		core: 0x60a5fa,
		edge: 0x93c5fd,
		rimLight: 0x60a5fa,
		glowCss: "rgba(59, 130, 246, 0.56)"
	},
	marcial: {
		crystal: 0xdc2626,
		backCrystal: 0x691012,
		emissive: 0x660e10,
		core: 0xfb7185,
		edge: 0xfca5a5,
		rimLight: 0xf97316,
		glowCss: "rgba(239, 68, 68, 0.56)"
	},
	religioso: {
		crystal: 0xd4a518,
		backCrystal: 0x694a06,
		emissive: 0x5c3e05,
		core: 0xfef08a,
		edge: 0xfde68a,
		rimLight: 0xfef08a,
		glowCss: "rgba(234, 179, 8, 0.56)"
	},
	sombras: {
		crystal: 0x6d28d9,
		backCrystal: 0x290c59,
		emissive: 0x34116e,
		core: 0xc084fc,
		edge: 0xd8b4fe,
		rimLight: 0xc084fc,
		glowCss: "rgba(147, 51, 234, 0.58)"
	},
	neutral: {
		crystal: 0xb8892e,
		backCrystal: 0x4d340b,
		emissive: 0x3b2607,
		core: 0xfde68a,
		edge: 0xfef3c7,
		rimLight: 0xfde68a,
		glowCss: "rgba(217, 169, 78, 0.48)"
	}
};

const THROW_MS = 1320;
const Z_REST = 0.85;
const SPIN_AXIS_A = new THREE.Vector3(0.68, 0.58, 0.45).normalize();
const SPIN_AXIS_B = new THREE.Vector3(-0.42, 0.81, 0.41).normalize();

type BuiltD20Geometry = {
	geometry: THREE.BufferGeometry;
	faceLocalTransposedByValue: Map<number, THREE.Matrix4>;
};

let cachedGeometry: BuiltD20Geometry | null = null;
let cachedNumberAtlas: THREE.CanvasTexture | null = null;
let cachedGlowTexture: THREE.CanvasTexture | null = null;
let cachedShadowTexture: THREE.CanvasTexture | null = null;
let webglFailed = false;

function getNumberAtlasTexture(maxAnisotropy = 4): THREE.CanvasTexture {
	if (cachedNumberAtlas) return cachedNumberAtlas;
	const cols = 4;
	const rows = 5;
	const cell = 256;
	const canvas = document.createElement("canvas");
	canvas.width = cols * cell;
	canvas.height = rows * cell;
	const ctx = canvas.getContext("2d");
	if (ctx) {
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		ctx.textAlign = "center";
		ctx.textBaseline = "middle";
		for (let val = 1; val <= 20; val += 1) {
			const idx = val - 1;
			const col = idx % cols;
			const row = Math.floor(idx / cols);
			const cx = (col + 0.5) * cell;
			const cy = (row + 0.5) * cell + 3;
			const isMax = val === 20;
			const fontSize = val >= 10 ? 50 : 56;

			ctx.save();
			ctx.font = `800 ${fontSize}px "Cinzel", Georgia, serif`;
			ctx.lineJoin = "round";
			ctx.miterLimit = 2;

			ctx.shadowColor = "rgba(0, 0, 0, 0.72)";
			ctx.shadowBlur = 6;
			ctx.shadowOffsetY = 2;
			ctx.strokeStyle = "rgba(10, 8, 16, 0.85)";
			ctx.lineWidth = 6;
			ctx.strokeText(String(val), cx, cy);

			ctx.shadowBlur = isMax ? 10 : 3;
			ctx.shadowColor = isMax ? "rgba(255, 226, 130, 0.85)" : "rgba(255, 244, 214, 0.35)";
			const grad = ctx.createLinearGradient(cx, cy - 26, cx, cy + 26);
			if (isMax) {
				grad.addColorStop(0, "#fffdf2");
				grad.addColorStop(0.5, "#fde68a");
				grad.addColorStop(1, "#eab308");
			} else {
				grad.addColorStop(0, "#ffffff");
				grad.addColorStop(0.65, "#f7eed7");
				grad.addColorStop(1, "#d9c394");
			}
			ctx.fillStyle = grad;
			ctx.fillText(String(val), cx, cy);

			if (val === 6 || val === 9) {
				const barW = 18;
				const barY = cy + 28;
				ctx.strokeStyle = "rgba(10, 8, 16, 0.85)";
				ctx.lineWidth = 5;
				ctx.beginPath();
				ctx.moveTo(cx - barW / 2, barY);
				ctx.lineTo(cx + barW / 2, barY);
				ctx.stroke();

				ctx.strokeStyle = "#f7eed7";
				ctx.lineWidth = 2.5;
				ctx.beginPath();
				ctx.moveTo(cx - barW / 2, barY);
				ctx.lineTo(cx + barW / 2, barY);
				ctx.stroke();
			}
			ctx.restore();
		}
	}
	const tex = new THREE.CanvasTexture(canvas);
	tex.colorSpace = THREE.SRGBColorSpace;
	tex.minFilter = THREE.LinearMipmapLinearFilter;
	tex.magFilter = THREE.LinearFilter;
	tex.anisotropy = maxAnisotropy;
	tex.needsUpdate = true;
	cachedNumberAtlas = tex;
	return tex;
}

function getInnerGlowTexture(): THREE.CanvasTexture {
	if (cachedGlowTexture) return cachedGlowTexture;
	const size = 128;
	const canvas = document.createElement("canvas");
	canvas.width = size;
	canvas.height = size;
	const ctx = canvas.getContext("2d");
	if (ctx) {
		const half = size / 2;
		const grad = ctx.createRadialGradient(half, half, 2, half, half, half);
		grad.addColorStop(0, "rgba(255, 255, 255, 1)");
		grad.addColorStop(0.32, "rgba(255, 255, 255, 0.65)");
		grad.addColorStop(0.7, "rgba(255, 255, 255, 0.14)");
		grad.addColorStop(1, "rgba(255, 255, 255, 0)");
		ctx.fillStyle = grad;
		ctx.fillRect(0, 0, size, size);
	}
	const tex = new THREE.CanvasTexture(canvas);
	tex.needsUpdate = true;
	cachedGlowTexture = tex;
	return tex;
}

function getDropShadowTexture(): THREE.CanvasTexture {
	if (cachedShadowTexture) return cachedShadowTexture;
	const size = 128;
	const canvas = document.createElement("canvas");
	canvas.width = size;
	canvas.height = size;
	const ctx = canvas.getContext("2d");
	if (ctx) {
		const half = size / 2;
		const grad = ctx.createRadialGradient(half, half, 4, half, half, half);
		grad.addColorStop(0, "rgba(0, 0, 0, 0.88)");
		grad.addColorStop(0.38, "rgba(0, 0, 0, 0.56)");
		grad.addColorStop(0.72, "rgba(0, 0, 0, 0.16)");
		grad.addColorStop(1, "rgba(0, 0, 0, 0)");
		ctx.fillStyle = grad;
		ctx.fillRect(0, 0, size, size);
	}
	const tex = new THREE.CanvasTexture(canvas);
	tex.needsUpdate = true;
	cachedShadowTexture = tex;
	return tex;
}

function buildD20Geometry(): BuiltD20Geometry {
	if (cachedGeometry) return cachedGeometry;
	const baseGeo = new THREE.IcosahedronGeometry(1.12, 0);
	const raw = baseGeo.index ? baseGeo.toNonIndexed() : baseGeo;
	const pos = raw.getAttribute("position");
	const faceCount = Math.floor(pos.count / 3);

	const normals: THREE.Vector3[] = [];
	const centroids: THREE.Vector3[] = [];
	const vertsPerFace: [THREE.Vector3, THREE.Vector3, THREE.Vector3][] = [];

	for (let f = 0; f < faceCount; f += 1) {
		const i0 = f * 3;
		const a = new THREE.Vector3(pos.getX(i0), pos.getY(i0), pos.getZ(i0));
		const b = new THREE.Vector3(pos.getX(i0 + 1), pos.getY(i0 + 1), pos.getZ(i0 + 1));
		const c = new THREE.Vector3(pos.getX(i0 + 2), pos.getY(i0 + 2), pos.getZ(i0 + 2));
		const centroid = new THREE.Vector3().copy(a).add(b).add(c).divideScalar(3);
		const normal = centroid.clone().normalize();
		vertsPerFace.push([a, b, c]);
		centroids.push(centroid);
		normals.push(normal);
	}

	// Pair opposite faces so opposite sides add up to 21 like a real tabletop D20.
	const valueByFace = new Array<number>(faceCount).fill(0);
	const paired = new Set<number>();
	let pairIndex = 0;
	for (let f = 0; f < faceCount; f += 1) {
		if (paired.has(f)) continue;
		let bestOpp = -1;
		let bestDot = 1;
		for (let other = f + 1; other < faceCount; other += 1) {
			if (paired.has(other)) continue;
			const d = normals[f].dot(normals[other]);
			if (d < bestDot) {
				bestDot = d;
				bestOpp = other;
			}
		}
		const lowVal = pairIndex + 1;
		const highVal = 21 - lowVal;
		paired.add(f);
		valueByFace[f] = highVal;
		if (bestOpp >= 0) {
			paired.add(bestOpp);
			valueByFace[bestOpp] = lowVal;
		}
		pairIndex += 1;
	}

	const uvs = new Float32Array(pos.count * 2);
	const faceLocalTransposedByValue = new Map<number, THREE.Matrix4>();
	const cols = 4;
	const rows = 5;

	for (let f = 0; f < faceCount; f += 1) {
		const val = valueByFace[f] || (f + 1);
		const [a, b, c] = vertsPerFace[f];
		const centroid = centroids[f];
		const normal = normals[f];

		let topVertex = a;
		if (b.y > topVertex.y) topVertex = b;
		if (c.y > topVertex.y) topVertex = c;

		const vAxis = new THREE.Vector3().subVectors(topVertex, centroid);
		const rMax = Math.max(0.0001, vAxis.length());
		vAxis.normalize();
		const uAxis = new THREE.Vector3().crossVectors(vAxis, normal).normalize();

		const idx = val - 1;
		const col = idx % cols;
		const row = Math.floor(idx / cols);
		const uCenter = (col + 0.5) / cols;
		const vCenter = 1 - (row + 0.5) / rows;
		const scaleU = 0.44 / cols;
		const scaleV = 0.44 / rows;

		const tri = [a, b, c];
		for (let k = 0; k < 3; k += 1) {
			const rel = new THREE.Vector3().subVectors(tri[k], centroid);
			const px = rel.dot(uAxis) / rMax;
			const py = rel.dot(vAxis) / rMax;
			const uvIdx = (f * 3 + k) * 2;
			uvs[uvIdx] = uCenter + px * scaleU;
			uvs[uvIdx + 1] = vCenter + py * scaleV;
		}

		const basisTransposed = new THREE.Matrix4().makeBasis(uAxis, vAxis, normal).transpose();
		faceLocalTransposedByValue.set(val, basisTransposed);
	}

	raw.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
	cachedGeometry = { geometry: raw, faceLocalTransposedByValue };
	return cachedGeometry;
}

function createStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
	const pmrem = new THREE.PMREMGenerator(renderer);
	const envScene = new THREE.Scene();

	const sky = new THREE.HemisphereLight(0xfff6dc, 0x0b1020, 2.4);
	envScene.add(sky);

	const topCard = new THREE.Mesh(
		new THREE.IcosahedronGeometry(6, 1),
		new THREE.MeshBasicMaterial({ color: 0x1a2238, side: THREE.BackSide })
	);
	envScene.add(topCard);

	const keyPanel = new THREE.Mesh(
		new THREE.IcosahedronGeometry(1.1, 1),
		new THREE.MeshBasicMaterial({ color: 0xfff7df })
	);
	keyPanel.position.set(2.8, 3.6, 3.2);
	envScene.add(keyPanel);

	const rimPanel = new THREE.Mesh(
		new THREE.IcosahedronGeometry(0.9, 1),
		new THREE.MeshBasicMaterial({ color: 0x9ec5ff })
	);
	rimPanel.position.set(-3.2, -1.6, 2.2);
	envScene.add(rimPanel);

	const target = pmrem.fromScene(envScene, 0.04);
	pmrem.dispose();
	return target.texture;
}

function easeOutCubic(t: number): number {
	const inv = 1 - Math.min(1, Math.max(0, t));
	return 1 - inv * inv * inv;
}

function easeOutQuart(t: number): number {
	const inv = 1 - Math.min(1, Math.max(0, t));
	return 1 - inv * inv * inv * inv;
}

function easeOutQuint(t: number): number {
	const inv = 1 - Math.min(1, Math.max(0, t));
	return 1 - inv * inv * inv * inv * inv;
}

// Drop -> 1st bounce -> 2nd bounce -> long rolling glide on the table surface (t = 0.64..1.00)
function computeThrowHeight(t: number): number {
	if (t < 0.24) {
		const u = t / 0.24;
		return Z_REST + (6.0 - Z_REST) * (1 - u * u);
	}
	if (t < 0.47) {
		const u = (t - 0.24) / 0.23;
		return Z_REST + 2.55 * 4 * u * (1 - u);
	}
	if (t < 0.64) {
		const u = (t - 0.47) / 0.17;
		return Z_REST + 0.92 * 4 * u * (1 - u);
	}
	return Z_REST;
}

class TabletopDieActor {
	private readonly sideSign: -1 | 1;
	readonly group: THREE.Group;
	readonly shadowMesh: THREE.Mesh;
	readonly causticMesh: THREE.Mesh;
	readonly rippleMesh: THREE.Mesh;
	readonly rimLight: THREE.PointLight;

	private readonly glowSprite: THREE.Sprite;
	private readonly frontMat: THREE.MeshPhysicalMaterial;
	private readonly backMat: THREE.MeshPhysicalMaterial;
	private readonly coreMat: THREE.MeshBasicMaterial;
	private readonly glowMat: THREE.SpriteMaterial;
	private readonly edgeMat: THREE.LineBasicMaterial;
	private readonly shadowMat: THREE.MeshBasicMaterial;
	private readonly causticMat: THREE.MeshBasicMaterial;
	private readonly rippleMat: THREE.MeshBasicMaterial;
	private readonly faceLocalTransposedByValue: Map<number, THREE.Matrix4>;

	private currentFiliation: DieFiliation = "neutral";
	private currentOutcome: DieOutcome = "idle";
	private mode: "hover" | "throwing" | "settled" = "hover";
	private targetRoll = 0;
	private throwStartAt = 0;
	private rippleStartAt = -1;
	private bounceStage = 0;
	private flightScale = 1;

	private readonly startPos = new THREE.Vector3();
	private readonly landPos = new THREE.Vector3();
	private readonly hoverPos = new THREE.Vector3();
	private readonly startQuat = new THREE.Quaternion();
	private readonly endQuat = new THREE.Quaternion();
	private readonly baseQuat = new THREE.Quaternion();
	private readonly tempQuat = new THREE.Quaternion();
	private readonly swayQuat = new THREE.Quaternion();

	constructor(
		sideSign: -1 | 1,
		scene: THREE.Scene,
		built: BuiltD20Geometry,
		atlas: THREE.CanvasTexture
	) {
		this.sideSign = sideSign;
		this.faceLocalTransposedByValue = built.faceLocalTransposedByValue;

		const palette = PALETTES.neutral;

		// Tabletop contact shadow + crystal caustic light pool + impact shockwave
		const planeGeo = new THREE.PlaneGeometry(3.15, 3.15);
		this.shadowMat = new THREE.MeshBasicMaterial({
			map: getDropShadowTexture(),
			transparent: true,
			opacity: 0.68,
			depthWrite: false
		});
		this.shadowMesh = new THREE.Mesh(planeGeo, this.shadowMat);
		this.shadowMesh.position.z = 0.01;
		this.shadowMesh.renderOrder = 1;
		scene.add(this.shadowMesh);

		this.causticMat = new THREE.MeshBasicMaterial({
			map: getInnerGlowTexture(),
			color: palette.core,
			transparent: true,
			opacity: 0.24,
			blending: THREE.AdditiveBlending,
			depthWrite: false
		});
		this.causticMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 2.3), this.causticMat);
		this.causticMesh.position.z = 0.012;
		this.causticMesh.renderOrder = 2;
		scene.add(this.causticMesh);

		this.rippleMat = new THREE.MeshBasicMaterial({
			color: palette.edge,
			transparent: true,
			opacity: 0,
			blending: THREE.AdditiveBlending,
			side: THREE.FrontSide,
			depthWrite: false
		});
		this.rippleMesh = new THREE.Mesh(new THREE.RingGeometry(0.52, 0.68, 40), this.rippleMat);
		this.rippleMesh.position.z = 0.016;
		this.rippleMesh.renderOrder = 2;
		this.rippleMesh.visible = false;
		scene.add(this.rippleMesh);

		// Inner luminous aura following the die center
		this.glowMat = new THREE.SpriteMaterial({
			map: getInnerGlowTexture(),
			color: palette.core,
			transparent: true,
			opacity: 0.68,
			blending: THREE.AdditiveBlending,
			depthWrite: false
		});
		this.glowSprite = new THREE.Sprite(this.glowMat);
		this.glowSprite.scale.set(1.75, 1.75, 1);
		this.glowSprite.renderOrder = 3;
		scene.add(this.glowSprite);

		this.group = new THREE.Group();
		scene.add(this.group);

		// 1. Inner faceted core
		const coreGeo = new THREE.IcosahedronGeometry(0.46, 0);
		this.coreMat = new THREE.MeshBasicMaterial({
			color: palette.core,
			transparent: true,
			opacity: 0.44
		});
		const coreMesh = new THREE.Mesh(coreGeo, this.coreMat);
		coreMesh.renderOrder = 4;
		this.group.add(coreMesh);

		// 2. Refracted rear crystal facets
		this.backMat = new THREE.MeshPhysicalMaterial({
			color: palette.backCrystal,
			emissive: palette.emissive,
			emissiveIntensity: 0.5,
			transparent: true,
			opacity: 0.44,
			roughness: 0.16,
			metalness: 0.04,
			envMapIntensity: 1.2,
			flatShading: true,
			side: THREE.BackSide,
			depthWrite: false
		});
		const backMesh = new THREE.Mesh(built.geometry, this.backMat);
		backMesh.renderOrder = 5;
		this.group.add(backMesh);

		// 3. Translucent front gemstone facets
		this.frontMat = new THREE.MeshPhysicalMaterial({
			color: palette.crystal,
			emissive: palette.emissive,
			emissiveIntensity: 0.28,
			transparent: true,
			opacity: 0.52,
			roughness: 0.07,
			metalness: 0.04,
			clearcoat: 1.0,
			clearcoatRoughness: 0.05,
			reflectivity: 1.0,
			ior: 1.56,
			envMapIntensity: 1.95,
			flatShading: true,
			side: THREE.FrontSide,
			depthWrite: true
		});
		const frontMesh = new THREE.Mesh(built.geometry, this.frontMat);
		frontMesh.renderOrder = 6;
		this.group.add(frontMesh);

		// 4. Subtle crystal bevel edges
		const edgesGeo = new THREE.EdgesGeometry(built.geometry, 12);
		this.edgeMat = new THREE.LineBasicMaterial({
			color: palette.edge,
			transparent: true,
			opacity: 0.28,
			depthWrite: false
		});
		const edgeLines = new THREE.LineSegments(edgesGeo, this.edgeMat);
		edgeLines.scale.set(1.003, 1.003, 1.003);
		edgeLines.renderOrder = 7;
		this.group.add(edgeLines);

		// 5. Engraved gilded numerals 1..20
		const numberMat = new THREE.MeshBasicMaterial({
			map: atlas,
			transparent: true,
			opacity: 0.98,
			side: THREE.FrontSide,
			depthWrite: false,
			polygonOffset: true,
			polygonOffsetFactor: -2
		});
		const numberMesh = new THREE.Mesh(built.geometry, numberMat);
		numberMesh.scale.set(1.006, 1.006, 1.006);
		numberMesh.renderOrder = 8;
		this.group.add(numberMesh);

		this.rimLight = new THREE.PointLight(palette.rimLight, 2.2, 9, 1.5);
		scene.add(this.rimLight);

		this.updateLayout(1.35);
		this.group.position.copy(this.hoverPos);
		this.applyPalette();
	}

	updateLayout(spreadX: number, flightScale = 1): void {
		this.flightScale = flightScale;
		this.hoverPos.set(this.sideSign * spreadX * 1.45, this.sideSign * 5.3 * flightScale, 2.05);
		this.startPos.set(this.sideSign * spreadX * (1.32 + 1.23 * flightScale), this.sideSign * 11.4 * flightScale, 6.0);
		this.landPos.set(this.sideSign * spreadX * 1.32, this.sideSign * 0.38, Z_REST);
	}

	computeFaceQuatAtLanding(val: number, camPos: THREE.Vector3, camUp: THREE.Vector3): THREE.Quaternion {
		const faceLocalT = this.faceLocalTransposedByValue.get(val) || this.faceLocalTransposedByValue.get(20);
		if (!faceLocalT) return new THREE.Quaternion();
		const toCam = new THREE.Vector3().subVectors(camPos, this.landPos).normalize();
		const dieRight = new THREE.Vector3().crossVectors(camUp, toCam).normalize();
		const dieUp = new THREE.Vector3().crossVectors(toCam, dieRight).normalize();
		const worldTarget = new THREE.Matrix4().makeBasis(dieRight, dieUp, toCam);
		const rotMatrix = worldTarget.multiply(faceLocalT);
		return new THREE.Quaternion().setFromRotationMatrix(rotMatrix);
	}

	private applyPalette(): void {
		const palette = PALETTES[this.currentFiliation] || PALETTES.neutral;
		this.frontMat.color.setHex(palette.crystal);
		this.backMat.color.setHex(palette.backCrystal);
		this.frontMat.emissive.setHex(palette.emissive);
		this.backMat.emissive.setHex(palette.emissive);
		this.coreMat.color.setHex(palette.core);
		this.glowMat.color.setHex(palette.core);
		this.causticMat.color.setHex(palette.core);
		this.rippleMat.color.setHex(palette.edge);
		this.edgeMat.color.setHex(palette.edge);
		this.rimLight.color.setHex(palette.rimLight);

		const revealedOutcome = this.mode === "settled" ? this.currentOutcome : "idle";
		if (revealedOutcome === "winner") {
			this.frontMat.emissiveIntensity = 0.44;
			this.frontMat.opacity = 0.56;
			this.glowMat.opacity = 0.92;
			this.causticMat.opacity = 0.46;
			this.edgeMat.opacity = 0.44;
			this.rimLight.intensity = 3.2;
		} else if (revealedOutcome === "loser") {
			this.frontMat.emissiveIntensity = 0.16;
			this.frontMat.opacity = 0.48;
			this.glowMat.opacity = 0.38;
			this.causticMat.opacity = 0.14;
			this.edgeMat.opacity = 0.2;
			this.rimLight.intensity = 1.4;
		} else {
			this.frontMat.emissiveIntensity = 0.28;
			this.frontMat.opacity = 0.52;
			this.glowMat.opacity = 0.68;
			this.causticMat.opacity = 0.26;
			this.edgeMat.opacity = 0.28;
			this.rimLight.intensity = 2.3;
		}
	}

	isSettled(): boolean {
		return this.targetRoll > 0 && this.mode === "settled";
	}

	sync(
		state: DieSyncState,
		el: HTMLElement | null,
		camPos: THREE.Vector3,
		camUp: THREE.Vector3
	): void {
		const paletteChanged = state.filiation !== this.currentFiliation || state.outcome !== this.currentOutcome;
		this.currentFiliation = state.filiation;
		this.currentOutcome = state.outcome;
		if (el) {
			el.dataset.filiation = state.filiation;
			el.style.setProperty("--die-filiation-glow", (PALETTES[state.filiation] || PALETTES.neutral).glowCss);
		}

		const clampedRoll = state.roll >= 1 && state.roll <= 20 ? Math.round(state.roll) : 0;
		if (clampedRoll > 0) {
			this.endQuat.copy(this.computeFaceQuatAtLanding(clampedRoll, camPos, camUp));
			if (this.targetRoll !== clampedRoll) {
				this.targetRoll = clampedRoll;
				const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
				if (reducedMotion) {
					this.group.position.copy(this.landPos);
					this.group.quaternion.copy(this.endQuat);
					this.group.scale.set(1, 1, 1);
					this.mode = "settled";
				} else {
					this.startQuat.copy(this.group.quaternion);
					this.throwStartAt = performance.now();
					this.bounceStage = 0;
					this.mode = "throwing";
				}
				this.applyPalette();
				return;
			}
		} else {
			if (this.targetRoll !== 0 || this.mode !== "hover") {
				this.targetRoll = 0;
				this.mode = "hover";
				this.rippleMesh.visible = false;
				this.group.scale.set(1, 1, 1);
				this.applyPalette();
				return;
			}
		}

		if (paletteChanged) this.applyPalette();
	}

	private triggerRipple(x: number, y: number, now: number): void {
		this.rippleMesh.position.set(x, y, 0.016);
		this.rippleMesh.scale.set(0.45, 0.45, 1);
		this.rippleMesh.visible = true;
		this.rippleStartAt = now;
	}

	tick(now: number, dt: number, camPos: THREE.Vector3, camUp: THREE.Vector3): boolean {
		let justSettled = false;
		const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

		if (this.mode === "hover") {
			const bob = reducedMotion ? 0 : Math.sin(now * 0.0032 + (this.sideSign > 0 ? 1.7 : 0)) * 0.1;
			this.group.position.set(this.hoverPos.x, this.hoverPos.y, this.hoverPos.z + bob);
			const speed = reducedMotion ? 0.35 : 1;
			const dq = this.tempQuat.setFromEuler(
				new THREE.Euler(dt * 1.15 * speed, dt * 1.65 * speed * this.sideSign, dt * 0.72 * speed)
			);
			this.group.quaternion.premultiply(dq);
		} else if (this.mode === "throwing") {
			const t = Math.min(1, (now - this.throwStartAt) / THROW_MS);
			const moveEase = easeOutQuart(t);
			const curveDeflect = Math.sin(t * Math.PI) * 0.52 * -this.sideSign;
			const x = this.startPos.x + (this.landPos.x - this.startPos.x) * moveEase + curveDeflect;
			const y = this.startPos.y + (this.landPos.y - this.startPos.y) * moveEase;
			const z = Z_REST + (computeThrowHeight(t) - Z_REST) * this.flightScale;
			this.group.position.set(x, y, z);

			if (t >= 0.24 && this.bounceStage < 1) {
				this.bounceStage = 1;
				this.triggerRipple(x, y, now);
			} else if (t >= 0.47 && this.bounceStage < 2) {
				this.bounceStage = 2;
				this.triggerRipple(x, y, now);
			}

			this.endQuat.copy(this.computeFaceQuatAtLanding(this.targetRoll, camPos, camUp));
			const rotEase = easeOutQuint(t);
			this.baseQuat.slerpQuaternions(this.startQuat, this.endQuat, rotEase);
			// ~3.8 full rotations across flight + 2 bounces + long table roll-out
			const remainingSpin = (1 - rotEase) * Math.PI * 7.6;
			const axis = t < 0.24 ? SPIN_AXIS_A : SPIN_AXIS_B;
			this.tempQuat.setFromAxisAngle(axis, remainingSpin * this.sideSign);
			this.group.quaternion.copy(this.baseQuat).premultiply(this.tempQuat);

			if (t >= 1) {
				this.group.position.copy(this.landPos);
				this.group.quaternion.copy(this.endQuat);
				this.mode = "settled";
				this.applyPalette();
				justSettled = true;
			}
		} else if (this.mode === "settled") {
			this.group.position.copy(this.landPos);
			this.endQuat.copy(this.computeFaceQuatAtLanding(this.targetRoll, camPos, camUp));
			if (!reducedMotion) {
				const swayX = Math.sin(now * 0.0021 + this.sideSign) * 0.022;
				const swayY = Math.cos(now * 0.0017 + this.sideSign) * 0.026;
				this.swayQuat.setFromEuler(new THREE.Euler(swayX, swayY, 0));
				this.group.quaternion.copy(this.endQuat).premultiply(this.swayQuat);
			} else {
				this.group.quaternion.copy(this.endQuat);
			}
			const winScale = this.currentOutcome === "winner" ? 1.08 : this.currentOutcome === "loser" ? 0.94 : 1;
			this.group.scale.set(winScale, winScale, winScale);
		}

		// Sync inner glow, contact shadow, caustic pool, rim light & shockwave ripple
		const gx = this.group.position.x;
		const gy = this.group.position.y;
		const gz = this.group.position.z;
		const heightAboveRest = Math.max(0, gz - Z_REST);

		this.glowSprite.position.set(gx, gy, gz);
		this.rimLight.position.set(gx - 1.2 * this.sideSign, gy - 1.1, gz + 1.8);

		const shadowSpread = 1.04 + heightAboveRest * 0.22;
		const shadowOffsetX = 0.34 + heightAboveRest * 0.24;
		const shadowOffsetY = -0.32 - heightAboveRest * 0.22;
		this.shadowMesh.position.set(gx + shadowOffsetX, gy + shadowOffsetY, 0.01);
		this.shadowMesh.scale.set(shadowSpread, shadowSpread * 0.88, 1);
		this.shadowMat.opacity = Math.max(0.16, 0.72 - heightAboveRest * 0.13);

		this.causticMesh.position.set(gx + shadowOffsetX * 0.75, gy + shadowOffsetY * 0.75, 0.012);
		const causticScale = 1.05 + heightAboveRest * 0.16;
		this.causticMesh.scale.set(causticScale, causticScale, 1);

		if (this.rippleMesh.visible && this.rippleStartAt > 0) {
			const rt = (now - this.rippleStartAt) / 420;
			if (rt >= 1) {
				this.rippleMesh.visible = false;
			} else {
				const rs = 0.65 + easeOutCubic(rt) * 1.65;
				this.rippleMesh.scale.set(rs, rs, 1);
				this.rippleMat.opacity = (1 - rt) * 0.48;
			}
		}

		return justSettled;
	}
}

class TabletopDiceStage {
	private readonly modal: HTMLElement;
	private readonly renderer: THREE.WebGLRenderer;
	private readonly scene: THREE.Scene;
	private readonly camera: THREE.PerspectiveCamera;
	private readonly camUp = new THREE.Vector3(0, 1, 0);
	private readonly youActor: TabletopDieActor;
	private readonly oppActor: TabletopDieActor;
	private lastFrameAt = 0;
	onSettleChange: (() => void) | null = null;

	constructor(modal: HTMLElement, onContextLost: () => void) {
		this.modal = modal;
		this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "high-performance" });
		this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
		this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
		this.renderer.toneMappingExposure = 1.18;

		const canvas = this.renderer.domElement;
		canvas.className = "initiativeTableCanvas";
		canvas.setAttribute("aria-hidden", "true");

		this.scene = new THREE.Scene();
		this.scene.environment = createStudioEnvironment(this.renderer);

		// Portrait framing pulls the camera back to about 49 units from the table.
		this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 70);
		this.camera.up.set(0, 0, 1);

		const ambient = new THREE.AmbientLight(0xffffff, 0.68);
		this.scene.add(ambient);

		const keyLight = new THREE.DirectionalLight(0xfff5dc, 2.3);
		keyLight.position.set(-3.2, 3.4, 9.5);
		this.scene.add(keyLight);

		const fillLight = new THREE.DirectionalLight(0xdbeafe, 0.95);
		fillLight.position.set(3.4, -3.2, 6.2);
		this.scene.add(fillLight);

		const built = buildD20Geometry();
		const atlas = getNumberAtlasTexture(this.renderer.capabilities.getMaxAnisotropy?.() || 4);
		this.youActor = new TabletopDieActor(-1, this.scene, built, atlas);
		this.oppActor = new TabletopDieActor(1, this.scene, built, atlas);

		this.resizeIfNeeded();
		canvas.addEventListener("webglcontextlost", () => {
			console.warn("Contexto WebGL dos dados de iniciativa perdido; usando dados SVG.");
			canvas.remove();
			modal.removeAttribute("data-table-3d");
			modal.querySelectorAll("[data-d20-3d]").forEach(el => el.removeAttribute("data-d20-3d"));
			onContextLost();
			this.onSettleChange?.();
		}, { once: true });
		modal.insertBefore(canvas, modal.firstChild);
		modal.setAttribute("data-table-3d", "ready");
	}

	private lastOffsetX = Number.NaN;
	private lastWidth = 0;
	private lastHeight = 0;

	private updateCameraForAspect(aspect: number, fullW: number, fullH: number, offsetX: number, compact: boolean): void {
		const pullBack = aspect < 0.88 ? Math.min(1.55, 0.88 / Math.max(0.44, aspect)) : 1;
		this.camera.position.set(0, -14.8 * pullBack, 27.6 * pullBack);
		this.camera.up.set(0, 0, 1);
		this.camera.lookAt(0, 0, 0);
		if (Math.abs(offsetX) > 1) {
			this.camera.setViewOffset(fullW, fullH, -offsetX, 0, fullW, fullH);
		} else {
			this.camera.clearViewOffset();
		}
		this.camera.updateProjectionMatrix();

		const forward = new THREE.Vector3(0, 0, 0).subVectors(new THREE.Vector3(0, 0, 0), this.camera.position).normalize();
		const right = new THREE.Vector3(1, 0, 0);
		this.camUp.crossVectors(right, forward).normalize();

		const spreadX = Math.min(2.35, Math.max(1.35, aspect * 1.65));
		const flightScale = compact ? 0.65 : 1;
		this.youActor.updateLayout(spreadX, flightScale);
		this.oppActor.updateLayout(spreadX, flightScale);
	}

	resizeIfNeeded(): void {
		const w = this.modal.clientWidth;
		const h = this.modal.clientHeight;
		if (!w || !h) return;
		const compact = w <= 980;
		const boardRect = compact ? null : document.getElementById("board")?.getBoundingClientRect();
		const offsetX = boardRect && boardRect.width > 180 ? Math.round(boardRect.left + boardRect.width / 2 - w / 2) : 0;
		if (w === this.lastWidth && h === this.lastHeight && offsetX === this.lastOffsetX) return;

		this.lastWidth = w;
		this.lastHeight = h;
		this.lastOffsetX = offsetX;
		this.modal.style.setProperty("--board-center-offset-x", `${offsetX}px`);
		this.camera.aspect = w / h;
		this.renderer.setSize(w, h, false);
		this.updateCameraForAspect(w / h, w, h, offsetX, compact);
	}

	sync(
		youEl: HTMLElement | null,
		youState: DieSyncState,
		oppEl: HTMLElement | null,
		oppState: DieSyncState
	): void {
		this.resizeIfNeeded();
		if (youEl) youEl.setAttribute("data-d20-3d", "ready");
		if (oppEl) oppEl.setAttribute("data-d20-3d", "ready");
		this.youActor.sync(youState, youEl, this.camera.position, this.camUp);
		this.oppActor.sync(oppState, oppEl, this.camera.position, this.camUp);
	}

	settledFlags(): { mySettled: boolean; oppSettled: boolean } {
		return {
			mySettled: this.youActor.isSettled(),
			oppSettled: this.oppActor.isSettled()
		};
	}

	tick(now: number): void {
		this.resizeIfNeeded();
		const dt = this.lastFrameAt > 0 ? Math.min(0.05, (now - this.lastFrameAt) / 1000) : 0.016;
		this.lastFrameAt = now;
		const s1 = this.youActor.tick(now, dt, this.camera.position, this.camUp);
		const s2 = this.oppActor.tick(now, dt, this.camera.position, this.camUp);
		this.renderer.render(this.scene, this.camera);
		if ((s1 || s2) && this.onSettleChange) {
			this.onSettleChange();
		}
	}
}

let activeStage: TabletopDiceStage | null = null;
let rafHandle = 0;
let running = false;

function stopDiceLoop(): void {
	running = false;
	if (rafHandle) window.cancelAnimationFrame(rafHandle);
	rafHandle = 0;
}

function runLoop(now: number): void {
	if (!running || !activeStage) {
		rafHandle = 0;
		return;
	}
	activeStage.tick(now);
	rafHandle = window.requestAnimationFrame(runLoop);
}

export function resolveDieFiliation(rawSource: string): DieFiliation {
	const normalized = String(rawSource || "")
		.toLowerCase()
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "");
	if (normalized.includes("arcan") || normalized.includes("valbrak")) return "arcano";
	if (normalized.includes("marcial") || normalized.includes("katsu")) return "marcial";
	if (normalized.includes("santa") || normalized.includes("relig") || normalized.includes("leafae")) return "religioso";
	if (normalized.includes("sombr") || normalized.includes("ademais") || normalized.includes("ranza")) return "sombras";
	return "neutral";
}

export function getInitiativeDiceSettledState(myRoll: number, oppRoll: number): { mySettled: boolean; oppSettled: boolean } {
	if (!activeStage || webglFailed) {
		return { mySettled: myRoll > 0, oppSettled: oppRoll > 0 };
	}
	return activeStage.settledFlags();
}

export function syncInitiativeDice3D(
	active: boolean,
	youEl: HTMLElement | null,
	youState: DieSyncState,
	oppEl: HTMLElement | null,
	oppState: DieSyncState,
	onSettleChange?: () => void
): void {
	if (!active) {
		stopDiceLoop();
		return;
	}
	if (webglFailed) return;
	const modal = (youEl?.closest("#initiativeModal") || document.getElementById("initiativeModal")) as HTMLElement | null;
	if (!modal) return;

	if (!activeStage) {
		try {
			activeStage = new TabletopDiceStage(modal, () => {
				webglFailed = true;
				stopDiceLoop();
			});
		} catch (error) {
			console.warn("Não foi possível iniciar os dados 3D; usando dados SVG.", error);
			webglFailed = true;
			return;
		}
	}
	activeStage.onSettleChange = onSettleChange || null;
	activeStage.sync(youEl, youState, oppEl, oppState);
	running = true;
	if (!rafHandle) {
		rafHandle = window.requestAnimationFrame(runLoop);
	}
}
