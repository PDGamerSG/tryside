import { type Object3D, Quaternion, Vector3 } from "three";

/** Turns an arm about the forward axis through its shoulder, on top of what the move does with it. */
export function armTurner(bone: Object3D) {
  const move = new Quaternion(), drawn = new Quaternion(), parent = new Quaternion(), turn = new Quaternion(), forward = new Vector3(0, 0, 1);
  return (angle: number) => {
    // The mixer leaves the bone alone while a move is paused, so tell its pose from ours.
    if (!bone.quaternion.equals(drawn)) move.copy(bone.quaternion);
    bone.parent!.updateWorldMatrix(true, false);
    bone.parent!.getWorldQuaternion(parent);
    turn.setFromAxisAngle(forward, angle).multiply(parent).premultiply(parent.invert());
    bone.quaternion.copy(move).premultiply(turn);
    drawn.copy(bone.quaternion);
  };
}
