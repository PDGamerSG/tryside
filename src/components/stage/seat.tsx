"use client";
import { useGLTF } from "@react-three/drei";
import { asset } from "@/lib/asset";
import { useMemo } from "react";
import { Box3, type Mesh, Vector3 } from "three";

import { SEAT } from "@/lab/protocol";

const URL = asset("/props/stool.glb");

/** A wooden stool (Poly Haven, CC0) scaled so its seat meets the height the test measured. */
export function Seat({ top, z }: { top: number; z: number }) {
  const { scene } = useGLTF(URL);
  const { root, size } = useMemo(() => {
    const root = scene.clone();
    root.traverse((o) => { if ((o as Mesh).isMesh) o.castShadow = o.receiveShadow = true; });
    return { root, size: new Box3().setFromObject(root).getSize(new Vector3()) };
  }, [scene]);
  const wide = (SEAT.radius * 2 - 0.02) / Math.max(size.x, size.z);
  return <primitive object={root} position={[0, 0, z]} scale={[wide, top / size.y, wide]} />;
}

useGLTF.preload(URL);
