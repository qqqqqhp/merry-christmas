import { instancedBufferAttribute } from "three/tsl";
import * as THREE from "three/webgpu";

export interface InstancedSpriteObject extends THREE.Sprite {
  count: number;
}

export function instancedVec2(attr: THREE.InstancedBufferAttribute) {
  return instancedBufferAttribute<"vec2">(attr, "vec2");
}

export function instancedVec3(attr: THREE.InstancedBufferAttribute) {
  return instancedBufferAttribute<"vec3">(attr, "vec3");
}

export function instancedVec4(attr: THREE.InstancedBufferAttribute) {
  return instancedBufferAttribute<"vec4">(attr, "vec4");
}

export function instancedFloat(attr: THREE.InstancedBufferAttribute) {
  return instancedBufferAttribute<"float">(attr, "float");
}

/**
 * Creates a GPU-instanced Three.js Sprite backed by a SpriteNodeMaterial.
 * Required on WebGPU because Vulkan/Metal/DX12 lock point primitives to 1px.
 */
export function createInstancedSprite(
  material: THREE.SpriteNodeMaterial,
  count: number,
): InstancedSpriteObject {
  const sprite = new THREE.Sprite(material) as InstancedSpriteObject;
  sprite.count = count;
  sprite.frustumCulled = false;
  return sprite;
}

export function asWebGPURenderer(gl: unknown): THREE.WebGPURenderer {
  return gl as THREE.WebGPURenderer;
}

export function detectWebGPUBackend(gl: unknown): boolean {
  const candidate = gl as { backend?: { isWebGPUBackend?: boolean } } | null;
  return candidate?.backend?.isWebGPUBackend === true;
}
