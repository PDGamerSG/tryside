"use client";
import { useFrame, useThree } from "@react-three/fiber";
import { N8AOPass } from "n8ao";
import { useEffect, useMemo } from "react";
import { HalfFloatType, WebGLRenderTarget } from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";

/**
 * Tone mapping for a picture that lies over the page. Along an outline the colour is already mixed with
 * nothing, so it has to be taken apart before it is brightened, or every figure gets a pale fringe.
 */
const Finish = {
  uniforms: { tDiffuse: { value: null }, exposure: { value: 1.04 } },
  vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float exposure; varying vec2 vUv;
    vec3 neutral(vec3 c) {
      const float start = 0.8 - 0.04, desaturate = 0.15;
      float x = min(c.r, min(c.g, c.b)), offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
      c -= offset;
      float peak = max(c.r, max(c.g, c.b));
      if (peak < start) return c;
      float d = 1.0 - start, now = 1.0 - d * d / (peak + d - start);
      c *= now / peak;
      return mix(c, vec3(now), 1.0 - 1.0 / (desaturate * (peak - now) + 1.0));
    }
    void main() {
      vec4 t = texture2D(tDiffuse, vUv);
      vec3 c = neutral(t.rgb / max(t.a, 1e-4) * exposure);
      c = mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
      gl_FragColor = vec4(c * t.a, t.a);
    }`,
};

/** Darkens the places light hardly reaches: under a collar, inside a cuff, where a lap meets a waistband. */
export default function Effects() {
  const { gl, scene, camera, size } = useThree();
  const { composer, shade } = useMemo(() => {
    const composer = new EffectComposer(gl, new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 }));
    const shade = new N8AOPass(scene, camera, 1, 1);
    Object.assign(shade.configuration, { aoRadius: 0.11, distanceFalloff: 0.6, intensity: 2.4, halfRes: true, gammaCorrection: false });
    shade.configuration.color.set("#0b1026");
    // The pass draws the scene itself, so smooth edges have to be asked for here.
    shade.beautyRenderTarget.samples = 4;
    shade.setQualityMode("Medium");
    composer.addPass(shade);
    composer.addPass(new ShaderPass(Finish));
    return { composer, shade };
  }, [gl, scene, camera]);
  useEffect(() => {
    composer.setPixelRatio(gl.getPixelRatio());
    composer.setSize(size.width, size.height);
  }, [composer, shade, gl, size]);
  useEffect(() => () => composer.dispose(), [composer]);
  // A priority above zero takes over drawing from the page's own loop.
  useFrame((_, dt) => composer.render(dt), 1);
  return null;
}
