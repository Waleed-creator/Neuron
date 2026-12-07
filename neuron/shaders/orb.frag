#version 460 core
#include <flutter/runtime_effect.glsl>

// NEURON's orb: liquid bands flow inside a glass sphere and a smoky aura ripples around it, in
// the theme's colours. The desktop draws this same file with WebGL (src/components/Orb.tsx
// turns it into WebGL 1). uv runs from -1 to 1 across the square and the sphere's radius is
// 0.62. uReach is how far out the aura may show: at 0.62 there is none, and the phone grows it
// to 1.4 as the orb appears; the desktop shows it whole.

uniform vec2 uSize;
uniform float uTime;
uniform float uReach;
// The sphere's colours from dark to bright, its lit rim and its highlight, then the aura's
// smoke and its bright wisps.
uniform vec3 uDeep;
uniform vec3 uMid;
uniform vec3 uLight;
uniform vec3 uWhite;
uniform vec3 uRim;
uniform vec3 uShine;
uniform vec3 uSmoke;
uniform vec3 uWisp;

out vec4 fragColor;

// A hash without sin(): sin() of large numbers differs between phones' GPUs.
vec2 hash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return -1.0 + 2.0 * fract((p3.xx + p3.yz) * p3.zy);
}

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(dot(hash2(i), f), dot(hash2(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0)), u.x),
             mix(dot(hash2(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0)), dot(hash2(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0)), u.x), u.y);
}

float fbm3(vec2 p) {
  float a = 0.5, s = 0.0;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 3; i++) { s += a * noise(p); p = m * p; a *= 0.5; }
  return s;
}

float fbm5(vec2 p) {
  float a = 0.5, s = 0.0;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 5; i++) { s += a * noise(p); p = m * p; a *= 0.5; }
  return s;
}

void main() {
  vec2 fc = FlutterFragCoord().xy;
  fc.y = uSize.y - fc.y;  // y up, so the light falls from the top left
  vec2 uv = (fc - 0.5 * uSize) / (0.5 * min(uSize.x, uSize.y));
  float t = uTime, R = 0.62, r = length(uv);
  vec3 col = vec3(0.0);
  float alpha = 0.0;

  // The aura: smoke rippling around the sphere.
  float d = (r - R) / R;
  if (d > -0.02) {
    float n = fbm5(uv * 2.6 + vec2(t * 0.22, -t * 0.17)) + 0.5 * fbm5(uv * 5.0 - vec2(t * 0.4, t * 0.3));
    float wisps = smoothstep(-0.20, 0.50, n);
    float shell = smoothstep(0.0, 0.06, d) * smoothstep(0.45, 0.10, d);
    float a = clamp(shell * (0.15 + 1.05 * wisps), 0.0, 1.0) + exp(-max(d, 0.0) * 18.0) * 0.30;
    a = clamp(a, 0.0, 1.0) * smoothstep(uReach, uReach - 0.04, r);
    vec3 c = mix(uSmoke, uWisp, smoothstep(0.45, 0.95, n) * 0.9);
    col = c * a;
    alpha = a;
  }

  // The sphere: agate-like bands that drift and turn slowly.
  if (r < R + 0.01) {
    vec2 q = uv / R;
    float z = sqrt(1.0 - min(dot(q, q), 1.0));
    vec2 sp = q / (0.55 + 0.45 * z);
    float ang = t * 0.05;
    vec2 p = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * sp * 1.15;
    vec2 w = vec2(fbm3(p * 0.9 + vec2(0.0, t * 0.09)), fbm3(p * 0.9 + vec2(4.1, 1.7) - t * 0.08));
    float field = p.y * 0.9 + p.x * 0.35 + 1.7 * fbm3(p * 0.7 + 1.6 * w + vec2(t * 0.03, 0.0));
    float tone = clamp(0.55 + 1.3 * fbm3(p * 0.8 + 2.0 * w + 3.3), 0.0, 1.0);
    vec3 c = mix(uDeep, uMid, smoothstep(0.10, 0.55, tone));
    c = mix(c, uLight, smoothstep(0.55, 0.90, tone) * 0.85);
    float g = abs(fract(field * 4.2) - 0.5);
    float mask = smoothstep(-0.10, 0.25, fbm3(p * 0.55 - w * 1.3 + 7.0));
    float lines = smoothstep(0.21, 0.13, g) * mask;
    float broad = smoothstep(0.43, 0.475, abs(fract(field * 1.1 + 0.2) - 0.5));
    c = mix(c, uWhite, clamp(lines + broad, 0.0, 1.0));
    float shimmer = smoothstep(0.03, 0.0, abs(noise(p * 3.5 + vec2(t * 0.2, -t * 0.15)))) * 0.18;
    c = mix(c, uWhite, shimmer);
    c *= 0.55 + 0.45 * z;
    c += uRim * pow(1.0 - z, 3.0) * 0.45;
    vec2 hl = q - vec2(-0.40, 0.45);
    c += uShine * exp(-dot(hl, hl) * 14.0) * 0.22;
    float edge = smoothstep(R + 0.004, R - 0.004, r);
    col = mix(col, c, edge);
    alpha = mix(alpha, 1.0, edge);
  }

  fragColor = vec4(col, alpha);
}
