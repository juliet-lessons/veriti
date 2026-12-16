"use client";

import { useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Sparkles, ContactShadows } from "@react-three/drei";
import * as THREE from "three";

export type VerityMood = "idle" | "happy" | "thinking" | "creepy" | "monster" | "speaking";

interface VerityProps {
  mood: VerityMood;
  speaking: boolean;
}

function VerityBall({ mood, speaking }: VerityProps) {
  const group = useRef<THREE.Group>(null!);
  const ball = useRef<THREE.Mesh>(null!);
  const mouthRef = useRef<THREE.Mesh>(null!);
  const eyeL = useRef<THREE.Mesh>(null!);
  const eyeR = useRef<THREE.Mesh>(null!);
  const { pointer } = useThree();
  const born = useRef(0);
  const smooth = useRef({ x: 0, y: 0 });

  const isMonster = mood === "monster";
  const isCreepy = mood === "creepy" || isMonster;
  const isThinking = mood === "thinking";

  const bodyColor = useMemo(() => {
    if (isMonster) return "#c9a227";
    if (isCreepy) return "#e8c832";
    return "#ffd93b";
  }, [isMonster, isCreepy]);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    if (born.current === 0) born.current = t;
    const age = t - born.current;
    // elastic pop-in from the box
    const pop = age < 1.2 ? 1 - Math.pow(1 - Math.min(age / 1.2, 1), 3) : 1;
    const bounce = age < 1.2 ? Math.sin(age * 10) * 0.08 * (1 - age / 1.2) : 0;

    // mouse look (smoothed)
    smooth.current.x = THREE.MathUtils.lerp(smooth.current.x, pointer.x * 0.45, 0.06);
    smooth.current.y = THREE.MathUtils.lerp(smooth.current.y, pointer.y * 0.3, 0.06);

    const floatY = Math.sin(t * 1.4) * 0.12;
    const breathe = 1 + Math.sin(t * 2.2) * 0.02;

    group.current.position.y = floatY + (pop - 1) * 1.2;
    group.current.rotation.y = smooth.current.x + Math.sin(t * 0.4) * 0.08;
    group.current.rotation.x = -smooth.current.y * 0.6;

    const stretch = isMonster ? 1.55 : isCreepy ? 1.08 : 1;
    ball.current.scale.set(
      (pop + bounce) * (2 - stretch) * 0.5 + (pop + bounce) * 0.5,
      (pop + bounce) * stretch * breathe,
      (pop + bounce) * breathe
    );

    // mouth animation while speaking
    if (mouthRef.current) {
      const talk = speaking ? Math.abs(Math.sin(t * 14)) * 0.9 + 0.25 : 1;
      mouthRef.current.scale.set(1, talk, 1);
      const grin = isCreepy ? 1.45 : isThinking ? 0.45 : 1;
      mouthRef.current.scale.x = grin;
    }
    // eyes: thinking looks aside, creepy eyes grow
    const eyeScale = isCreepy ? 1.35 : 1;
    if (eyeL.current && eyeR.current) {
      eyeL.current.scale.setScalar(THREE.MathUtils.lerp(eyeL.current.scale.x, eyeScale, 0.1));
      eyeR.current.scale.setScalar(THREE.MathUtils.lerp(eyeR.current.scale.x, eyeScale, 0.1));
      const lookX = isThinking ? Math.sin(t * 1.2) * 0.12 : smooth.current.x * 0.18;
      eyeL.current.position.x = -0.34 + lookX;
      eyeR.current.position.x = 0.34 + lookX;
    }
  });

  const eyeColor = isMonster ? "#ff2222" : "#111111";
  const mouthY = isThinking ? -0.18 : -0.3;
  const mouthArc = isCreepy ? Math.PI * 0.85 : Math.PI * 0.62;

  return (
    <group ref={group}>
      {/* body */}
      <mesh ref={ball}>
        <sphereGeometry args={[1, 48, 48]} />
        <meshStandardMaterial color={bodyColor} roughness={0.35} metalness={0.05} />
      </mesh>
      {/* glossy highlight */}
      <mesh position={[-0.35, 0.45, 0.75]}>
        <sphereGeometry args={[0.28, 24, 24]} />
        <meshBasicMaterial color="#fff7cc" transparent opacity={0.35} />
      </mesh>

      {/* eyes */}
      <mesh ref={eyeL} position={[-0.34, 0.28, 0.88]}>
        <sphereGeometry args={[0.13, 24, 24]} />
        <meshStandardMaterial color={eyeColor} roughness={0.2} />
      </mesh>
      <mesh ref={eyeR} position={[0.34, 0.28, 0.88]}>
        <sphereGeometry args={[0.13, 24, 24]} />
        <meshStandardMaterial color={eyeColor} roughness={0.2} />
      </mesh>
      {/* eye shine */}
      <mesh position={[-0.3, 0.34, 0.98]}>
        <sphereGeometry args={[0.04, 12, 12]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
      <mesh position={[0.38, 0.34, 0.98]}>
        <sphereGeometry args={[0.04, 12, 12]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>

      {/* mouth — torus arc */}
      <mesh ref={mouthRef} position={[0, mouthY, 0.82]} rotation={[0.15, 0, Math.PI]}>
        <torusGeometry args={[0.34, 0.055, 12, 40, mouthArc]} />
        <meshStandardMaterial color="#111111" roughness={0.3} />
      </mesh>

      {/* cheeks */}
      <mesh position={[-0.58, -0.05, 0.72]}>
        <sphereGeometry args={[0.11, 16, 16]} />
        <meshBasicMaterial color="#ff9d5c" transparent opacity={0.5} />
      </mesh>
      <mesh position={[0.58, -0.05, 0.72]}>
        <sphereGeometry args={[0.11, 16, 16]} />
        <meshBasicMaterial color="#ff9d5c" transparent opacity={0.5} />
      </mesh>

      {/* monster spikes / cracks hint */}
      {isMonster && (
        <>
          <mesh position={[0, 1.05, 0]} rotation={[0, 0, 0]}>
            <coneGeometry args={[0.12, 0.4, 8]} />
            <meshStandardMaterial color="#8a6d1a" roughness={0.6} />
          </mesh>
          <mesh position={[-0.7, 0.7, 0.2]} rotation={[0, 0, 0.6]}>
            <coneGeometry args={[0.09, 0.3, 8]} />
            <meshStandardMaterial color="#8a6d1a" roughness={0.6} />
          </mesh>
          <mesh position={[0.7, 0.7, 0.2]} rotation={[0, 0, -0.6]}>
            <coneGeometry args={[0.09, 0.3, 8]} />
            <meshStandardMaterial color="#8a6d1a" roughness={0.6} />
          </mesh>
        </>
      )}
    </group>
  );
}

function VoxelGround() {
  const cubes = useMemo(() => {
    const arr: { pos: [number, number, number]; color: string; s: number }[] = [];
    const colors = ["#1a2e1a", "#223d22", "#2d4a2a", "#3a5f35", "#4a6b3a"];
    for (let x = -6; x <= 6; x++) {
      for (let z = -4; z <= 4; z++) {
        const d = Math.sqrt(x * x + z * z);
        if (d > 5.5) continue;
        const h = Math.max(0.06, 0.5 - d * 0.09 + Math.random() * 0.12);
        arr.push({
          pos: [x * 0.55, -1.55 - h / 2, z * 0.55],
          color: colors[Math.floor(Math.random() * colors.length)],
          s: 0.5,
        });
      }
    }
    return arr;
  }, []);
  return (
    <group>
      {cubes.map((c, i) => (
        <mesh key={i} position={c.pos}>
          <boxGeometry args={[c.s, 0.3, c.s]} />
          <meshStandardMaterial color={c.color} roughness={0.9} />
        </mesh>
      ))}
    </group>
  );
}

export default function Verity3D({ mood, speaking }: VerityProps) {
  return (
    <Canvas
      camera={{ position: [0, 0.4, 4.2], fov: 42 }}
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: true }}
      style={{ background: "transparent" }}
    >
      <ambientLight intensity={0.55} />
      <pointLight position={[3, 4, 4]} intensity={28} color="#ffe27a" />
      <pointLight position={[-4, 2, -2]} intensity={14} color="#7c5cff" />
      <pointLight position={[0, -2, 3]} intensity={8} color="#ff9d5c" />
      <spotLight position={[0, 5, 3]} angle={0.5} penumbra={1} intensity={40} color="#fff3b0" />

      <VerityBall mood={mood} speaking={speaking} />
      <VoxelGround />
      <Sparkles count={70} scale={[7, 4, 4]} size={3} speed={0.35} color="#ffe27a" opacity={0.7} />
      <Sparkles count={30} scale={[6, 3, 3]} size={2} speed={0.6} color="#9dff57" opacity={0.5} />
      <ContactShadows position={[0, -1.9, 0]} opacity={0.55} scale={9} blur={2.4} far={3} color="#000000" />
    </Canvas>
  );
}
