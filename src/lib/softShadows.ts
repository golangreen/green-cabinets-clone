import * as THREE from "three";

/**
 * Does this phone draw three.js soft shadows right? Some graphics drivers (Apple's own iPhone simulator is one)
 * answer the shadow question with "always in the shade", and then every color comes out far too dark.
 * So we ask once: a white sheet in full light must come back white. If it does not, use THREE.BasicShadowMap.
 */
export function softShadowsWork(renderer: THREE.WebGLRenderer): boolean {
  const was = { on: renderer.shadowMap.enabled, type: renderer.shadowMap.type, target: renderer.getRenderTarget() };
  const scene = new THREE.Scene();
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshLambertMaterial({ color: 0xffffff }));
  sheet.receiveShadow = true;
  const light = new THREE.DirectionalLight(0xffffff, Math.PI);
  light.position.set(0, 0, 5);
  light.castShadow = true;
  light.shadow.mapSize.set(16, 16);
  scene.add(sheet, light);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 5;
  const out = new THREE.WebGLRenderTarget(2, 2);
  const px = new Uint8Array(4);
  try {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.setRenderTarget(out);
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(out, 0, 0, 1, 1, px);
    return px[0] > 128;
  } catch {
    return false;
  } finally {
    renderer.setRenderTarget(was.target);
    renderer.shadowMap.enabled = was.on;
    renderer.shadowMap.type = was.type;
    light.shadow.map?.dispose();
    light.dispose();
    out.dispose();
    sheet.geometry.dispose();
    (sheet.material as THREE.Material).dispose();
  }
}
