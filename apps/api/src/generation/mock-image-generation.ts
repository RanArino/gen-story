import { createHash } from "node:crypto";

import type {
  ImageGenerationPort,
  ObjectStoragePort,
} from "@gen-story/application";

import { buildGeneratedImageStorageKey } from "../storage/storage-keys";

// A 1×1 white JPEG decodable by Sharp and browsers.
const STUB_JPEG = Buffer.from(
  "/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYn" +
    "KSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgo" +
    "KCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAA" +
    "AAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/E" +
    "ABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKpAB//Z",
  "base64",
);

export class MockImageGenerationAdapter implements ImageGenerationPort {
  constructor(private readonly objectStorage: ObjectStoragePort) {}

  async generate(input: {
    requestId: string;
    inputJson: Record<string, unknown>;
  }): Promise<{
    storageKey: string;
    mimeType: string;
    size: number;
    width: number | null;
    height: number | null;
    checksum: string;
  }> {
    const projectId =
      typeof input.inputJson.projectId === "string"
        ? input.inputJson.projectId
        : "mock-project";
    const sceneId =
      typeof input.inputJson.sceneId === "string"
        ? input.inputJson.sceneId
        : "mock-scene";

    const generatedImageId = `mock-${input.requestId}`;
    const storageKey = buildGeneratedImageStorageKey({
      projectId,
      sceneId,
      generatedImageId,
      extension: "jpg",
    });

    const bytes = new Uint8Array(STUB_JPEG);
    const checksum = createHash("sha256").update(bytes).digest("hex");

    await this.objectStorage.putObject({
      key: storageKey,
      body: bytes,
      contentType: "image/jpeg",
    });

    return {
      storageKey,
      mimeType: "image/jpeg",
      size: bytes.byteLength,
      width: 1,
      height: 1,
      checksum,
    };
  }
}
