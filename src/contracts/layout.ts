import { z } from "zod";
import { IsoDateTimeSchema } from "./graph";

export const LayoutPointSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
});

export const CameraStateSchema = z.object({
  position: LayoutPointSchema,
  target: LayoutPointSchema,
  up: LayoutPointSchema,
});

export const LayoutSnapshotSchema = z.object({
  graphVersion: z.number().int().nonnegative(),
  communityVersion: z.number().int().nonnegative(),
  layoutVersion: z.number().int().nonnegative(),
  positions: z.record(z.string(), LayoutPointSchema),
  createdAt: IsoDateTimeSchema,
});

export type LayoutPoint = z.infer<typeof LayoutPointSchema>;
export type CameraState = z.infer<typeof CameraStateSchema>;
export type LayoutSnapshot = z.infer<typeof LayoutSnapshotSchema>;
