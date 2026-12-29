export type HandLandmarkerDelegate = 'CPU' | 'GPU';

export type HandLandmarkerRunningMode = 'IMAGE' | 'VIDEO';

export interface WasmFileset {
  wasmLoaderPath: string;
  wasmBinaryPath: string;
  assetLoaderPath?: string;
  assetBinaryPath?: string;
}

export interface NormalizedLandmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface Landmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface Category {
  score: number;
  index: number;
  categoryName: string;
  displayName: string;
}

export interface HandLandmarkerResult {
  landmarks: NormalizedLandmark[][];
  worldLandmarks: Landmark[][];
  handedness: Category[][];
  handednesses: Category[][];
}

export interface HandLandmarkerBaseOptions {
  modelAssetPath?: string;
  modelAssetBuffer?: Uint8Array;
  delegate?: HandLandmarkerDelegate;
}

export interface HandLandmarkerOptions {
  baseOptions: HandLandmarkerBaseOptions;
  runningMode?: HandLandmarkerRunningMode;
  numHands?: number;
  minHandDetectionConfidence?: number;
  minHandPresenceConfidence?: number;
  minTrackingConfidence?: number;
}

export declare class FilesetResolver {
  static forVisionTasks(basePath?: string): Promise<WasmFileset>;
}

export declare class HandLandmarker {
  static createFromOptions(
    visionFileset: WasmFileset,
    handLandmarkerOptions: HandLandmarkerOptions
  ): Promise<HandLandmarker>;
  detectForVideo(
    videoFrame: HTMLVideoElement | ImageBitmap | HTMLCanvasElement | HTMLImageElement,
    timestampMs: number
  ): HandLandmarkerResult;
  close(): void;
}

export interface MediaPipeVisionModule {
  FilesetResolver: typeof FilesetResolver;
  HandLandmarker: typeof HandLandmarker;
}
