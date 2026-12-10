"use client";

import { useEffect, useRef, useCallback } from "react";

/**
 * ThreeStage — exact port of the Three.js scene from the reference desktop HTML files.
 * Loads Three.js from CDN (r128) and creates the animated particle network.
 * Exposes a pulse() trigger for keystroke/selection feedback.
 */
export interface ThreeStageProps {
  /** When > 0, the network pulses brighter / faster (decays automatically). */
  pulse?: number;
  /** Optional pulse trigger callback exposed to parent. */
  onPulseReady?: (pulse: (value: number) => void) => void;
  /** Optional CSS class name for the canvas element. */
  className?: string;
}

export default function ThreeStage({ pulse = 0, onPulseReady, className }: ThreeStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef(0);
  const pulseDecayRef = useRef(0);
  const pulseFnRef = useRef<(value: number) => void>(() => {});

  const setPulse = useCallback((value: number) => {
    pulseDecayRef.current = value;
  }, []);

  useEffect(() => {
    pulseFnRef.current = setPulse;
    if (onPulseReady) onPulseReady(setPulse);
  }, [onPulseReady, setPulse]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const loadThree = () => {
      // @ts-expect-error - Three.js loaded globally from CDN script tag
      const THREE = (window as unknown as { THREE?: typeof import("three") }).THREE;
      if (!THREE) return;

      const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
      renderer.setSize(canvas.clientWidth, canvas.clientHeight);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setClearColor(0x07060a, 0);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(55, canvas.clientWidth / canvas.clientHeight, 0.1, 100);
      camera.position.set(0, 0, 4.5);

      const ambient = new THREE.AmbientLight(0xffffff, 0.5);
      scene.add(ambient);
      const pLight = new THREE.PointLight(0xff2d8a, 2, 10);
      pLight.position.set(1, 1, 2);
      scene.add(pLight);

      const nodeCount = 42;
      const nodes: Array<{ x: number; y: number; z: number; vx: number; vy: number; vz: number; ox: number; oy: number; oz: number }> = [];
      const geometry = new THREE.BufferGeometry();
      const positions = new Float32Array(nodeCount * 3);
      const colors = new Float32Array(nodeCount * 3);

      for (let i = 0; i < nodeCount; i++) {
        const phi = Math.acos(-1 + (2 * i) / nodeCount);
        const theta = Math.sqrt(nodeCount * Math.PI) * phi;
        const r = 2.2;
        const x = r * Math.sin(phi) * Math.cos(theta);
        const y = r * Math.sin(phi) * Math.sin(theta);
        const z = r * Math.cos(phi);
        positions.set([x, y, z], i * 3);
        const c = new THREE.Color(0xff2d8a).lerp(new THREE.Color(0xff6fb0), i / nodeCount);
        colors.set([c.r, c.g, c.b], i * 3);
        nodes.push({ x, y, z, vx: 0, vy: 0, vz: 0, ox: x, oy: y, oz: z });
      }
      geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));

      const pointMat = new THREE.PointsMaterial({ size: 0.07, vertexColors: true, transparent: true, opacity: 0.9 });
      const points = new THREE.Points(geometry, pointMat);
      scene.add(points);

      const edgeMaterial = new THREE.LineBasicMaterial({ color: 0xff2d8a, transparent: true, opacity: 0.18 });
      const edgeGeo = new THREE.BufferGeometry();
      const edgePos: number[] = [];
      const edgeColors: number[] = [];
      for (let i = 0; i < nodeCount; i++) {
        for (let j = i + 1; j < nodeCount; j++) {
          const dx = nodes[i].x - nodes[j].x;
          const dy = nodes[i].y - nodes[j].y;
          const dz = nodes[i].z - nodes[j].z;
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (d < 2.1) {
            edgePos.push(nodes[i].x, nodes[i].y, nodes[i].z, nodes[j].x, nodes[j].y, nodes[j].z);
            edgeColors.push(1, 0.18, 0.54, 1, 0.18, 0.54);
          }
        }
      }
      edgeGeo.setAttribute("position", new THREE.Float32BufferAttribute(edgePos, 3));
      edgeGeo.setAttribute("color", new THREE.Float32BufferAttribute(edgeColors, 3));
      const edgesMesh = new THREE.LineSegments(edgeGeo, edgeMaterial);
      scene.add(edgesMesh);

      const mouse = new THREE.Vector2();
      const raycaster = new THREE.Raycaster();
      const mouseTarget = new THREE.Vector3(0, 0, 0);

      let p = 0;

      const handleMouseMove = (e: MouseEvent) => {
        const rect = canvas.getBoundingClientRect();
        const mx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const my = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        mouse.set(mx, my);
      };
      canvas.addEventListener("mousemove", handleMouseMove);

      function updateNetwork(time: number) {
        for (let i = 0; i < nodeCount; i++) {
          const n = nodes[i];
          n.x = n.ox + Math.sin(time * 0.0015 + i) * 0.15 * (1 + p);
          n.y = n.oy + Math.cos(time * 0.0012 + i * 1.3) * 0.12 * (1 + p);
          n.z = n.oz + Math.sin(time * 0.0018 + i * 0.7) * 0.1 * (1 + p);
          positions[i * 3] = n.x;
          positions[i * 3 + 1] = n.y;
          positions[i * 3 + 2] = n.z;
        }
        geometry.attributes.position.needsUpdate = true;

        raycaster.setFromCamera(mouse, camera);
        const dir = raycaster.ray.direction.clone();
        const target = new THREE.Vector3().addVectors(camera.position, dir.multiplyScalar(3.5));
        mouseTarget.lerp(target, 0.05);

        for (let i = 0; i < nodeCount; i++) {
          const n = nodes[i];
          const dx = mouseTarget.x - n.x;
          const dy = mouseTarget.y - n.y;
          const dz = mouseTarget.z - n.z;
          const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
          const force = Math.max(0, (1.2 - dist) * 0.002);
          n.vx += dx * force;
          n.vy += dy * force;
          n.vz += dz * force;
          n.x += n.vx;
          n.y += n.vy;
          n.z += n.vz;
          n.vx *= 0.92;
          n.vy *= 0.92;
          n.vz *= 0.92;
          positions[i * 3] = n.x;
          positions[i * 3 + 1] = n.y;
          positions[i * 3 + 2] = n.z;
        }
        geometry.attributes.position.needsUpdate = true;

        const opacity = 0.14 + Math.sin(time * 0.002) * 0.06 + p * 0.1;
        edgeMaterial.opacity = Math.min(0.35, opacity);
        pointMat.opacity = 0.8 + Math.sin(time * 0.0015) * 0.1 + p * 0.2;

        camera.position.x = Math.sin(time * 0.0004) * 0.6;
        camera.position.y = Math.cos(time * 0.0005) * 0.4;
        camera.lookAt(0, 0, 0);

        renderer.render(scene, camera);
      }

      let currentPulse = 0;
      function tick() {
        if (pulseDecayRef.current > 0) {
          currentPulse = pulseDecayRef.current;
          pulseDecayRef.current *= 0.92;
          if (pulseDecayRef.current < 0.01) pulseDecayRef.current = 0;
        } else {
          currentPulse *= 0.96;
        }
        p = currentPulse;
        updateNetwork(performance.now());
        rafRef.current = requestAnimationFrame(tick);
      }
      tick();

      const handleResize = () => {
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      };
      window.addEventListener("resize", handleResize);

      return () => {
        canvas.removeEventListener("mousemove", handleMouseMove);
        window.removeEventListener("resize", handleResize);
        cancelAnimationFrame(rafRef.current);
      };
    };

    // Load Three.js from CDN (same as reference HTML files - r128)
    const script = document.createElement("script");
    script.src = "https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js";
    script.onload = loadThree;
    document.head.appendChild(script);

    return () => {
      if (script.parentNode) script.parentNode.removeChild(script);
    };
  }, []);

  // Trigger pulse when prop changes
  useEffect(() => {
    if (pulse > 0) {
      setPulse(pulse);
    }
  }, [pulse, setPulse]);

  return <canvas ref={canvasRef} className={className} />;
}