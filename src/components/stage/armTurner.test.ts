import { Euler, Object3D, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { armTurner } from "./armTurner";

function arm() {
  const chest = new Object3D(), bone = new Object3D();
  chest.quaternion.setFromEuler(new Euler(0.4, -0.7, 0.2));
  bone.quaternion.setFromEuler(new Euler(1.1, 0.3, -0.5));
  chest.add(bone);
  return bone;
}
const facing = (bone: Object3D) => bone.getWorldQuaternion(new Quaternion());
const forward = new Vector3(0, 0, 1);

describe("arm turner", () => {
  it("turns the arm about the world's forward axis, however the chest leans", () => {
    const bone = arm(), before = facing(bone);
    armTurner(bone)(0.2);
    expect(facing(bone).angleTo(before.premultiply(new Quaternion().setFromAxisAngle(forward, 0.2)))).toBeLessThan(1e-6);
  });

  it("turns about the forward axis first and the sideways axis second", () => {
    const bone = arm(), want = facing(bone).premultiply(new Quaternion().setFromAxisAngle(forward, 0.2)).premultiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.3));
    armTurner(bone)(0.2, -0.3);
    expect(facing(bone).angleTo(want)).toBeLessThan(1e-6);
  });

  it("does not add up while a move is paused, and follows the move when it plays on", () => {
    const bone = arm(), before = facing(bone), turn = armTurner(bone);
    for (let i = 0; i < 50; i++) turn(0.2);
    expect(facing(bone).angleTo(before)).toBeCloseTo(0.2, 5);
    bone.quaternion.setFromEuler(new Euler(0, 0, 0.1));
    const next = facing(bone);
    turn(0.2);
    expect(facing(bone).angleTo(next)).toBeCloseTo(0.2, 5);
  });
});
