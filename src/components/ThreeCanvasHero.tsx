import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

interface ThreeCanvasHeroProps {
  className?: string;
  compact?: boolean;
}

export function ThreeCanvasHero({
  className = '',
  compact = false,
}: ThreeCanvasHeroProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) {
      setWebglUnavailable(true);
      return;
    }

    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer | null = null;
    let animationId = 0;

    try {
      const width = Math.max(container.clientWidth, 240);
      const height = Math.max(container.clientHeight, compact ? 160 : 280);

      const scene = new THREE.Scene();
      scene.fog = new THREE.FogExp2(0xf1f5f9, 0.045);

      const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
      camera.position.set(0, 0.8, compact ? 5.8 : 6.2);

      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height);
      renderer.outputColorSpace = THREE.SRGBColorSpace;

      const canvas = renderer.domElement;
      canvas.className = 'w-full h-full block';
      container.innerHTML = '';
      container.appendChild(canvas);

      const handleContextLost = (e: Event) => {
        e.preventDefault();
        cancelAnimationFrame(animationId);
        setWebglUnavailable(true);
      };
      const handleContextRestored = () => {
        setWebglUnavailable(false);
      };
      canvas.addEventListener('webglcontextlost', handleContextLost);
      canvas.addEventListener('webglcontextrestored', handleContextRestored);

      // Three-Point Studio Lighting
      const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
      keyLight.position.set(4, 6, 5);
      scene.add(keyLight);

      const fillLight = new THREE.AmbientLight(0xdbeafe, 1.15);
      scene.add(fillLight);

      const rimLight = new THREE.DirectionalLight(0x2563eb, 1.8);
      rimLight.position.set(-5, -2, -4);
      scene.add(rimLight);

      const rootGroup = new THREE.Group();
      scene.add(rootGroup);

      // Central Knowledge Polyhedron (Frosted Cobalt Core + Precision Wireframe)
      const coreGeo = new THREE.IcosahedronGeometry(1.18, 0);
      const coreMat = new THREE.MeshPhysicalMaterial({
        color: 0x2563eb,
        roughness: 0.22,
        metalness: 0.15,
        clearcoat: 0.85,
        clearcoatRoughness: 0.12,
        transparent: true,
        opacity: 0.88,
      });
      const coreMesh = new THREE.Mesh(coreGeo, coreMat);
      rootGroup.add(coreMesh);

      const wireGeo = new THREE.IcosahedronGeometry(1.36, 0);
      const wireMat = new THREE.MeshBasicMaterial({
        color: 0x1e3a8a,
        wireframe: true,
        transparent: true,
        opacity: 0.35,
      });
      const wireMesh = new THREE.Mesh(wireGeo, wireMat);
      rootGroup.add(wireMesh);

      // Architectural Orbital Rings
      const ringGeo1 = new THREE.TorusGeometry(1.85, 0.032, 16, 80);
      const ringMat1 = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        roughness: 0.3,
        metalness: 0.7,
      });
      const ring1 = new THREE.Mesh(ringGeo1, ringMat1);
      ring1.rotation.x = Math.PI / 2.7;
      ring1.rotation.y = Math.PI / 8;
      rootGroup.add(ring1);

      const ringGeo2 = new THREE.TorusGeometry(2.18, 0.025, 16, 80);
      const ringMat2 = new THREE.MeshStandardMaterial({
        color: 0xd97706,
        roughness: 0.25,
        metalness: 0.8,
      });
      const ring2 = new THREE.Mesh(ringGeo2, ringMat2);
      ring2.rotation.x = -Math.PI / 3.2;
      ring2.rotation.z = Math.PI / 5;
      rootGroup.add(ring2);

      // Three Floating Academic Satellites (Master, Guru, Siswa nodes)
      const satGeo = new THREE.OctahedronGeometry(0.22, 0);
      const satColors = [0x059669, 0xd97706, 0x1d4ed8];
      const satellites: THREE.Mesh[] = satColors.map((col, idx) => {
        const mesh = new THREE.Mesh(
          satGeo,
          new THREE.MeshStandardMaterial({
            color: col,
            roughness: 0.25,
            metalness: 0.55,
          })
        );
        const angle = (idx * Math.PI * 2) / 3;
        mesh.position.set(Math.cos(angle) * 2.0, Math.sin(angle) * 0.65, Math.sin(angle) * 1.4);
        rootGroup.add(mesh);
        return mesh;
      });

      let targetRotX = 0.15;
      let targetRotY = 0;

      const handlePointerMove = (ev: PointerEvent) => {
        const rect = container.getBoundingClientRect();
        const nx = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = ((ev.clientY - rect.top) / rect.height) * 2 - 1;
        targetRotY = nx * 0.55;
        targetRotX = ny * 0.35;
      };
      container.addEventListener('pointermove', handlePointerMove);

      const handleResize = () => {
        if (!container || !renderer) return;
        const w = Math.max(container.clientWidth, 240);
        const h = Math.max(container.clientHeight, compact ? 160 : 280);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      };
      window.addEventListener('resize', handleResize);

      let t = 0;
      const animate = () => {
        t += 0.012;
        coreMesh.rotation.y += 0.006;
        coreMesh.rotation.x = Math.sin(t * 0.7) * 0.15;
        wireMesh.rotation.y -= 0.004;
        wireMesh.rotation.z += 0.003;

        ring1.rotation.z += 0.004;
        ring2.rotation.y -= 0.005;

        satellites.forEach((sat, idx) => {
          const angle = t * 0.8 + (idx * Math.PI * 2) / 3;
          sat.position.set(
            Math.cos(angle) * 2.05,
            Math.sin(angle * 1.5) * 0.55,
            Math.sin(angle) * 1.45
          );
          sat.rotation.y += 0.02;
        });

        rootGroup.rotation.x += (targetRotX - rootGroup.rotation.x) * 0.06;
        rootGroup.rotation.y += (targetRotY - rootGroup.rotation.y) * 0.06;

        renderer?.render(scene, camera);
        animationId = requestAnimationFrame(animate);
      };
      animate();

      return () => {
        cancelAnimationFrame(animationId);
        container.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('resize', handleResize);
        canvas.removeEventListener('webglcontextlost', handleContextLost);
        canvas.removeEventListener('webglcontextrestored', handleContextRestored);
        coreGeo.dispose();
        coreMat.dispose();
        wireGeo.dispose();
        wireMat.dispose();
        ringGeo1.dispose();
        ringMat1.dispose();
        ringGeo2.dispose();
        ringMat2.dispose();
        satGeo.dispose();
        renderer?.dispose();
      };
    } catch {
      setWebglUnavailable(true);
    }
  }, [compact]);

  if (webglUnavailable) {
    return (
      <div className={`relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 ${className}`}>
        <img
          src="/src/assets/images/lms_3d_campus_backdrop_1798621212479.jpg"
          alt="Ilustrasi 3D Studio Akademik Nusantara LMS"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      aria-label="Visualisasi 3D Ekosistem Pembelajaran"
      className={`relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-50 via-blue-50/50 to-slate-200/70 border border-slate-200 cursor-grab active:cursor-grabbing ${className}`}
    />
  );
}
