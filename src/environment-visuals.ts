import * as THREE from 'three';
import type { EnvironmentImpacts } from './environment-impacts.ts';
import type { TimeOfDay, Weather } from './driving-conditions.ts';

// A continuous value field for clouds and surface variation. No image downloads.
const noise = `
  float hash2(vec2 p) {
    vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float field(vec2 p) {
    vec2 i = floor(p), t = fract(p);
    t = t * t * (3.0 - 2.0 * t);
    return mix(mix(hash2(i), hash2(i + vec2(1,0)), t.x),
               mix(hash2(i + vec2(0,1)), hash2(i + vec2(1,1)), t.x), t.y);
  }`;

/** Center the sky on each camera so rear mirrors share the same horizon. */
export function createSky(scene: THREE.Scene) {
  const uniforms = {
    horizon: { value: new THREE.Color() }, zenith: { value: new THREE.Color() },
    cloud: { value: new THREE.Color() }, sun: { value: new THREE.Vector3() },
    sunlight: { value: new THREE.Color() }, cover: { value: 0 }, stars: { value: 0 },
  };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms,
    vertexShader: `
      varying vec3 direction;
      void main() {
        direction = position;
        gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww;
      }`,
    fragmentShader: `
      varying vec3 direction;
      uniform vec3 horizon, zenith, cloud, sun, sunlight;
      uniform float cover, stars;
      ${noise}
      void main() {
        vec3 d = normalize(direction);
        float h = max(0.0, d.y);
        vec3 color = mix(horizon, zenith, 1.0 - exp(-4.8*h));
        float facing = max(0.0, dot(d, sun));
        color += sunlight * (0.29*pow(facing, 12.0) + 1.2*pow(facing, 380.0) + 4.0*smoothstep(0.9998,0.99995,facing));
        vec2 p = d.xz * 2.3 / (h + 0.09);
        float n = 0.55*field(p) + 0.27*field(p*2.2) + 0.13*field(p*5.7) + 0.05*field(p*14.0);
        float amount = smoothstep(0.51-cover, 0.77-cover, n) * smoothstep(0.0,0.2,h);
        if (stars > 0.0) {
          vec2 cell = 250.0 * d.xz / (h + 0.35);
          color += stars * smoothstep(0.996,1.0,hash2(floor(cell))) * (1.0-smoothstep(0.02,0.19,length(fract(cell)-0.5))) * h;
        }
        color = mix(color, cloud * (0.62 + 0.55*n), amount);
        // Layers of distant wooded hills fade into the same haze as the road.
        vec2 bearing = normalize(d.xz + vec2(0.00001));
        float ridge = 0.028 + 0.064*field(bearing*4.0) + 0.011*field(bearing*43.0);
        float woods = 0.01 + 0.041*field(bearing*7.0) + 0.012*field(bearing*190.0);
        float haze = (1.0-cover*2.8) * smoothstep(0.0,0.029,h);
        color = mix(color,horizon*vec3(0.53,0.65,0.69),haze*(1.0-smoothstep(ridge-0.004,ridge,h)));
        color = mix(color,horizon*vec3(0.27,0.39,0.38),haze*(1.0-smoothstep(woods-0.002,woods,h)));
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  sky.frustumCulled = false;
  sky.renderOrder = 100;
  scene.add(sky);
  return (time: TimeOfDay, weather: Weather, sun: THREE.DirectionalLight) => {
    const rain = weather === 'rain', night = time === 'night', dusk = time === 'dusk';
    uniforms.horizon.value.copy(scene.fog!.color);
    uniforms.zenith.value.setHex(night ? 0x050a19 : dusk ? 0x343967 : 0x4386c7);
    uniforms.cloud.value.setHex(night ? 0x1c2538 : dusk ? 0xb49090 : 0xf7f8fa);
    uniforms.sun.value.copy(sun.position).sub(sun.target.position).normalize();
    uniforms.sunlight.value.copy(sun.color).multiplyScalar(rain ? 0 : night ? 0.05 : dusk ? 1.7 : 1);
    uniforms.stars.value = night && !rain ? 1 : 0;
    uniforms.cover.value = rain ? 0.26 : 0;
    if (rain) {
      uniforms.zenith.value.lerp(uniforms.horizon.value, 0.85);
      uniforms.cloud.value.lerp(uniforms.horizon.value, 0.72);
    }
  };
}

/** One bounded batch of short-lived fragments shared by all impacts and views. */
export function createImpactVisuals(scene: THREE.Scene) {
  const fragments = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1),
    new THREE.MeshStandardMaterial({ roughness: 0.85 }), 8 * 18);
  // Reserve instance colors before the first draw so an impact never switches
  // this batch from an uncolored to a colored shader.
  fragments.setColorAt(0, new THREE.Color());
  fragments.name = 'Roadside debris';
  fragments.count = 0;
  fragments.frustumCulled = false;
  scene.add(fragments);
  const pose = new THREE.Object3D(), color = new THREE.Color();
  return (impacts: EnvironmentImpacts) => {
    let count = 0;
    for (const { age, strength, point, normal, material, tree } of impacts.bursts) {
      const leaves = tree || material === 'hedge';
      for (let i = 0; i < 5 + 13 * strength; i++) {
        const a = i * 2.4, t = age - (i % 5) * 0.026;
        if (t < 0) continue;
        const life = (leaves ? 1.9 : 0.62) + (i % 4) * 0.12;
        if (t > life) continue;
        const radius = (0.6 + strength * 1.6) * (1 - Math.exp(-1.8 * t));
        const x = tree ? tree.x + Math.sin(a) * tree.size : point.x;
        const z = tree ? tree.z + Math.cos(a) * tree.size : point.z;
        const y = tree ? (3.6 + i % 3) * tree.size : point.y;
        const lift = (1 + strength * 2.5) * (0.6 + 0.12 * (i % 6));
        const height = tree ? y - t * (2.4 + 0.3 * (i % 4)) : y + t * (lift - 4.905 * t);
        const drift = leaves ? 0.25 * Math.sin(a + t * 6) : 0;
        pose.position.set(x + radius * (Math.sin(a) - normal.x) * 0.48 + drift, Math.max(0.1, height),
          z + radius * (Math.cos(a) - normal.z) * 0.48);
        pose.rotation.set(a + t * 8, t * 5, a - t * 9);
        const size = (leaves ? 0.095 : 0.047) * (0.5 + strength) * Math.min(1, (life - t) * 5);
        pose.scale.set(size, size * 0.29, size * 0.62);
        pose.updateMatrix();
        fragments.setMatrixAt(count, pose.matrix);
        color.setHex(leaves ? (i % 2 ? 0x829b44 : 0x406629) : material === 'metal' ? 0x9ca9af : 0xc6b39e);
        fragments.setColorAt(count++, color);
      }
    }
    fragments.count = count;
    if (count) { fragments.instanceMatrix.needsUpdate = true; fragments.instanceColor!.needsUpdate = true; }
  };
}

// Local UVs keep frames consistent across window sizes. World coordinates keep
// grass and shingle detail at the same scale across differently sized meshes.
const surfaces = {
  shade: `
    float radial = length(panel-0.5)*2.0;
    diffuseColor.a *= 1.0 - smoothstep(0.08,1.0,radial);`,
  concrete: `
    vec2 p = site.xz;
    float slab = hash2(floor(p * 0.5));
    float grit = field((p + vec2(site.y,-site.y)) * 28.0);
    float weathering = field(p * 1.9) * 0.12 + field(p * 0.41) * 0.12;
    diffuseColor.rgb *= 0.61 + slab*0.09 + grit*0.19 + weathering;`,
  asphalt: `
    vec2 p = site.xz;
    float wear = 0.67 + 0.24*field(p*0.47) + 0.18*field(p*2.7);
    float aggregate = field(p*16.0);
    diffuseColor.rgb *= wear + 0.19*(aggregate-0.5);
    float wet = 1.0-smoothstep(0.43,0.7,roughness);
    float sheen = smoothstep(0.36,0.71,field(p*0.81)+aggregate*0.08);
    roughnessFactor = mix(roughnessFactor,0.23,wet*sheen);
    diffuseColor.rgb *= 1.0-0.16*wet*sheen;`,
  grass: `
    float patches = field(site.xz * 0.16) + 0.52*field(site.xz * 1.85);
    float grain = field(site.xz * 19.0);
    diffuseColor.rgb *= mix(vec3(0.48,0.65,0.42), vec3(1.17,1.04,0.80), patches * 0.68);
    diffuseColor.rgb *= 0.69 + 0.26*grain + 0.035*sin(site.x*1.8 + site.z*0.28);`,
  leaves: `
    vec2 p = vec2(site.x + site.z*0.78, site.y + site.z*0.31);
    float flecks = field(p*11.0) + 0.6*field(vec2(site.z-site.y*0.47,site.x+site.y)*24.0);
    diffuseColor.rgb *= mix(vec3(0.42,0.56,0.41), vec3(1.47,1.39,1.05), smoothstep(0.4,1.25,flecks));
    diffuseColor.rgb *= 0.8 + 0.4*field(p*1.8);`,
  roof: `
    float row = site.y*6.0;
    float col = (site.x + site.z)*2.3 + mod(floor(row),2.0)*0.5;
    float tone = hash2(floor(vec2(col,row)));
    float edge = min(fract(row),fract(col)*2.0);
    float tile = (0.69 + tone*0.31) * (0.61 + 0.39*smoothstep(0.0,0.14,edge));
    diffuseColor.rgb *= mix(tile,0.81,smoothstep(0.18,0.65,fwidth(row)));`,
  walls: `
    float row = site.y * 4.0;
    float seam = smoothstep(0.0,0.17,fract(row));
    diffuseColor.rgb *= 0.76 + 0.22*mix(seam,0.9,smoothstep(0.12,0.45,fwidth(row)));
    diffuseColor.rgb *= 0.72 + 0.28*smoothstep(0.0,0.16,min(panel.y,1.0-panel.y));`,
  window: `
    vec2 edge = min(panel,1.0-panel);
    float curtain = smoothstep(0.30,0.36,abs(panel.x-0.5) + 0.1*(1.0-panel.y));
    float fold = 0.66 + 0.22*cos(panel.x*73.0);
    float frame = 1.0 - smoothstep(0.012,0.024,min(abs(panel.x-0.5),abs(panel.y-0.58)));
    frame = max(frame,1.0-smoothstep(0.01,0.033,min(edge.x,edge.y)));
    vec3 glass = mix(vec3(0.025,0.055,0.074),vec3(0.27,0.43,0.53),panel.y);
    glass = mix(glass,vec3(0.46,0.41,0.34)*fold,curtain);
    diffuseColor.rgb = mix(glass,vec3(0.83,0.8,0.73),frame);
    float lit = step(0.36,hash2(floor(center.xz*3.0 + 0.13) + floor(center.y + 0.13)));
    totalEmissiveRadiance += vec3(1.0,0.54,0.22)*interior*lit*(1.0-frame)*mix(0.7,fold,curtain);`,
  door: `
    vec2 p = abs(panel - 0.5);
    float inset = max(p.x*2.6,abs(fract(panel.y*2.0)-0.5)*2.65);
    diffuseColor.rgb *= 0.8 + 0.24*smoothstep(0.9,1.0,inset);
    if (inset < 0.95 && panel.y>0.5) diffuseColor.rgb = vec3(0.10,0.17,0.22);
    if (length((panel-vec2(0.9,0.43))*vec2(1,2)) < 0.042) diffuseColor.rgb=vec3(0.9,0.59,0.19);`,
};

export function surfaceDetail(material: THREE.MeshStandardMaterial, kind: keyof typeof surfaces, interior = { value: 0 }) {
  material.customProgramCacheKey = () => 'neighborhood-' + kind;
  material.onBeforeCompile = shader => {
    const varyings = 'varying vec3 site; varying vec3 center; varying vec2 panel;\n';
    shader.uniforms.interior = interior;
    shader.vertexShader = varyings + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      mat4 placement = modelMatrix;
      #ifdef USE_INSTANCING
        placement *= instanceMatrix;
      #endif
      site = (placement * vec4(position,1.0)).xyz;
      center = placement[3].xyz;
      panel = uv;
      ${kind === 'asphalt' ? 'vMapUv = site.xz * 0.5;' : ''}
    `);
    shader.fragmentShader = varyings + 'uniform float interior;\n' + noise + '\n' + shader.fragmentShader.replace(
      '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + surfaces[kind]);
  };
}
