import { createHash } from "node:crypto";

import type {
  ImageGenerationPort,
  ObjectStoragePort,
} from "@gen-story/application";

import { isGoshuinchoColorRetain } from "@gen-story/domain";

import { gradeKeyColor, KEY_COLOR_GRADES } from "./key-color-grade";

export class KeyColorGradeImageGenerationAdapter implements ImageGenerationPort {
  constructor(
    private readonly inner: ImageGenerationPort,
    private readonly objectStorage: ObjectStoragePort,
  ) {}

  async generate(input: Parameters<ImageGenerationPort["generate"]>[0]) {
    const result = await this.inner.generate(input);
    const { stylePresetId, goshuinchoColorRetain } = input.inputJson;
    if (
      typeof stylePresetId !== "string" ||
      !Object.hasOwn(KEY_COLOR_GRADES, stylePresetId)
    ) {
      return result;
    }
    const grade = KEY_COLOR_GRADES[stylePresetId];
    if (!grade) return result;

    const { storageKey, mimeType } = result;
    try {
      const original = await this.objectStorage.getObject(storageKey);
      if (!original) throw new Error("The generated image was not found.");
      const graded = await gradeKeyColor(original, mimeType, {
        ...grade,
        retain: isGoshuinchoColorRetain(goshuinchoColorRetain)
          ? goshuinchoColorRetain
          : grade.retain,
      });
      await this.objectStorage.putObject({
        key: storageKey,
        body: graded,
        contentType: mimeType,
      });
      return {
        ...result,
        size: graded.byteLength,
        checksum: createHash("sha256").update(graded).digest("hex"),
      };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      try {
        await this.objectStorage.deleteObject(storageKey);
      } catch (cleanupError) {
        const cleanupReason =
          cleanupError instanceof Error
            ? cleanupError.message
            : String(cleanupError);
        throw new Error(
          `Could not apply the Goshuincho color grade: ${reason}. Could not delete the generated image: ${cleanupReason}`,
          { cause: error },
        );
      }
      throw new Error(`Could not apply the Goshuincho color grade: ${reason}`, {
        cause: error,
      });
    }
  }
}
