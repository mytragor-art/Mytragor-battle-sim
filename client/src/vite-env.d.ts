/// <reference types="vite/client" />

interface ImportMetaEnv {
	readonly VITE_SUPABASE_URL?: string;
	readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
	readonly VITE_AUTH_REDIRECT_URL?: string;
	readonly VITE_SERVER_URL?: string;
	readonly VITE_INVENTORY_ENABLED?: string;
}

interface ImportMeta {
	readonly env: ImportMetaEnv;
}

declare module "three" {
	export const ACESFilmicToneMapping: number;
	export const FrontSide: number;
	export const BackSide: number;
	export const AdditiveBlending: number;
	export const LinearFilter: number;
	export const LinearMipmapLinearFilter: number;
	export const SRGBColorSpace: string;

	export class Color {
		constructor(color?: number | string);
		setHex(hex: number): this;
	}
	export class Vector3 {
		x: number;
		y: number;
		z: number;
		constructor(x?: number, y?: number, z?: number);
		set(x: number, y: number, z: number): this;
		copy(v: Vector3): this;
		add(v: Vector3): this;
		subVectors(a: Vector3, b: Vector3): this;
		crossVectors(a: Vector3, b: Vector3): this;
		multiplyScalar(s: number): this;
		divideScalar(s: number): this;
		dot(v: Vector3): number;
		length(): number;
		normalize(): this;
		clone(): Vector3;
	}
	export class Euler {
		constructor(x?: number, y?: number, z?: number, order?: string);
	}
	export class Matrix4 {
		constructor();
		makeBasis(xAxis: Vector3, yAxis: Vector3, zAxis: Vector3): this;
		multiply(m: Matrix4): this;
		transpose(): this;
		clone(): Matrix4;
	}
	export class Quaternion {
		x: number;
		y: number;
		z: number;
		w: number;
		constructor(x?: number, y?: number, z?: number, w?: number);
		copy(q: Quaternion): this;
		clone(): Quaternion;
		setFromRotationMatrix(m: Matrix4): this;
		setFromEuler(euler: Euler): this;
		setFromAxisAngle(axis: Vector3, angle: number): this;
		multiply(q: Quaternion): this;
		premultiply(q: Quaternion): this;
		slerpQuaternions(qa: Quaternion, qb: Quaternion, t: number): this;
	}
	export class Object3D {
		position: Vector3;
		up: Vector3;
		visible: boolean;
		rotation: { x: number; y: number; z: number };
		quaternion: Quaternion;
		scale: Vector3;
		renderOrder: number;
		add(...objects: Object3D[]): this;
		lookAt(x: number, y: number, z: number): void;
	}
	export class Group extends Object3D {}
	export class Scene extends Object3D {
		environment: Texture | null;
	}
	export class PerspectiveCamera extends Object3D {
		aspect: number;
		constructor(fov?: number, aspect?: number, near?: number, far?: number);
		setViewOffset(fullWidth: number, fullHeight: number, x: number, y: number, width: number, height: number): void;
		clearViewOffset(): void;
		updateProjectionMatrix(): void;
	}
	export class Float32BufferAttribute {
		constructor(array: number[] | Float32Array, itemSize: number);
	}
	export class BufferGeometry {
		index: unknown;
		getAttribute(name: string): { count: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number };
		setAttribute(name: string, attribute: Float32BufferAttribute): this;
		toNonIndexed(): BufferGeometry;
		dispose(): void;
	}
	export class IcosahedronGeometry extends BufferGeometry {
		constructor(radius?: number, detail?: number);
	}
	export class PlaneGeometry extends BufferGeometry {
		constructor(width?: number, height?: number);
	}
	export class RingGeometry extends BufferGeometry {
		constructor(innerRadius?: number, outerRadius?: number, thetaSegments?: number);
	}
	export class EdgesGeometry extends BufferGeometry {
		constructor(geometry: BufferGeometry, thresholdAngle?: number);
	}
	export class Texture {
		colorSpace: string;
		minFilter: number;
		magFilter: number;
		anisotropy: number;
		needsUpdate: boolean;
		dispose(): void;
	}
	export class CanvasTexture extends Texture {
		constructor(canvas: HTMLCanvasElement);
	}
	export class Material {
		opacity: number;
		transparent: boolean;
		dispose(): void;
	}
	export class MeshBasicMaterial extends Material {
		color: Color;
		constructor(params?: Record<string, unknown>);
	}
	export class MeshPhysicalMaterial extends Material {
		color: Color;
		emissive: Color;
		emissiveIntensity: number;
		envMapIntensity: number;
		constructor(params?: Record<string, unknown>);
	}
	export class LineBasicMaterial extends Material {
		color: Color;
		constructor(params?: Record<string, unknown>);
	}
	export class SpriteMaterial extends Material {
		color: Color;
		constructor(params?: Record<string, unknown>);
	}
	export class Mesh extends Object3D {
		material: Material;
		geometry: BufferGeometry;
		constructor(geometry?: BufferGeometry, material?: Material);
	}
	export class LineSegments extends Object3D {
		material: LineBasicMaterial;
		constructor(geometry?: BufferGeometry, material?: LineBasicMaterial);
	}
	export class Sprite extends Object3D {
		material: SpriteMaterial;
		constructor(material?: SpriteMaterial);
	}
	export class AmbientLight extends Object3D {
		intensity: number;
		constructor(color?: number, intensity?: number);
	}
	export class HemisphereLight extends Object3D {
		intensity: number;
		constructor(skyColor?: number, groundColor?: number, intensity?: number);
	}
	export class DirectionalLight extends Object3D {
		color: Color;
		intensity: number;
		constructor(color?: number, intensity?: number);
	}
	export class PointLight extends Object3D {
		color: Color;
		intensity: number;
		constructor(color?: number, intensity?: number, distance?: number, decay?: number);
	}
	export class PMREMGenerator {
		constructor(renderer: WebGLRenderer);
		fromScene(scene: Scene, sigma?: number): { texture: Texture; dispose(): void };
		dispose(): void;
	}
	export class WebGLRenderer {
		domElement: HTMLCanvasElement;
		toneMapping: number;
		toneMappingExposure: number;
		capabilities: { getMaxAnisotropy(): number };
		constructor(params?: Record<string, unknown>);
		setPixelRatio(value: number): void;
		setSize(width: number, height: number, updateStyle?: boolean): void;
		render(scene: Scene, camera: PerspectiveCamera): void;
		dispose(): void;
	}
}

