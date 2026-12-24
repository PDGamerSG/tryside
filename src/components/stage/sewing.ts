/** Garments whose seams are drawn here. The others carry them in their pictures. 1 is a tee, 2 tailored trousers, 3 a dress. */
export const SEWN: Record<string, number> = { "tee-f": 1, "tee-m": 1, "trouser-m": 2, "dress-f": 3 };

/**
 * Seams and stitching, worked out from the distance to each edge instead of drawn in a picture, so
 * they stay sharp however close the camera comes. Returns light and shade to multiply the cloth by.
 */
export const sewing = /* glsl */ `
  float hash1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  /** A thin line where d is zero, with the raised edge of the upper layer beside it. */
  float seam(float d) {
    float w = max(fwidth(d), 1e-5);
    return 1.0 - 0.42 * (1.0 - smoothstep(0.0004, 0.0004 + 1.3 * w, abs(d))) + 0.1 * (1.0 - smoothstep(0.0006, 0.0016 + w, abs(d - 0.0014)));
  }
  float stitch(float d, float along) {
    float w = max(fwidth(d), 1e-5), dash = smoothstep(0.25, 0.4, abs(fract(along / 0.0034) - 0.5) * 2.0);
    return 1.0 - 0.24 * (1.0 - smoothstep(0.0003, 0.0003 + 1.3 * w, abs(d))) * mix(dash, 0.6, smoothstep(0.0006, 0.002, w));
  }
  /** Distance to the line through a and b, positive on its left. Far away beyond its ends. */
  float beside(vec2 p, vec2 a, vec2 b) {
    vec2 ab = b - a; float l = length(ab), t = dot(p - a, ab) / (l * l);
    return t < 0.0 || t > 1.0 ? 1.0 : (ab.x * (p.y - a.y) - ab.y * (p.x - a.x)) / l;
  }
  float sewn(vec3 p, vec2 cut, float facing) {
    float shade = 1.0;
    // Yarn is never quite even. This fades out before it could shimmer at a distance.
    vec2 yarn = vec2(atan(p.x, p.z) * 0.16 + p.x, p.y);
    float close = clamp(1.0 - fwidth(yarn.y) * 900.0, 0.0, 1.0);
    #if SEWN == 1
      float around = atan(p.x, p.z);
      if (cut.x < 0.019) shade *= mix(1.0, 0.9 + 0.1 * cos(around * 330.0), clamp(1.0 - fwidth(around) * 80.0, 0.0, 1.0));
      shade *= seam(cut.x - 0.019) * stitch(cut.x - 0.0225, around * 0.09);
      shade *= stitch(cut.y - 0.019, yarn.x) * stitch(cut.y - 0.0225, yarn.x);
      shade *= 1.0 + close * 0.07 * (hash1(floor(yarn * vec2(1100.0, 760.0))) - 0.5);
    #elif SEWN == 2
      vec2 f = vec2(abs(p.x), topEdge - p.y);
      shade *= seam(cut.x - 0.036);
      if (facing > 0.0) {
        if (f.y > 0.036 && f.y < 0.21 && abs(p.x) < 0.05) shade *= seam(p.x - 0.002);
        if (f.y > 0.036 && f.y < 0.19 && p.x > 0.0) shade *= stitch(p.x - 0.036 * sqrt(max(0.0, 1.0 - pow(max(0.0, f.y - 0.12) / 0.07, 2.0))), p.y);
        shade *= seam(beside(f, vec2(0.105, 0.037), vec2(0.152, 0.2)));
        if (cut.x > 0.08) shade *= 1.0 + 0.08 * (1.0 - smoothstep(0.0, 0.004, abs(f.x - 0.098 - 0.1 * max(0.0, f.y - 0.2) * 0.35)));
      } else {
        if (f.y > 0.036 && f.y < 0.24) shade *= seam(p.x);
        if (abs(f.x - 0.09) < 0.062) shade *= seam(f.y - 0.095) * seam(f.y - 0.105);
      }
      shade *= 1.0 + close * 0.13 * (hash1(floor(yarn * vec2(700.0, 520.0))) - 0.5);
    #elif SEWN == 3
      shade *= stitch(cut.x - 0.007, yarn.x) * stitch(cut.y - 0.009, yarn.x);
    #endif
    return shade;
  }`;
