import { isMotionPieceBusy, type MotionPiece } from "@gen-story/domain";
import { desc, eq } from "drizzle-orm";
import type { GenStoryDatabase } from "../db/client";
import { motionPieces } from "../db/schema";

export class SqliteMotionPieceRepository {
  constructor(private readonly db: GenStoryDatabase) {}
  /** Newest first. */
  list(projectId: string): MotionPiece[] {
    return this.db
      .select()
      .from(motionPieces)
      .where(eq(motionPieces.projectId, projectId))
      .orderBy(desc(motionPieces.createdAt))
      .all()
      .map((row) => JSON.parse(row.document) as MotionPiece);
  }
  find(projectId: string, id: string): MotionPiece | null {
    const row = this.db
      .select()
      .from(motionPieces)
      .where(eq(motionPieces.id, id))
      .get();
    return row?.projectId === projectId
      ? (JSON.parse(row.document) as MotionPiece)
      : null;
  }
  save(piece: MotionPiece): void {
    const document = JSON.stringify(piece);
    this.db
      .insert(motionPieces)
      .values({
        id: piece.id,
        projectId: piece.projectId,
        createdAt: piece.createdAt,
        document,
      })
      .onConflictDoUpdate({ target: motionPieces.id, set: { document } })
      .run();
  }
  remove(id: string): void {
    this.db.delete(motionPieces).where(eq(motionPieces.id, id)).run();
  }
  /** Work interrupted by a restart cannot finish; it can be continued from the same step. */
  failInterrupted(): void {
    for (const row of this.db.select().from(motionPieces).all()) {
      const piece = JSON.parse(row.document) as MotionPiece;
      if (isMotionPieceBusy(piece.state))
        this.save(stopped(piece, "The app was restarted during this step."));
    }
  }
}

/** A finished film stays finished when a change to it fails. */
export function stopped(piece: MotionPiece, error: string): MotionPiece {
  return piece.videoKey
    ? { ...piece, state: "ready", failedAt: null, request: null, error }
    : {
        ...piece,
        state: "failed",
        failedAt: piece.state as MotionPiece["failedAt"],
        error,
      };
}
